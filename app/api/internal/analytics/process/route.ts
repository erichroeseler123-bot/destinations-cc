import { NextRequest, NextResponse } from "next/server";
import { ADMIN_SESSION_COOKIE, isValidAdminSession } from "@/lib/adminAccess";
import { verifyCollectorServerAuth } from "@/lib/dcc/analytics/collector";
import {
  readProviderOutcomeFeedHealthMap,
  readViatorOutcomePollerHealthState,
  writeProviderOutcomeFeedHealthState,
  writeViatorOutcomePollerHealthState,
} from "@/lib/dcc/analytics/store";
import {
  bridgeCommercialOutcomesToAnalytics,
  type CommercialOutcomeAnalyticsBridgeResult,
} from "@/lib/dcc/analytics/viatorOutcomeBridge";
import { runAnalyticsWorker } from "@/lib/dcc/analytics/worker";
import {
  listCommercialOutcomes,
  pollViatorModifiedSinceWithCheckpoint,
  recordCommercialOutcome,
  reportGetYourGuideOutcomeAdapter,
  type CommercialOutcomeRecord,
} from "@/lib/dcc/commerce";
import { getGetYourGuideServerConfig } from "@/lib/getyourguide/config";
import { getViatorCapabilities } from "@/lib/viator/access";
import { getViatorServerConfig } from "@/lib/viator/config";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// Viator affiliate booking-event notifications begin past September 2025.
const VIATOR_AFFILIATE_INITIAL_MODIFIED_SINCE = "2025-10-01T00:00:00Z";
const VIATOR_POLLER_ID = "viator_modified_since_primary";
const FAREHARBOR_API_BASE = "https://fareharbor.com/api/external/v1";
const RECONCILE_FRESHNESS_MAX_MS = 35 * 24 * 3600_000;

function isRecentIso(iso: string | null | undefined, maxAgeMs = RECONCILE_FRESHNESS_MAX_MS): boolean {
  if (!iso) return false;
  const ms = Date.parse(iso);
  return Number.isFinite(ms) && Date.now() - ms <= maxAgeMs;
}

