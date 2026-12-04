import crypto from "node:crypto";
import { getCommercialHandoffById, type CommercialOutcomeRecord } from "@/lib/dcc/commerce";
import { collectAnalyticsRawPayload } from "./collector";
import {
  ANALYTICS_SCHEMA_VERSION,
  resolveCanonicalAnalyticsSite,
  type AnalyticsEnvironment,
  type AnalyticsIngestEventInput,
  type CanonicalAnalyticsSiteId,
  type ConfirmationProvenance,
  type ContentFamily,
} from "./contract";
import { deriveAnalyticsTripKey } from "./identityAndPrivacy";
import {
  getAnalyticsExecutor,
  normalizeSqlJson,
  recordProviderWebhookOrImportSync,
  type ProviderOutcomeFeedKey,
} from "./store";
import { runAnalyticsWorker } from "./worker";

export interface CommercialOutcomeAnalyticsBridgeResult {
  evaluatedCount: number;
  queuedNewEventsCount: number;
  updatedExistingBookingsCount: number;
  skippedUnsupportedOrUnresolvedCount: number;
  matchedAnalyticsHandoffCount: number;
  matchedCommerceHandoffCount: number;
  inferredFromCampaignOrAccountCount: number;
  byProvider: Record<string, { queued: number; updated: number }>;
}

export type ViatorOutcomeAnalyticsBridgeResult = CommercialOutcomeAnalyticsBridgeResult;

type MappedAnalyticsOutcomeType =
  | "confirmed_paid"
  | "confirmed_unpaid"
  | "fulfilled"
  | "cancelled"
  | "refunded"
  | "commission_settled";

function mapCommercialEventToAnalyticsOutcomeType(
  rawEventType: string,
  paidCommissionAmount: number | null,
): MappedAnalyticsOutcomeType | null {
  const normalized = rawEventType.trim().toUpperCase();
  if (!normalized) return null;

  if (normalized.includes("REFUND") || normalized.includes("CHARGEBACK") || normalized.includes("DISPUT")) {
    return "refunded";
  }
  if (
    normalized === "CANCELLATION" ||
    normalized === "CANCELLED" ||
    normalized === "BOOKING_CANCELLED" ||
    normalized === "SUPPLIER_CANCELLATION" ||
    normalized === "CUSTOMER_CANCELLATION" ||
    normalized.includes("CANCEL") ||
    normalized.includes("WEATHER_GROUNDED")
  ) {
    return "cancelled";
  }
  if (
    normalized === "COMMISSION_RECONCILED" ||
    normalized === "COMMISSION_SETTLED" ||
    normalized === "PAYOUT_SETTLED" ||
    (typeof paidCommissionAmount === "number" && paidCommissionAmount > 0)
  ) {
    return "commission_settled";
  }
  if (
    normalized === "FULFILLED" ||
    normalized === "BOOKING_FULFILLED" ||
    normalized === "COMPLETED" ||
    normalized === "OPERATOR_COMPLETED"
  ) {
    return "fulfilled";
  }
  if (normalized === "BOOKING_PENDING" || normalized === "PENDING") {
    return "confirmed_unpaid";
  }
  if (
    normalized === "BOOKING_CONFIRMED" ||
    normalized === "CONFIRMED" ||
    normalized === "CONFIRMATION" ||
    normalized === "AMENDMENT" ||
    normalized === "BOOKING_AMENDED" ||
    normalized === "REBOOKED"
  ) {
    return "confirmed_paid";
  }

  return null;
}