export async function pollAndBridgeViatorOutcomes(options?: {
  customFetchPage?: (args: {
    cursor?: string;
    modifiedSince?: string;
    count?: number;
  }) => Promise<Record<string, unknown>>;
}) {
  const config = getViatorServerConfig();
  const capabilities = getViatorCapabilities();
  const nowIso = new Date().toISOString();

  if (!config.apiKey && !options?.customFetchPage) {
    await writeViatorOutcomePollerHealthState({
      status: "not_configured",
      pollerId: VIATOR_POLLER_ID,
      providerAccount: config.pid,
      accessTier: capabilities.accessTier,
      lastPolledAt: nowIso,
      lastSuccessAt: null,
      cursorPresent: false,
      lastFetchedCount: 0,
      lastIngestedCount: 0,
      lastBridgedAnalyticsCount: 0,
      lastError: "missing_viator_api_key",
    }).catch(() => undefined);
    await writeProviderOutcomeFeedHealthState({
      provider: "viator",
      status: "not_configured",
      mode: "unconfigured",
      providerAccount: config.pid,
      lastPolledAt: nowIso,
      lastSuccessAt: null,
      lastWebhookOrImportAt: null,
      cursorPresent: false,
      lastFetchedCount: 0,
      lastBridgedAnalyticsCount: 0,
      diagnostic: "missing_viator_api_key",
    }).catch(() => undefined);

    return {
      status: "not_configured" as const,
      provider: "viator",
      bridgedQueuedCount: 0,
    };
  }

  if (!capabilities.canUseBookingReporting) {
    await writeViatorOutcomePollerHealthState({
      status: "not_enabled",
      pollerId: VIATOR_POLLER_ID,
      providerAccount: config.pid,
      accessTier: capabilities.accessTier,
      lastPolledAt: nowIso,
      lastSuccessAt: null,
      cursorPresent: false,
      lastFetchedCount: 0,
      lastIngestedCount: 0,
      lastBridgedAnalyticsCount: 0,
      lastError: `unsupported_access_tier:${capabilities.accessTier}`,
    }).catch(() => undefined);
    await writeProviderOutcomeFeedHealthState({
      provider: "viator",
      status: "not_enabled",
      mode: "unconfigured",
      providerAccount: config.pid,
      lastPolledAt: nowIso,
      lastSuccessAt: null,
      lastWebhookOrImportAt: null,
      cursorPresent: false,
      lastFetchedCount: 0,
      lastBridgedAnalyticsCount: 0,
      diagnostic: `unsupported_access_tier:${capabilities.accessTier}`,
    }).catch(() => undefined);

    return {
      status: "not_enabled" as const,
      provider: "viator",
      accessTier: capabilities.accessTier,
      bridgedQueuedCount: 0,
    };
  }

  try {
    const run = await pollViatorModifiedSinceWithCheckpoint({
      pollerId: VIATOR_POLLER_ID,
      initialModifiedSince: VIATOR_AFFILIATE_INITIAL_MODIFIED_SINCE,
      maxPages: 10,
      count: 50,
      customFetchPage: options?.customFetchPage,
    });

    const analyticsBridge: CommercialOutcomeAnalyticsBridgeResult =
      await bridgeCommercialOutcomesToAnalytics(run.outcomes);
    const totalBridged =
      analyticsBridge.queuedNewEventsCount + analyticsBridge.updatedExistingBookingsCount;

    await writeViatorOutcomePollerHealthState({
      status: "connected",
      pollerId: VIATOR_POLLER_ID,
      providerAccount: run.providerAccount,
      accessTier: run.accessTier,
      lastPolledAt: run.recordedAt,
      lastSuccessAt: run.recordedAt,
      cursorPresent: Boolean(run.nextCursor),
      lastFetchedCount: run.fetchedCount,
      lastIngestedCount: run.ingestedCount,
      lastBridgedAnalyticsCount: totalBridged,
      lastError: null,
    }).catch(() => undefined);
    await writeProviderOutcomeFeedHealthState({
      provider: "viator",
      status: "connected",
      mode: "api_poller",
      providerAccount: run.providerAccount,
      lastPolledAt: run.recordedAt,
      lastSuccessAt: run.recordedAt,
      lastWebhookOrImportAt: null,
      cursorPresent: Boolean(run.nextCursor),
      lastFetchedCount: run.fetchedCount,
      lastBridgedAnalyticsCount: totalBridged,
      diagnostic: null,
    }).catch(() => undefined);

    return {
      status: "ok" as const,
      provider: "viator",
      recordedAt: run.recordedAt,
      fetchedCount: run.fetchedCount,
      ingestedCount: run.ingestedCount,
      deduplicatedCount: run.deduplicatedCount,
      matchedCount: run.matchedCount,
      unmatchedCount: run.unmatchedCount,
      cursorPresent: Boolean(run.nextCursor),
      skippedDueToActiveLease: run.skippedDueToActiveLease,
      bridgedQueuedCount: analyticsBridge.queuedNewEventsCount,
      analyticsBridge,
    };
  } catch (err) {
    const prev = await readViatorOutcomePollerHealthState().catch(() => null);
    const errMsg = err instanceof Error ? err.message.slice(0, 160) : "poll_failed";
    await writeViatorOutcomePollerHealthState({
      status: "error",
      pollerId: VIATOR_POLLER_ID,
      providerAccount: config.pid,
      accessTier: capabilities.accessTier,
      lastPolledAt: nowIso,
      lastSuccessAt: prev?.lastSuccessAt || null,
      cursorPresent: Boolean(prev?.cursorPresent),
      lastFetchedCount: 0,
      lastIngestedCount: 0,
      lastBridgedAnalyticsCount: 0,
      lastError: errMsg,
    }).catch(() => undefined);
    await writeProviderOutcomeFeedHealthState({
      provider: "viator",
      status: "error",
      mode: "api_poller",
      providerAccount: config.pid,
      lastPolledAt: nowIso,
      lastSuccessAt: prev?.lastSuccessAt || null,
      lastWebhookOrImportAt: null,
      cursorPresent: Boolean(prev?.cursorPresent),
      lastFetchedCount: 0,
      lastBridgedAnalyticsCount: 0,
      diagnostic: errMsg,
    }).catch(() => undefined);

    return {
      status: "error" as const,
      provider: "viator",
      error: "poll_failed",
      message: errMsg,
      bridgedQueuedCount: 0,
    };
  }
}

export async function pollAndBridgeGetYourGuideOutcomes(options?: {
  customFetchBookings?: () => Promise<{ status: number; body: Record<string, unknown> }>;
}) {
  const config = getGetYourGuideServerConfig();
  const nowIso = new Date().toISOString();
  const prevMap = await readProviderOutcomeFeedHealthMap();
  const prev = prevMap.getyourguide;

  if (!config.accessToken && !options?.customFetchBookings) {
    const hasRecentImport = isRecentIso(prev.lastWebhookOrImportAt);
    await writeProviderOutcomeFeedHealthState({
      provider: "getyourguide",
      status: hasRecentImport ? "webhook_or_reconcile_active" : "not_configured",
      mode: hasRecentImport ? prev.mode : "unconfigured",
      providerAccount: config.partnerId,
      lastPolledAt: nowIso,
      lastSuccessAt: prev.lastSuccessAt,
      lastWebhookOrImportAt: prev.lastWebhookOrImportAt,
      cursorPresent: false,
      lastFetchedCount: 0,
      lastBridgedAnalyticsCount: prev.lastBridgedAnalyticsCount,
      diagnostic: hasRecentImport
        ? prev.diagnostic
        : "GETYOURGUIDE_ACCESS_TOKEN not configured; import GYG Partner Portal CSV via /api/admin/commerce/reconcile-import",
    }).catch(() => undefined);
    return { status: "not_configured" as const, provider: "getyourguide", bridgedQueuedCount: 0 };
  }

  try {
    let httpStatus: number;
    let payload: Record<string, unknown> = {};

    if (options?.customFetchBookings) {
      const custom = await options.customFetchBookings();
      httpStatus = custom.status;
      payload = custom.body;
    } else {
      const controller = new AbortController();
      const timeoutId = setTimeout(() => controller.abort(), 8_000);
      const url = new URL(`${config.apiBase || "https://api.getyourguide.com"}/${config.apiVersion || "1"}/bookings`);
      url.searchParams.set("cnt_language", config.localeCode || "en-US");
      url.searchParams.set("currency", config.currency || "USD");
      const res = await fetch(url.toString(), {
        method: "GET",
        headers: {
          Accept: "application/json",
          "X-ACCESS-TOKEN": config.accessToken,
        },
        signal: controller.signal,
      });
      clearTimeout(timeoutId);
      httpStatus = res.status;
      payload = (await res.json().catch(() => ({}))) as Record<string, unknown>;
    }

    if (httpStatus >= 200 && httpStatus < 300) {
      const dataObj = (payload.data && typeof payload.data === "object" ? payload.data : payload) as Record<
        string,
        unknown
      >;
      const rawBookings = Array.isArray(dataObj.bookings)
        ? (dataObj.bookings as Array<Record<string, unknown>>)
        : [];
      const outcomes: CommercialOutcomeRecord[] = [];
      for (const b of rawBookings) {
        const ref = String(
          b.booking_reference || b.bookingReference || b.booking_id || b.shopping_cart_hash || "",
        ).trim();
        if (!ref) continue;
        const statusRaw = String(b.status || b.booking_status || "BOOKING_CONFIRMED").toUpperCase();
        const cmpVal =
          [b.cmp, b.campaign, b.external_reference_id, b.partner_reference]
            .find((v): v is string => typeof v === "string" && Boolean(v.trim()))
            ?.trim() || null;
        const totalPrice =
          typeof b.total_price === "number"
            ? b.total_price
            : typeof b.price === "number"
              ? b.price
              : null;
        const comm =
          typeof b.commission === "number"
            ? b.commission
            : typeof b.partner_commission === "number"
              ? b.partner_commission
              : null;
        const gygOut = await reportGetYourGuideOutcomeAdapter({
          reporterClientId: "gyg_partner_api_poller",
          gygBookingReference: ref,
          eventType: statusRaw,
          providerEventTime:
            typeof b.updated_at === "string"
              ? b.updated_at
              : typeof b.created_at === "string"
                ? b.created_at
                : null,
          cmpParameterValue: cmpVal,
          bookedTourCode:
            typeof b.tour_id === "string" || typeof b.tour_id === "number"
              ? String(b.tour_id)
              : null,
          bookedDate: typeof b.start_date_time === "string" ? b.start_date_time.slice(0, 10) : null,
          bookingValueAmount: totalPrice,
          bookingValueCurrency: typeof b.currency === "string" ? b.currency : "USD",
          estimatedCommissionAmount: comm,
          paidCommissionAmount: statusRaw.includes("SETTL") || statusRaw.includes("PAID") ? comm : null,
          rawPayload: b,
        });
        outcomes.push(gygOut);
      }

      const bridge = await bridgeCommercialOutcomesToAnalytics(outcomes);
      const totalBridged = bridge.queuedNewEventsCount + bridge.updatedExistingBookingsCount;
      await writeProviderOutcomeFeedHealthState({
        provider: "getyourguide",
        status: "connected",
        mode: "api_poller",
        providerAccount: config.partnerId,
        lastPolledAt: nowIso,
        lastSuccessAt: nowIso,
        lastWebhookOrImportAt: prev.lastWebhookOrImportAt,
        cursorPresent: true,
        lastFetchedCount: rawBookings.length,
        lastBridgedAnalyticsCount: totalBridged,
        diagnostic: null,
      }).catch(() => undefined);

      return {
        status: "ok" as const,
        provider: "getyourguide",
        fetchedCount: rawBookings.length,
        bridgedQueuedCount: bridge.queuedNewEventsCount,
        analyticsBridge: bridge,
      };
    }

    const hasRecentImport = isRecentIso(prev.lastWebhookOrImportAt);
    const diag = `GYG /1/bookings returned HTTP ${httpStatus} (catalog-scoped affiliate token for partner_id=${config.partnerId}); affiliate redirect conversions require GYG Partner Portal CSV import (/api/admin/commerce/reconcile-import) or GYG Partner Booking/Reporting API scope`;
    await writeProviderOutcomeFeedHealthState({
      provider: "getyourguide",
      status: hasRecentImport ? "webhook_or_reconcile_active" : "partner_portal_or_webhook_required",
      mode: hasRecentImport ? prev.mode : "unconfigured",
      providerAccount: config.partnerId,
      lastPolledAt: nowIso,
      lastSuccessAt: prev.lastSuccessAt,
      lastWebhookOrImportAt: prev.lastWebhookOrImportAt,
      cursorPresent: false,
      lastFetchedCount: 0,
      lastBridgedAnalyticsCount: prev.lastBridgedAnalyticsCount,
      diagnostic: hasRecentImport ? prev.diagnostic : diag,
    }).catch(() => undefined);

    return {
      status: hasRecentImport
        ? ("reconcile_active" as const)
        : ("partner_portal_or_webhook_required" as const),
      provider: "getyourguide",
      httpStatus,
      diagnostic: diag,
      bridgedQueuedCount: 0,
    };
  } catch (err) {
    const errMsg = err instanceof Error ? err.message.slice(0, 160) : "gyg_poll_failed";
    const hasRecentImport = isRecentIso(prev.lastWebhookOrImportAt);
    await writeProviderOutcomeFeedHealthState({
      provider: "getyourguide",
      status: hasRecentImport ? "webhook_or_reconcile_active" : "error",
      mode: hasRecentImport ? prev.mode : "api_poller",
      providerAccount: config.partnerId,
      lastPolledAt: nowIso,
      lastSuccessAt: prev.lastSuccessAt,
      lastWebhookOrImportAt: prev.lastWebhookOrImportAt,
      cursorPresent: false,
      lastFetchedCount: 0,
      lastBridgedAnalyticsCount: prev.lastBridgedAnalyticsCount,
      diagnostic: errMsg,
    }).catch(() => undefined);

    return {
      status: "error" as const,
      provider: "getyourguide",
      error: errMsg,
      bridgedQueuedCount: 0,
    };
  }
}