function extractCampaignAndClickTokens(outcome: CommercialOutcomeRecord): {
  campaignRaw: string | null;
  handoffIdCandidate: string | null;
  clickIdCandidate: string | null;
  shareCodeCandidate: string | null;
} {
  const payload = (outcome.rawPayload || {}) as Record<string, unknown>;
  const bookedItem = (payload.bookedItem || {}) as Record<string, unknown>;

  const campaignRaw =
    [
      payload.campaignValue,
      payload["campaign-value"],
      payload.campaign,
      payload.cmpParameterValue,
      payload.cmp,
      payload.partnerBookingRef,
      payload["asn-ref"],
      payload.asn_ref,
      payload.voucher_number,
      payload.note,
      payload.refid,
      bookedItem.campaignValue,
    ]
      .find((v): v is string => typeof v === "string" && v.trim().length > 0)
      ?.trim() || null;

  let handoffIdCandidate: string | null =
    typeof outcome.handoffId === "string" && outcome.handoffId.trim().length > 0
      ? outcome.handoffId.trim()
      : typeof payload.handoffId === "string" && payload.handoffId.trim().length > 0
        ? payload.handoffId.trim()
        : null;

  if (!handoffIdCandidate && campaignRaw) {
    const hndfMatch = /(?:__|-|^|\b)((?:hndf|hof)_[A-Za-z0-9_-]{4,96})/i.exec(campaignRaw);
    if (hndfMatch?.[1]) {
      handoffIdCandidate = hndfMatch[1];
    }
  }

  let clickIdCandidate: string | null =
    typeof payload.click_id === "string" && payload.click_id.trim().length > 0
      ? payload.click_id.trim()
      : typeof payload.clickId === "string" && payload.clickId.trim().length > 0
        ? payload.clickId.trim()
        : null;

  if (!clickIdCandidate && campaignRaw) {
    const clkMatch = /(?:__|-|^|\b)(clk_[A-Za-z0-9_-]{4,96})/i.exec(campaignRaw);
    if (clkMatch?.[1]) {
      clickIdCandidate = clkMatch[1];
    }
  }

  const shareCodeCandidate =
    [payload.shareCode, payload.cpShareCode, payload.share_code]
      .find((v): v is string => typeof v === "string" && v.trim().length > 0)
      ?.trim() || null;

  return { campaignRaw, handoffIdCandidate, clickIdCandidate, shareCodeCandidate };
}

function inferSiteFromCampaignOrAccount(params: {
  provider: string;
  campaignRaw: string | null;
  providerAccount: string;
  shareCodeCandidate: string | null;
}): {
  siteId: Exclude<CanonicalAnalyticsSiteId, "unregistered_or_legacy">;
  resolution: "share_code" | "campaign_prefix" | "provider_account" | "pid_default_unmatched";
} {
  if (params.shareCodeCandidate) {
    return { siteId: "cruisepromenade", resolution: "share_code" };
  }

  const c = (params.campaignRaw || "").toLowerCase();
  if (
    c.startsWith("cp_") ||
    c.startsWith("cp-") ||
    c.includes("cruisepromenade") ||
    c.includes("cruise-promenade") ||
    c.includes("sixthman") ||
    c.includes("hosted_port") ||
    c.includes("hosted-port")
  ) {
    return { siteId: "cruisepromenade", resolution: "campaign_prefix" };
  }
  if (
    c.startsWith("wts_") ||
    c.startsWith("wts-") ||
    c.includes("welcometotheswamp") ||
    c.includes("welcome-to-the-swamp")
  ) {
    return { siteId: "welcometotheswamp", resolution: "campaign_prefix" };
  }
  if (
    c.startsWith("wtno_") ||
    c.startsWith("wtno-") ||
    c.startsWith("wno_") ||
    c.startsWith("wno-") ||
    c.includes("welcometoneworleans") ||
    c.includes("wno-home") ||
    c.includes("wno-guide")
  ) {
    return { siteId: "welcometoneworleanstours", resolution: "campaign_prefix" };
  }
  if (
    c.startsWith("lfse_") ||
    c.startsWith("lfse-") ||
    c.includes("lastfrontier") ||
    c.includes("last-frontier")
  ) {
    return { siteId: "lastfrontiershoreexcursions", resolution: "campaign_prefix" };
  }
  if (
    c.startsWith("jfd_") ||
    c.startsWith("jfd-") ||
    c.includes("juneauflightdeck") ||
    c.includes("juneau-flight-deck")
  ) {
    return { siteId: "juneauflightdeck", resolution: "campaign_prefix" };
  }
  if (
    c.startsWith("rp_") ||
    c.startsWith("rp-") ||
    c.includes("resortpromenade") ||
    c.includes("resort-promenade")
  ) {
    return { siteId: "resortpromenade", resolution: "campaign_prefix" };
  }
  if (c.startsWith("dcc_") || c.startsWith("dcc-") || c.includes("destinationcommandcenter")) {
    return { siteId: "destinationcommandcenter", resolution: "campaign_prefix" };
  }

  if (params.providerAccount === "P00281144") {
    return { siteId: "lastfrontiershoreexcursions", resolution: "provider_account" };
  }

  return { siteId: "destinationcommandcenter", resolution: "pid_default_unmatched" };
}