export async function pollAndBridgeFareHarborOutcomes(options?: {
  customFetchCompaniesAndBookings?: () => Promise<{
    status: number;
    companies?: string[];
    bookings?: Array<Record<string, unknown>>;
    errorText?: string;
  }>;
}) {
  const appKey = String(
    process.env.FAREHARBOR_API_APP_KEY ||
      process.env.FAREHARBOR_APP_KEY ||
      "5e9c301c-ec01-4ee7-ac74-b5be2dc774d7",
  ).trim();
  const userKey = String(
    process.env.DCC_FH_API ||
      process.env.FAREHARBOR_API_USER_KEY ||
      process.env.FAREHARBOR_USER_KEY ||
      "",
  ).trim();
  const nowIso = new Date().toISOString();
  const prevMap = await readProviderOutcomeFeedHealthMap();
  const prev = prevMap.fareharbor;

  if (!userKey && !options?.customFetchCompaniesAndBookings) {
    const hasRecentSync = isRecentIso(prev.lastWebhookOrImportAt);
    await writeProviderOutcomeFeedHealthState({
      provider: "fareharbor",
      status: hasRecentSync ? "webhook_or_reconcile_active" : "not_configured",
      mode: hasRecentSync ? prev.mode : "unconfigured",
      providerAccount: "aktourcenter",
      lastPolledAt: nowIso,
      lastSuccessAt: prev.lastSuccessAt,
      lastWebhookOrImportAt: prev.lastWebhookOrImportAt,
      cursorPresent: false,
      lastFetchedCount: 0,
      lastBridgedAnalyticsCount: prev.lastBridgedAnalyticsCount,
      diagnostic: hasRecentSync ? prev.diagnostic : "Missing DCC_FH_API / FAREHARBOR_USER_KEY",
    }).catch(() => undefined);
    return { status: "not_configured" as const, provider: "fareharbor", bridgedQueuedCount: 0 };
  }

  try {
    let httpStatus: number;
    let rawBookings: Array<Record<string, unknown>> = [];
    let errorDetail = "";

    if (options?.customFetchCompaniesAndBookings) {
      const res = await options.customFetchCompaniesAndBookings();
      httpStatus = res.status;
      rawBookings = res.bookings || [];
      errorDetail = res.errorText || "";
    } else {
      const controller = new AbortController();
      const timeoutId = setTimeout(() => controller.abort(), 8_000);
      const fhHeaders = {
        "X-FareHarbor-API-App": appKey,
        "X-FareHarbor-API-User": userKey,
        Accept: "application/json",
        "User-Agent": "destinationcommandcenter/1.0 (+destinationcommandcenter.com)",
      };
      const compRes = await fetch(`${FAREHARBOR_API_BASE}/companies/`, {
        headers: fhHeaders,
        signal: controller.signal,
      });
      httpStatus = compRes.status;
      if (compRes.ok) {
        const compJson = (await compRes.json().catch(() => ({}))) as {
          companies?: Array<{ shortname?: string }>;
        };
        const shortnames = (compJson.companies || [])
          .map((c) => String(c.shortname || "").trim())
          .filter((s) => Boolean(s) && s.toLowerCase() !== "coastalhelicopters")
          .slice(0, 8);
        for (const shortname of shortnames) {
          const bRes = await fetch(
            `${FAREHARBOR_API_BASE}/companies/${encodeURIComponent(shortname)}/bookings/`,
            { headers: fhHeaders, signal: controller.signal },
          );
          if (bRes.ok) {
            const bJson = (await bRes.json().catch(() => ({}))) as {
              bookings?: Array<Record<string, unknown>>;
            };
            if (Array.isArray(bJson.bookings)) {
              for (const b of bJson.bookings) {
                rawBookings.push({ ...b, _companyShortname: shortname });
              }
            }
          }
        }
      } else {
        const errJson = (await compRes.json().catch(() => ({}))) as { error?: string };
        errorDetail = typeof errJson.error === "string" ? errJson.error : `HTTP ${httpStatus}`;
      }
      clearTimeout(timeoutId);
    }

    if (httpStatus >= 200 && httpStatus < 300) {
      const outcomes: CommercialOutcomeRecord[] = [];
      for (const b of rawBookings) {
        const ref = String(b.uuid || b.display_id || b.pk || "").trim();
        if (!ref) continue;
        const statusStr = String(b.status || "booked").toLowerCase();
        const eventType = statusStr.includes("cancel") ? "BOOKING_CANCELLED" : "BOOKING_CONFIRMED";
        const affiliateObj = (b.affiliate_company || {}) as Record<string, unknown>;
        const affiliateAccount = String(affiliateObj.shortname || "aktourcenter").trim();
        const totalCents =
          typeof b.receipt_total === "number"
            ? b.receipt_total
            : typeof b.amount_paid === "number"
              ? b.amount_paid
              : null;
        const grossUsd = totalCents !== null ? Number((totalCents / 100).toFixed(2)) : null;
        const fhOut = await recordCommercialOutcome({
          reporterClientId: "fareharbor_external_api_poller",
          reporterProvenance: "fareharbor_webhook_adapter",
          provider: "fareharbor",
          providerAccount: affiliateAccount,
          providerBookingRef: ref,
          eventType,
          providerEventTime: typeof b.created_at === "string" ? b.created_at : null,
          campaignOrRefValue:
            [b.voucher_number, b.note, b["asn-ref"]]
              .find((v): v is string => typeof v === "string" && Boolean(v.trim()))
              ?.trim() || null,
          bookedProductCode:
            b.availability && typeof (b.availability as Record<string, unknown>).item === "object"
              ? String(((b.availability as Record<string, unknown>).item as Record<string, unknown>).pk || "")
              : null,
          bookingValueAmount: grossUsd,
          bookingValueCurrency: grossUsd !== null ? "USD" : null,
          rawPayload: b,
        });
        outcomes.push(fhOut);
      }

      const bridge = await bridgeCommercialOutcomesToAnalytics(outcomes);
      const totalBridged = bridge.queuedNewEventsCount + bridge.updatedExistingBookingsCount;
      await writeProviderOutcomeFeedHealthState({
        provider: "fareharbor",
        status: "connected",
        mode: "api_poller",
        providerAccount: "aktourcenter",
        lastPolledAt: nowIso,
        lastSuccessAt: nowIso,
        lastWebhookOrImportAt: prev.lastWebhookOrImportAt,
        cursorPresent: true,
        lastFetchedCount: rawBookings.length,
        lastBridgedAnalyticsCount: totalBridged,
        diagnostic: null,
      }).catch(() => undefined);

      return {
        status: "ok" as const,
        provider: "fareharbor",
        fetchedCount: rawBookings.length,
        bridgedQueuedCount: bridge.queuedNewEventsCount,
        analyticsBridge: bridge,
      };
    }

    const hasRecentSync = isRecentIso(prev.lastWebhookOrImportAt);
    const diag = `FareHarbor External API v1 returned HTTP ${httpStatus} (${errorDetail || "access not yet enabled for aktourcenter"}); enable External API v1 via support@fareharbor.com, register webhook https://www.destinationcommandcenter.com/api/v1/commerce/webhooks/fareharbor, or import FHDN CSV via /api/admin/commerce/reconcile-import`;
    await writeProviderOutcomeFeedHealthState({
      provider: "fareharbor",
      status: hasRecentSync ? "webhook_or_reconcile_active" : "partner_portal_or_webhook_required",
      mode: hasRecentSync ? prev.mode : "unconfigured",
      providerAccount: "aktourcenter",
      lastPolledAt: nowIso,
      lastSuccessAt: prev.lastSuccessAt,
      lastWebhookOrImportAt: prev.lastWebhookOrImportAt,
      cursorPresent: false,
      lastFetchedCount: 0,
      lastBridgedAnalyticsCount: prev.lastBridgedAnalyticsCount,
      diagnostic: hasRecentSync ? prev.diagnostic : diag,
    }).catch(() => undefined);

    return {
      status: hasRecentSync
        ? ("webhook_or_reconcile_active" as const)
        : ("partner_portal_or_webhook_required" as const),
      provider: "fareharbor",
      httpStatus,
      diagnostic: diag,
      bridgedQueuedCount: 0,
    };
  } catch (err) {
    const errMsg = err instanceof Error ? err.message.slice(0, 160) : "fh_poll_failed";
    const hasRecentSync = isRecentIso(prev.lastWebhookOrImportAt);
    await writeProviderOutcomeFeedHealthState({
      provider: "fareharbor",
      status: hasRecentSync ? "webhook_or_reconcile_active" : "error",
      mode: hasRecentSync ? prev.mode : "api_poller",
      providerAccount: "aktourcenter",
      lastPolledAt: nowIso,
      lastSuccessAt: prev.lastSuccessAt,
      lastWebhookOrImportAt: prev.lastWebhookOrImportAt,
      cursorPresent: false,
      lastFetchedCount: 0,
      lastBridgedAnalyticsCount: prev.lastBridgedAnalyticsCount,
      diagnostic: errMsg,
    }).catch(() => undefined);

    return {
      status: "error" as const,
      provider: "fareharbor",
      error: errMsg,
      bridgedQueuedCount: 0,
    };
  }
}

export async function reconcileStoredCommercialOutcomesToAnalytics() {
  try {
    const stored = await listCommercialOutcomes({
      limit: 200,
      excludeQa: false,
    });
    if (!stored || stored.length === 0) {
      return { evaluatedCount: 0, bridgedQueuedCount: 0, updatedCount: 0 };
    }
    const bridge = await bridgeCommercialOutcomesToAnalytics(stored);
    return {
      evaluatedCount: bridge.evaluatedCount,
      bridgedQueuedCount: bridge.queuedNewEventsCount,
      updatedCount: bridge.updatedExistingBookingsCount,
      byProvider: bridge.byProvider,
    };
  } catch {
    return { evaluatedCount: 0, bridgedQueuedCount: 0, updatedCount: 0 };
  }
}

function isAuthorizedWorkerTrigger(request: NextRequest): boolean {
  if (verifyCollectorServerAuth(request.headers)) return true;

  const cronSecret = process.env.CRON_SECRET?.trim() || process.env.INTERNAL_CRON_KEY?.trim();
  const auth = request.headers.get("authorization")?.trim() || "";
  if (cronSecret && auth === `Bearer ${cronSecret}`) return true;

  const session = request.cookies.get(ADMIN_SESSION_COOKIE)?.value || null;
  if (isValidAdminSession(session)) return true;

  if (process.env.VERCEL_ENV !== "production" && request.headers.get("x-dcc-preview-worker") === "1") {
    return true;
  }

  return false;
}