function buildCanonicalBookingLogicalEventId(
  provider: string,
  providerAccount: string,
  providerBookingRef: string,
): string {
  const cleanProvider = (provider || "viator").trim().toLowerCase().replace(/[^a-z0-9_]/g, "");
  const digest = crypto
    .createHash("sha256")
    .update(`${cleanProvider}:${providerAccount.trim()}:${providerBookingRef.trim()}`)
    .digest("hex")
    .slice(0, 32);
  return `${cleanProvider}_bk_${digest}`;
}

type MatchedAnalyticsHandoffRow = Record<string, unknown> & {
  site_id: string;
  environment: string;
  traffic_class: string;
  reporting_subject_id: string | null;
  session_key: string | null;
  canonical_path: string | null;
  content_family: string | null;
  handoff_id: string | null;
  click_id: string | null;
  product_code: string | null;
  physical_sailing_id: string | null;
  hosted_departure_id: string | null;
  journey_kind: string | null;
  analytics_trip_key: string | null;
  utm_source: string | null;
  utm_medium: string | null;
  utm_campaign: string | null;
};

async function recomputeTripConfirmedOutcomeAggregate(params: {
  environment: string;
  analyticsTripKey: string;
  nowIso: string;
}): Promise<void> {
  const exec = await getAnalyticsExecutor();
  const { rows } = await exec.query<{
    occurred_at: string | Date;
    outcome_type: string | null;
    gross_amount_usd: number | string | null;
    commission_amount_usd: number | string | null;
  }>(
    `SELECT occurred_at, outcome_type, gross_amount_usd, commission_amount_usd
     FROM dcc_analytics_events
     WHERE environment = $1
       AND analytics_trip_key = $2
       AND event_type = 'booking_outcome_confirmed'
       AND traffic_class NOT IN ('qa_or_synthetic', 'known_bot', 'suspected_automation', 'internal')
     ORDER BY occurred_at ASC`,
    [params.environment, params.analyticsTripKey],
  );

  let earliestConfirmedAt: string | null = null;
  let latestActiveType: string | null = null;
  let latestCancelledType: string | null = null;
  let grossSum = 0;
  let commSum = 0;

  for (const r of rows) {
    const oType = String(r.outcome_type || "confirmed_paid");
    if (oType === "cancelled" || oType === "refunded") {
      latestCancelledType = oType;
      continue;
    }
    const iso =
      r.occurred_at instanceof Date ? r.occurred_at.toISOString() : String(r.occurred_at || "");
    if (iso && (!earliestConfirmedAt || iso < earliestConfirmedAt)) {
      earliestConfirmedAt = iso;
    }
    latestActiveType = oType;
    grossSum += Number(r.gross_amount_usd || 0);
    commSum += Number(r.commission_amount_usd || 0);
  }

  const finalConfirmedAt = latestActiveType ? earliestConfirmedAt : null;
  const finalOutcomeType = latestActiveType || latestCancelledType;

  await exec.query(
    `UPDATE dcc_analytics_trip_state
     SET confirmed_outcome_at = $1::timestamptz,
         confirmed_outcome_type = $2,
         confirmed_gross_usd = $3,
         confirmed_commission_usd = $4,
         updated_at = $5::timestamptz
     WHERE environment = $6 AND trip_unit_key = $7`,
    [
      finalConfirmedAt,
      finalOutcomeType,
      Number(grossSum.toFixed(2)),
      Number(commSum.toFixed(2)),
      params.nowIso,
      params.environment,
      params.analyticsTripKey,
    ],
  );
}