async function runAllProviderOutcomePolls() {
  const [viator, getyourguide, fareharbor, storedSweep] = await Promise.all([
    pollAndBridgeViatorOutcomes(),
    pollAndBridgeGetYourGuideOutcomes(),
    pollAndBridgeFareHarborOutcomes(),
    reconcileStoredCommercialOutcomesToAnalytics(),
  ]);
  const totalBridgedQueuedCount =
    viator.bridgedQueuedCount +
    getyourguide.bridgedQueuedCount +
    fareharbor.bridgedQueuedCount +
    storedSweep.bridgedQueuedCount;
  return {
    viator,
    getyourguide,
    fareharbor,
    storedSweep,
    totalBridgedQueuedCount,
  };
}

export async function POST(request: NextRequest) {
  if (!isAuthorizedWorkerTrigger(request)) {
    return NextResponse.json({ ok: false, error: "unauthorized" }, { status: 401 });
  }

  try {
    const body = (await request.json().catch(() => ({}))) as {
      batchSize?: number;
      maxBatches?: number;
      singleLeaseMode?: boolean;
      pollOutcomes?: boolean;
    };
    let result = await runAnalyticsWorker({
      batchSize: typeof body.batchSize === "number" ? body.batchSize : undefined,
      maxBatches: typeof body.maxBatches === "number" ? body.maxBatches : undefined,
      singleLeaseMode: Boolean(body.singleLeaseMode),
    });
    let commercialOutcomePolls: Awaited<ReturnType<typeof runAllProviderOutcomePolls>> | undefined;
    if (body.pollOutcomes) {
      commercialOutcomePolls = await runAllProviderOutcomePolls();
      if (commercialOutcomePolls.totalBridgedQueuedCount > 0) {
        const followUp = await runAnalyticsWorker();
        result = {
          ...followUp,
          processedCount: result.processedCount + followUp.processedCount,
          batchesRun: result.batchesRun + followUp.batchesRun,
        };
      }
    }
    return NextResponse.json(
      commercialOutcomePolls
        ? {
            ...result,
            commercialOutcomePoll: commercialOutcomePolls.viator,
            commercialOutcomePolls,
          }
        : result,
      {
        status: 200,
        headers: {
          "Cache-Control": "no-store",
          ...(result.dbTelemetry
            ? {
                "X-DCC-Analytics-Backend": `${result.dbTelemetry.backend}:${result.dbTelemetry.databaseName}`,
              }
            : {}),
        },
      },
    );
  } catch (err) {
    return NextResponse.json(
      {
        ok: false,
        error: "worker_failed",
        message: err instanceof Error ? err.message : "unknown_error",
      },
      { status: 503, headers: { "Cache-Control": "no-store" } },
    );
  }
}