function resolveVerificationState(
  outcome: CommercialOutcomeRecord,
  isCancelledOrRefunded: boolean,
): NonNullable<ConfirmationProvenance["providerVerification"]>["state"] {
  if (isCancelledOrRefunded) return "provider_cancelled_or_refunded";
  const prov = (outcome.reporterProvenance || "").toLowerCase();
  if (prov.includes("evidence") || prov.includes("csv") || prov.includes("reconcile")) {
    return "verified_csv_reconciled";
  }
  if (prov.includes("webhook")) {
    return "verified_marketplace_webhook";
  }
  return "verified_direct_api";
}

/**
 * Multi-provider commercial outcome bridge (`viator`, `getyourguide`, `fareharbor`, `direct`)
 * into DCC Analytics v2 (`dcc_analytics_events` + `dcc_analytics_trip_state`).
 *
 * Guarantees at most 1 canonical row per `(provider, providerAccount, providerBookingRef)` so
 * commission settlements update in-place without double-counting bookings and cancellations
 * transition the booking cleanly out of confirmed totals.
 */
export async function bridgeCommercialOutcomesToAnalytics(
  outcomes: CommercialOutcomeRecord[],
  options?: {
    defaultEnvironment?: AnalyticsEnvironment;
  },
): Promise<CommercialOutcomeAnalyticsBridgeResult> {
  const defaultEnv: AnalyticsEnvironment =
    options?.defaultEnvironment ||
    (process.env.VERCEL_ENV === "preview"
      ? "preview"
      : process.env.VERCEL_ENV === "development"
        ? "development"
        : "production");

  let evaluatedCount = 0;
  let queuedNewEventsCount = 0;
  let updatedExistingBookingsCount = 0;
  let skippedUnsupportedOrUnresolvedCount = 0;
  let matchedAnalyticsHandoffCount = 0;
  let matchedCommerceHandoffCount = 0;
  let inferredFromCampaignOrAccountCount = 0;
  const byProvider: Record<string, { queued: number; updated: number }> = {};

  if (!outcomes || outcomes.length === 0) {
    return {
      evaluatedCount: 0,
      queuedNewEventsCount: 0,
      updatedExistingBookingsCount: 0,
      skippedUnsupportedOrUnresolvedCount: 0,
      matchedAnalyticsHandoffCount: 0,
      matchedCommerceHandoffCount: 0,
      inferredFromCampaignOrAccountCount: 0,
      byProvider,
    };
  }

  const exec = await getAnalyticsExecutor();
  const pendingIngestBatch: AnalyticsIngestEventInput[] = [];
  const seenDedupeKeysInBatch = new Set<string>();
  let mutatedInPlace = false;

  for (const outcome of outcomes) {
    if (seenDedupeKeysInBatch.has(outcome.dedupeKey)) {
      continue;
    }
    seenDedupeKeysInBatch.add(outcome.dedupeKey);
    evaluatedCount += 1;

    const providerKey = (outcome.provider || "viator").trim().toLowerCase();
    const paidUsd =
      outcome.paidCommission.amount !== null &&
      (outcome.paidCommission.currency || "USD").toUpperCase() === "USD"
        ? outcome.paidCommission.amount
        : null;
    const estimatedUsd =
      outcome.estimatedCommission.amount !== null &&
      (outcome.estimatedCommission.currency || "USD").toUpperCase() === "USD"
        ? outcome.estimatedCommission.amount
        : null;

    const mappedOutcomeType = mapCommercialEventToAnalyticsOutcomeType(outcome.eventType, paidUsd);
    if (!mappedOutcomeType || !outcome.providerBookingRef) {
      skippedUnsupportedOrUnresolvedCount += 1;
      continue;
    }

    const { campaignRaw, handoffIdCandidate, clickIdCandidate, shareCodeCandidate } =
      extractCampaignAndClickTokens(outcome);

    const shareCodeTripKey = shareCodeCandidate
      ? deriveAnalyticsTripKey({ rawTripIdentifier: shareCodeCandidate })
      : null;

    // 1. Look up matching `seller_handoff_initiated` in `dcc_analytics_events`
    let matchedAnalyticsRow: MatchedAnalyticsHandoffRow | null = null;
    if (handoffIdCandidate) {
      const res = await exec.query<MatchedAnalyticsHandoffRow>(
        `SELECT site_id, environment, traffic_class, reporting_subject_id, session_key,
                canonical_path, content_family, handoff_id, click_id, product_code,
                physical_sailing_id, hosted_departure_id, journey_kind, analytics_trip_key,
                utm_source, utm_medium, utm_campaign
         FROM dcc_analytics_events
         WHERE event_type = 'seller_handoff_initiated' AND handoff_id = $1
         ORDER BY occurred_at DESC
         LIMIT 1`,
        [handoffIdCandidate],
      );
      matchedAnalyticsRow = res.rows[0] || null;
    }
    if (!matchedAnalyticsRow && clickIdCandidate) {
      const res = await exec.query<MatchedAnalyticsHandoffRow>(
        `SELECT site_id, environment, traffic_class, reporting_subject_id, session_key,
                canonical_path, content_family, handoff_id, click_id, product_code,
                physical_sailing_id, hosted_departure_id, journey_kind, analytics_trip_key,
                utm_source, utm_medium, utm_campaign
         FROM dcc_analytics_events
         WHERE event_type = 'seller_handoff_initiated' AND click_id = $1
         ORDER BY occurred_at DESC
         LIMIT 1`,
        [clickIdCandidate],
      );
      matchedAnalyticsRow = res.rows[0] || null;
    }
    if (!matchedAnalyticsRow && shareCodeTripKey) {
      const res = await exec.query<MatchedAnalyticsHandoffRow>(
        `SELECT site_id, environment, traffic_class, reporting_subject_id, session_key,
                canonical_path, content_family, handoff_id, click_id, product_code,
                physical_sailing_id, hosted_departure_id, journey_kind, analytics_trip_key,
                utm_source, utm_medium, utm_campaign
         FROM dcc_analytics_events
         WHERE event_type = 'seller_handoff_initiated'
           AND analytics_trip_key = $1
           AND LOWER(COALESCE(provider, '')) = $2
         ORDER BY occurred_at DESC
         LIMIT 1`,
        [shareCodeTripKey, providerKey],
      );
      matchedAnalyticsRow = res.rows[0] || null;
    }

    let resolvedSiteId: string;
    let resolvedEnvironment: AnalyticsEnvironment = defaultEnv;
    let isTestTraffic = false;
    let attributionResolution: string;

    if (matchedAnalyticsRow) {
      matchedAnalyticsHandoffCount += 1;
      resolvedSiteId = matchedAnalyticsRow.site_id;
      if (
        matchedAnalyticsRow.environment === "production" ||
        matchedAnalyticsRow.environment === "preview" ||
        matchedAnalyticsRow.environment === "development" ||
        matchedAnalyticsRow.environment === "test"
      ) {
        resolvedEnvironment = matchedAnalyticsRow.environment;
      }
      isTestTraffic = matchedAnalyticsRow.traffic_class === "qa_or_synthetic";
      attributionResolution = "analytics_handoff_matched";
    } else {
      const commerceHandoff = handoffIdCandidate
        ? await getCommercialHandoffById(handoffIdCandidate)
        : null;
      if (commerceHandoff) {
        matchedCommerceHandoffCount += 1;
        const resolved = resolveCanonicalAnalyticsSite(commerceHandoff.originatingSite);
        resolvedSiteId =
          resolved.siteId === "unregistered_or_legacy"
            ? "destinationcommandcenter"
            : resolved.siteId;
        isTestTraffic = Boolean(commerceHandoff.metadata?.isQaTraffic);
        attributionResolution = "commerce_handoff_matched";
      } else {
        inferredFromCampaignOrAccountCount += 1;
        const inferred = inferSiteFromCampaignOrAccount({
          provider: providerKey,
          campaignRaw,
          providerAccount: outcome.providerAccount,
          shareCodeCandidate,
        });
        resolvedSiteId = inferred.siteId;
        attributionResolution = inferred.resolution;
        if (campaignRaw && /(?:^|[_-])(?:qa|test|synthetic)(?:$|[_-])/i.test(campaignRaw)) {
          isTestTraffic = true;
        }
      }
    }

    const canonicalLogicalEventId = buildCanonicalBookingLogicalEventId(
      providerKey,
      outcome.providerAccount,
      outcome.providerBookingRef,
    );

    const isCancelledOrRefunded =
      mappedOutcomeType === "cancelled" || mappedOutcomeType === "refunded";
    // Verified affiliate commissions strictly reflect settled/paid USD commission (never unverified estimates).
    const verifiedCommissionUsd =
      !isCancelledOrRefunded && typeof paidUsd === "number" && paidUsd >= 0
        ? Number(paidUsd.toFixed(2))
        : undefined;

    const occurredIso =
      outcome.providerEventTime && Number.isFinite(Date.parse(outcome.providerEventTime))
        ? new Date(Date.parse(outcome.providerEventTime)).toISOString()
        : outcome.dccRecordedAt;

    const provenance: ConfirmationProvenance = {
      providerVerification: {
        state: resolveVerificationState(outcome, isCancelledOrRefunded),
        verifiedAtIso: outcome.dccRecordedAt.slice(0, 40),
        freshnessAgeSeconds: 0,
      },
    };

    const existingRes = await exec.query<{
      logical_event_id: string;
      environment: string;
      outcome_type: string | null;
      commission_amount_usd: number | string | null;
      analytics_trip_key: string | null;
      props_json: string | Record<string, unknown> | null;
    }>(
      `SELECT logical_event_id, environment, outcome_type, commission_amount_usd, analytics_trip_key, props_json
       FROM dcc_analytics_events
       WHERE logical_event_id = $1
       LIMIT 1`,
      [canonicalLogicalEventId],
    );

    const existingEvent = existingRes.rows[0];
    if (existingEvent) {
      const existingProps = normalizeSqlJson<Record<string, string | number | boolean>>(
        existingEvent.props_json,
        {},
      );
      const nextCommissionUsd = isCancelledOrRefunded
        ? 0
        : verifiedCommissionUsd !== undefined
          ? verifiedCommissionUsd
          : existingEvent.commission_amount_usd !== null &&
              existingEvent.commission_amount_usd !== undefined
            ? Number(existingEvent.commission_amount_usd)
            : null;

      const nextOutcomeType =
        !isCancelledOrRefunded &&
        existingEvent.outcome_type === "commission_settled" &&
        mappedOutcomeType === "confirmed_paid"
          ? "commission_settled"
          : mappedOutcomeType;

      const existingCommNum =
        existingEvent.commission_amount_usd !== null &&
        existingEvent.commission_amount_usd !== undefined
          ? Number(existingEvent.commission_amount_usd)
          : null;

      if (existingEvent.outcome_type === nextOutcomeType && existingCommNum === nextCommissionUsd) {
        continue;
      }

      const mergedProps: Record<string, string | number | boolean> = {
        ...existingProps,
        providerBookingRef: outcome.providerBookingRef.slice(0, 80),
        providerEventType: outcome.eventType.slice(0, 48),
        attributionResolution,
        ...(typeof estimatedUsd === "number"
          ? { estimatedCommissionUsd: Number(estimatedUsd.toFixed(2)) }
          : {}),
      };

      await exec.query(
        `UPDATE dcc_analytics_events
         SET outcome_type = $1,
             commission_amount_usd = $2,
             gross_amount_usd = CASE WHEN $3 THEN 0 ELSE gross_amount_usd END,
             confirmation_provenance_json = $4::jsonb,
             props_json = $5::jsonb,
             processed_at = $6::timestamptz
         WHERE logical_event_id = $7`,
        [
          nextOutcomeType,
          nextCommissionUsd,
          isCancelledOrRefunded,
          JSON.stringify(provenance),
          JSON.stringify(mergedProps),
          outcome.dccRecordedAt,
          canonicalLogicalEventId,
        ],
      );

      const tripKey =
        existingEvent.analytics_trip_key ||
        matchedAnalyticsRow?.analytics_trip_key ||
        shareCodeTripKey;
      if (tripKey) {
        await recomputeTripConfirmedOutcomeAggregate({
          environment: existingEvent.environment,
          analyticsTripKey: tripKey,
          nowIso: outcome.dccRecordedAt,
        });
      }

      updatedExistingBookingsCount += 1;
      byProvider[providerKey] = {
        queued: byProvider[providerKey]?.queued || 0,
        updated: (byProvider[providerKey]?.updated || 0) + 1,
      };
      mutatedInPlace = true;
      continue;
    }

    const effectiveTripKey = matchedAnalyticsRow?.analytics_trip_key || shareCodeTripKey;

    const eventInput: AnalyticsIngestEventInput = {
      schemaVersion: ANALYTICS_SCHEMA_VERSION,
      logicalEventId: canonicalLogicalEventId,
      eventType: "booking_outcome_confirmed",
      occurredAt: occurredIso,
      site: resolvedSiteId,
      environment: resolvedEnvironment,
      provider: providerKey,
      outcomeType: mappedOutcomeType,
      ...(verifiedCommissionUsd !== undefined ? { commissionAmountUsd: verifiedCommissionUsd } : {}),
      ...(handoffIdCandidate || matchedAnalyticsRow?.handoff_id
        ? { handoffId: (handoffIdCandidate || matchedAnalyticsRow?.handoff_id || "").slice(0, 128) }
        : {}),
      ...(clickIdCandidate || matchedAnalyticsRow?.click_id
        ? { clickId: (clickIdCandidate || matchedAnalyticsRow?.click_id || "").slice(0, 128) }
        : {}),
      ...(outcome.bookedProductCode || matchedAnalyticsRow?.product_code
        ? {
            productCode: (
              outcome.bookedProductCode ||
              matchedAnalyticsRow?.product_code ||
              ""
            ).slice(0, 96),
          }
        : {}),
      ...(outcome.bookedDate ? { travelDateHint: outcome.bookedDate.slice(0, 32) } : {}),
      ...(matchedAnalyticsRow?.canonical_path
        ? { path: matchedAnalyticsRow.canonical_path.slice(0, 512) }
        : {}),
      ...(matchedAnalyticsRow?.content_family
        ? { contentFamily: matchedAnalyticsRow.content_family as ContentFamily }
        : {}),
      ...(effectiveTripKey ? { analyticsTripKey: effectiveTripKey } : {}),
      ...(matchedAnalyticsRow?.reporting_subject_id
        ? { reportingSubjectId: matchedAnalyticsRow.reporting_subject_id }
        : {}),
      ...(matchedAnalyticsRow?.session_key
        ? { sessionKey: matchedAnalyticsRow.session_key }
        : {}),
      ...(matchedAnalyticsRow?.physical_sailing_id
        ? { physicalSailingId: matchedAnalyticsRow.physical_sailing_id }
        : {}),
      ...(matchedAnalyticsRow?.hosted_departure_id
        ? { hostedDepartureId: matchedAnalyticsRow.hosted_departure_id }
        : {}),
      ...(matchedAnalyticsRow?.journey_kind
        ? { journeyKind: matchedAnalyticsRow.journey_kind }
        : {}),
      ...(matchedAnalyticsRow?.utm_source ? { utmSource: matchedAnalyticsRow.utm_source } : {}),
      ...(matchedAnalyticsRow?.utm_medium ? { utmMedium: matchedAnalyticsRow.utm_medium } : {}),
      ...(campaignRaw || matchedAnalyticsRow?.utm_campaign
        ? { utmCampaign: (campaignRaw || matchedAnalyticsRow?.utm_campaign || "").slice(0, 120) }
        : {}),
      participantRole: "system",
      confirmationProvenance: provenance,
      isTest: isTestTraffic,
      props: {
        providerBookingRef: outcome.providerBookingRef.slice(0, 80),
        providerEventType: outcome.eventType.slice(0, 48),
        attributionResolution,
        ...(typeof estimatedUsd === "number"
          ? { estimatedCommissionUsd: Number(estimatedUsd.toFixed(2)) }
          : {}),
      },
    };

    pendingIngestBatch.push(eventInput);
    byProvider[providerKey] = {
      queued: (byProvider[providerKey]?.queued || 0) + 1,
      updated: byProvider[providerKey]?.updated || 0,
    };
  }

  for (let i = 0; i < pendingIngestBatch.length; i += 25) {
    const slice = pendingIngestBatch.slice(i, i + 25);
    const collectRes = await collectAnalyticsRawPayload({
      rawBodyText: JSON.stringify({
        deliveryId: `commerce_outcome_bridge_${Date.now()}_${i}`,
        events: slice,
      }),
      headers: new Headers({ "user-agent": "dcc-commercial-outcome-bridge/2.0" }),
      trustedInternalServer: true,
    });
    queuedNewEventsCount += collectRes.queuedCount;
  }

  if (mutatedInPlace) {
    try {
      await exec.query("DELETE FROM dcc_analytics_report_cache");
    } catch {
      // non-fatal cache invalidation
    }
  }

  return {
    evaluatedCount,
    queuedNewEventsCount,
    updatedExistingBookingsCount,
    skippedUnsupportedOrUnresolvedCount,
    matchedAnalyticsHandoffCount,
    matchedCommerceHandoffCount,
    inferredFromCampaignOrAccountCount,
    byProvider,
  };
}

export const bridgeViatorOutcomesToAnalytics = bridgeCommercialOutcomesToAnalytics;

export async function bridgeAndMaterializeCommercialOutcomes(
  outcomes: CommercialOutcomeRecord[],
  options?: {
    mode?: "webhook_push" | "reconcile_import";
    actor?: string;
    defaultEnvironment?: AnalyticsEnvironment;
  },
): Promise<CommercialOutcomeAnalyticsBridgeResult | null> {
  if (!outcomes || outcomes.length === 0) return null;
  try {
    // Flush any queued seller_handoff_initiated events first so handoff matching succeeds immediately.
    await runAnalyticsWorker().catch(() => undefined);

    const bridgeRes = await bridgeCommercialOutcomesToAnalytics(outcomes, {
      defaultEnvironment: options?.defaultEnvironment,
    });

    if (options?.mode) {
      const seenProviders = new Map<ProviderOutcomeFeedKey, { account: string | null; cnt: number }>();
      for (const o of outcomes) {
        const p = (o.provider || "").toLowerCase();
        if (p === "viator" || p === "getyourguide" || p === "fareharbor" || p === "direct") {
          const cur = seenProviders.get(p) || { account: o.providerAccount || null, cnt: 0 };
          cur.cnt += 1;
          seenProviders.set(p, cur);
        }
      }
      for (const [prov, info] of seenProviders.entries()) {
        await recordProviderWebhookOrImportSync({
          provider: prov,
          mode: options.mode,
          providerAccount: info.account,
          bridgedCount:
            (bridgeRes.byProvider[prov]?.queued || 0) + (bridgeRes.byProvider[prov]?.updated || 0),
          actor: options.actor,
        }).catch(() => undefined);
      }
    }

    if (bridgeRes.queuedNewEventsCount > 0) {
      await runAnalyticsWorker().catch(() => undefined);
    }

    return bridgeRes;
  } catch {
    return null;
  }
}