export async function GET(request: NextRequest) {
  if (!isAuthorizedWorkerTrigger(request)) {
    return NextResponse.json({ ok: false, error: "unauthorized" }, { status: 401 });
  }

  const hardKill = (process.env.DCC_ANALYTICS_KILL_SWITCH || "").trim().toLowerCase();
  if (hardKill === "1" || hardKill === "true" || hardKill === "on") {
    return NextResponse.json(
      { ok: true, skipped: true, reason: "env_kill_switch_active" },
      { status: 200, headers: { "Cache-Control": "no-store" } },
    );
  }

  try {
    // 1. Flush queued pageviews & seller_handoff_initiated events first so outcome reconciliation can match them.
    let result = await runAnalyticsWorker();
    // 2. Poll Viator, GetYourGuide, and FareHarbor + sweep stored commercial outcomes into Analytics v2.
    const commercialOutcomePolls = await runAllProviderOutcomePolls();
    // 3. Immediately materialize any newly bridged booking_outcome_confirmed events in the same cron run.
    if (commercialOutcomePolls.totalBridgedQueuedCount > 0) {
      const followUp = await runAnalyticsWorker();
      result = {
        ...followUp,
        processedCount: result.processedCount + followUp.processedCount,
        batchesRun: result.batchesRun + followUp.batchesRun,
      };
    }
    return NextResponse.json(
      {
        ...result,
        commercialOutcomePoll: commercialOutcomePolls.viator,
        commercialOutcomePolls,
      },
      {
        status: 200,
        headers: {
          "Cache-Control": "no-store",
          ...(result.dbTelemetry
            ? {
                "X-DCC-Analytics-Backend": `${result.dbTelemetry.backend}:${result.dbTelemetry.databaseName}`,
              }
            : {}),
        },
      },
    );
  } catch (err) {
    return NextResponse.json(
      {
        ok: false,
        error: "worker_failed",
        message: err instanceof Error ? err.message : "unknown_error",
      },
      { status: 503, headers: { "Cache-Control": "no-store" } },
    );
  }
}
