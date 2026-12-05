import { NextResponse } from "next/server";
import { authorizeControlCenterCaller } from "@/lib/adminAccess";
import {
  OPERATOR_MOR_RECONCILIATION_GOVERNANCE,
  classifyOperatorMorStatus,
  evaluateOperatorMorSettlementLedger,
  getCommercialHandoffById,
  isDccInternalArtifactNotProviderConfirmation,
  listCommercialOutcomes,
  recordCommercialOutcome,
  type CommercialOutcomeRecord,
  type CommercialProvider,
} from "@/lib/dcc/commerce";
import { syncAuthorizedBookingToCruisePromenade } from "@/lib/dcc/commerce/directOperatorActivationKit";
import { syncDurableLedgerWithPostgres } from "@/lib/dcc/storage/durableTransactionalStore";
import { bridgeAndMaterializeCommercialOutcomes } from "@/lib/dcc/analytics/viatorOutcomeBridge";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const NO_STORE_HEADERS = {
  "Cache-Control": "no-store, no-cache, must-revalidate",
  "X-Robots-Tag": "noindex, nofollow",
};

export const FAREHARBOR_WEBHOOK_ENDPOINT_URL =
  "https://www.destinationcommandcenter.com/api/v1/commerce/webhooks/fareharbor";

export const SAMPLE_RECONCILE_CSV = [
  "booking_ref,provider,handoff_id,product_code,gross_usd,commission_usd,status,booked_date,party_size,share_code,traveler_id",
  "VIA-2027-991042,viator,hof_sample_jfd_01,6251SHOREXICEWALK,918.00,73.44,confirmed,2027-06-14,2,,ctx_jfd_01",
  "GYG-2027-558210,getyourguide,,t598272,896.00,71.68,settled,2027-07-08,4,CPPLAN27,",
].join("\n");

type SupportedImportProvider = "viator" | "getyourguide" | "fareharbor" | "direct";

const ALLOWED_PROVIDERS = new Set<SupportedImportProvider>([
  "viator",
  "getyourguide",
  "fareharbor",
  "direct",
]);

function normalizeHeaderKey(raw: string): string {
  return raw
    .replace(/^\uFEFF/, "")
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "");
}

function parseRfc4180Csv(rawCsv: string): Array<Record<string, string>> {
  const cleaned = rawCsv.replace(/^\uFEFF/, "").trim();
  if (!cleaned) return [];

  const rows: string[][] = [];
  let currentRow: string[] = [];
  let currentField = "";
  let inQuotes = false;

  for (let i = 0; i < cleaned.length; i += 1) {
    const ch = cleaned[i];
    if (inQuotes) {
      if (ch === '"') {
        if (cleaned[i + 1] === '"') {
          currentField += '"';
          i += 1;
        } else {
          inQuotes = false;
        }
      } else {
        currentField += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === ",") {
      currentRow.push(currentField);
      currentField = "";
    } else if (ch === "\r" || ch === "\n") {
      if (ch === "\r" && cleaned[i + 1] === "\n") {
        i += 1;
      }
      currentRow.push(currentField);
      currentField = "";
      if (currentRow.some((cell) => cell.trim().length > 0)) {
        rows.push(currentRow);
      }
      currentRow = [];
    } else {
      currentField += ch;
    }
  }

  currentRow.push(currentField);
  if (currentRow.some((cell) => cell.trim().length > 0)) {
    rows.push(currentRow);
  }

  if (rows.length < 2) return [];

  const headers = rows[0].map(normalizeHeaderKey);
  const objects: Array<Record<string, string>> = [];

  for (let r = 1; r < rows.length; r += 1) {
    const row = rows[r];
    const obj: Record<string, string> = {};
    for (let c = 0; c < headers.length; c += 1) {
      const key = headers[c];
      if (!key) continue;
      obj[key] = (row[c] ?? "").trim();
    }
    if (Object.values(obj).some((val) => val.length > 0)) {
      objects.push(obj);
    }
  }

  return objects;
}

function pickField(
  normalizedRow: Record<string, unknown>,
  aliases: readonly string[],
): string {
  for (const alias of aliases) {
    const val = normalizedRow[alias];
    if (val !== undefined && val !== null) {
      const str = String(val).trim();
      if (str.length > 0) return str;
    }
  }
  return "";
}

function detectCurrencyFromRawMoney(raw: string): string | null {
  if (!raw) return null;
  if (raw.includes("€") || /\bEUR\b/i.test(raw)) return "EUR";
  if (raw.includes("£") || /\bGBP\b/i.test(raw)) return "GBP";
  if (/\bCAD\b|CA\$/i.test(raw)) return "CAD";
  if (/\bAUD\b|A\$/i.test(raw)) return "AUD";
  if (raw.includes("$") || /\bUSD\b/i.test(raw)) return "USD";
  return null;
}

function normalizeCurrencyCode(raw: string, fallback = "USD"): string {
  const clean = raw.trim().toUpperCase();
  if (/^[A-Z]{3}$/.test(clean)) return clean;
  if (clean === "€") return "EUR";
  if (clean === "£") return "GBP";
  if (clean === "$") return "USD";
  return fallback;
}

function parseMoneyAmount(raw: string): number | null {
  if (!raw) return null;
  const cleaned = raw
    .replace(/CA\$|A\$|US\$|\b(?:USD|EUR|GBP|CAD|AUD)\b|[$€£,\s]/gi, "")
    .trim();
  if (!cleaned) return null;
  const parsed = Number(cleaned);
  if (!Number.isFinite(parsed)) return null;
  return Number(parsed.toFixed(2));
}

function normalizeProvider(
  raw: string,
  fallback: SupportedImportProvider,
): CommercialProvider {
  const lower = raw.trim().toLowerCase();
  if (!lower) return fallback;
  if (lower.includes("viator") || lower.includes("tripadvisor")) return "viator";
  if (lower.includes("getyourguide") || lower === "gyg") return "getyourguide";
  if (lower.includes("fareharbor") || lower === "fh") return "fareharbor";
  if (lower.includes("rezdy")) return "rezdy";
  if (lower.includes("square")) return "square";
  if (lower.includes("rezgo") || lower.includes("direct")) return "direct";
  if (ALLOWED_PROVIDERS.has(lower as SupportedImportProvider)) {
    return lower as SupportedImportProvider;
  }
  return fallback;
}

function mapStatusToEventType(
  rawStatus: string,
  paidCommissionAmount: number | null,
  provider?: CommercialProvider,
): string {
  if (provider === "direct") {
    return classifyOperatorMorStatus(rawStatus).mappedCommerceEventType;
  }
  const s = rawStatus.trim().toLowerCase();
  if (
    s.includes("cancel") ||
    s.includes("weather") ||
    s.includes("ground") ||
    s.includes("missed_port")
  ) {
    return "BOOKING_CANCELLED";
  }
  if (
    s.includes("refund") ||
    s.includes("chargeback") ||
    s.includes("disput")
  ) {
    return "BOOKING_REFUNDED";
  }
  if (s.includes("amend")) return "BOOKING_AMENDED";
  if (s.includes("pend")) return "BOOKING_PENDING";
  if (
    s.includes("settl") ||
    s.includes("reconcil") ||
    s.includes("paid") ||
    (paidCommissionAmount !== null && paidCommissionAmount > 0)
  ) {
    return "COMMISSION_RECONCILED";
  }
  if (s.includes("fulfill") || s.includes("complet") || s.includes("flown") || s.includes("sailed")) {
    return "BOOKING_FULFILLED";
  }
  return "BOOKING_CONFIRMED";
}

function sanitizeOpaqueTokenNoPii(raw: string): string | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  if (trimmed.includes("@") || /\s/.test(trimmed)) return null;
  if (/^\+?\d[\d\s().-]{6,}$/.test(trimmed)) return null;
  if (!/^[A-Za-z0-9_:-]{2,128}$/.test(trimmed)) return null;
  return trimmed;
}

function sanitizeCampaignOrHandoffHintNoPii(raw: string): string | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  if (trimmed.includes("@") || /\s/.test(trimmed)) return null;
  if (/^\+?\d[\d\s().-]{6,}$/.test(trimmed)) return null;
  // Allow dots and slashes in domain-prefixed campaign tags (e.g. `cruisepromenade.com__hndf_...`)
  if (!/^[A-Za-z0-9_.:/-]{2,160}$/.test(trimmed)) return null;
  return trimmed;
}

function parseOptionalIsoTimestamp(raw: string): string | null {
  if (!raw) return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  const ms = Date.parse(trimmed);
  if (!Number.isFinite(ms)) return null;
  return new Date(ms).toISOString();
}

function buildOperatorMorLedgerFromDirectOutcomes(
  outcomes: readonly CommercialOutcomeRecord[],
) {
  return evaluateOperatorMorSettlementLedger({
    operatorId: "operator:juneau-tours-and-whale-watch",
    operatorName: "Juneau Tours & Whale Watch",
    events: outcomes
      .filter((o) => o.provider === "direct")
      .map((o) => {
        const rawPayload = (o.rawPayload ?? {}) as Record<string, unknown>;
        const rawStatus =
          typeof rawPayload.rawStatus === "string" && rawPayload.rawStatus.trim()
            ? rawPayload.rawStatus
            : o.eventType;
        const importFormat =
          typeof rawPayload.importFormat === "string"
            ? rawPayload.importFormat
            : null;
        const refundedUsd =
          typeof rawPayload.refundedUsd === "number"
            ? rawPayload.refundedUsd
            : null;
        const shareCode =
          typeof rawPayload.shareCode === "string" ? rawPayload.shareCode.trim() : "";
        return {
          outcomeId: o.outcomeId,
          sourceProvenance: o.reporterProvenance,
          reporterClientId: o.reporterClientId,
          importFormat,
          providerEventTime: o.providerEventTime,
          providerBookingRef: o.providerBookingRef,
          operatorId: "operator:juneau-tours-and-whale-watch",
          operatorName: "Juneau Tours & Whale Watch",
          providerAccountOrRefId: o.providerAccount,
          handoffId: o.handoffId,
          productCode: o.bookedProductCode,
          serviceDate: o.bookedDate,
          rawStatusOrEventType: rawStatus,
          grossAmountUsd: o.bookingValue.amount,
          refundedAmountUsd: refundedUsd,
          paidCommissionAmountUsd: o.paidCommission.amount,
          distributionRoute: shareCode
            ? ("machine_or_planner_5pct" as const)
            : ("dcc_direct_10pct" as const),
          recordedAt: o.dccRecordedAt,
        };
      }),
  });
}

function buildWebhookReadinessSummary() {
  const queryTokenConfigured = Boolean(
    (process.env.FAREHARBOR_WEBHOOK_TOKEN || "").trim().length >= 16 ||
      (process.env.DCC_WTA_WEBHOOK_HMAC_SECRET || "").trim().length >= 16 ||
      (process.env.FAREHARBOR_USER_KEY || "").trim().length >= 16,
  );
  const apiHeadersConfigured = Boolean(
    (process.env.FAREHARBOR_APP_KEY || "").trim() &&
      (process.env.FAREHARBOR_USER_KEY || "").trim(),
  );
  const cpSyncSecretConfigured = Boolean(
    (process.env.DCC_CP_SERVICE_SECRET || "").trim(),
  );

  return {
    fareharborWebhookEndpointUrl: FAREHARBOR_WEBHOOK_ENDPOINT_URL,
    fareharborAuthReady: queryTokenConfigured || apiHeadersConfigured,
    fareharborQueryTokenConfigured: queryTokenConfigured,
    fareharborApiCredentialsConfigured: apiHeadersConfigured,
    cruisePromenadeSyncReady: cpSyncSecretConfigured,
  };
}

export async function GET(request: Request) {
  const callerAuth = await authorizeControlCenterCaller(request);
  if (!callerAuth.authorized) {
    return NextResponse.json(
      { ok: false, error: "Unauthorized" },
      { status: 401, headers: NO_STORE_HEADERS },
    );
  }

  await syncDurableLedgerWithPostgres();
  const directOutcomes = await listCommercialOutcomes({
    provider: "direct",
    limit: 100,
    excludeQa: true,
  });

  return NextResponse.json(
    {
      ok: true,
      reconciliationGovernance: OPERATOR_MOR_RECONCILIATION_GOVERNANCE,
      readiness: buildWebhookReadinessSummary(),
      sampleCsv: SAMPLE_RECONCILE_CSV,
      operatorMorSettlementSummary:
        buildOperatorMorLedgerFromDirectOutcomes(directOutcomes),
    },
    { status: 200, headers: NO_STORE_HEADERS },
  );
}

export async function POST(request: Request) {
  const callerAuth = await authorizeControlCenterCaller(request);
  if (!callerAuth.authorized) {
    return NextResponse.json(
      { ok: false, error: "Unauthorized" },
      { status: 401, headers: NO_STORE_HEADERS },
    );
  }

  let body: {
    format?: string;
    defaultProvider?: string;
    payload?: unknown;
  };
  try {
    body = (await request.json()) as {
      format?: string;
      defaultProvider?: string;
      payload?: unknown;
    };
  } catch {
    return NextResponse.json(
      { ok: false, error: "Invalid JSON request body." },
      { status: 400, headers: NO_STORE_HEADERS },
    );
  }

  const format = (body.format || "").trim().toLowerCase();
  if (format !== "csv" && format !== "json") {
    return NextResponse.json(
      { ok: false, error: 'format must be "csv" or "json".' },
      { status: 400, headers: NO_STORE_HEADERS },
    );
  }

  const rawDefaultProvider = (body.defaultProvider || "viator")
    .trim()
    .toLowerCase();
  const defaultProvider: SupportedImportProvider = ALLOWED_PROVIDERS.has(
    rawDefaultProvider as SupportedImportProvider,
  )
    ? (rawDefaultProvider as SupportedImportProvider)
    : "viator";

  let rawRows: Array<Record<string, unknown>> = [];
  if (format === "csv") {
    if (typeof body.payload !== "string" || !body.payload.trim()) {
      return NextResponse.json(
        { ok: false, error: "CSV payload must be a non-empty string." },
        { status: 400, headers: NO_STORE_HEADERS },
      );
    }
    rawRows = parseRfc4180Csv(body.payload);
  } else {
    if (typeof body.payload === "string") {
      try {
        const parsed = JSON.parse(body.payload);
        if (!Array.isArray(parsed)) {
          return NextResponse.json(
            { ok: false, error: "JSON string payload must parse to an array of rows." },
            { status: 400, headers: NO_STORE_HEADERS },
          );
        }
        rawRows = parsed as Array<Record<string, unknown>>;
      } catch {
        return NextResponse.json(
          { ok: false, error: "Invalid JSON string in payload." },
          { status: 400, headers: NO_STORE_HEADERS },
        );
      }
    } else if (Array.isArray(body.payload)) {
      rawRows = body.payload as Array<Record<string, unknown>>;
    } else {
      return NextResponse.json(
        { ok: false, error: "JSON payload must be an array of row objects." },
        { status: 400, headers: NO_STORE_HEADERS },
      );
    }
  }

  if (rawRows.length === 0) {
    return NextResponse.json(
      { ok: false, error: "No importable rows found in payload." },
      { status: 400, headers: NO_STORE_HEADERS },
    );
  }

  if (rawRows.length > 500) {
    return NextResponse.json(
      { ok: false, error: "Maximum 500 rows per reconcile import batch." },
      { status: 400, headers: NO_STORE_HEADERS },
    );
  }

  await syncDurableLedgerWithPostgres();

  const existingOutcomes = await listCommercialOutcomes({
    limit: 500,
    excludeQa: false,
  });
  const seenIdempotencyKeys = new Set<string>();
  for (const existing of existingOutcomes) {
    const key = `reconcile:${existing.provider}:${existing.providerBookingRef.trim().toLowerCase()}`;
    seenIdempotencyKeys.add(`${key}::${existing.eventType.toUpperCase()}`);
    if (
      existing.eventType === "COMMISSION_RECONCILED" ||
      (existing.paidCommission.amount ?? 0) > 0
    ) {
      seenIdempotencyKeys.add(key);
    }
  }

  let importedCount = 0;
  let duplicateCount = 0;
  let matchedHandoffCount = 0;
  let unmatchedCount = 0;
  let rejectedCount = 0;
  let importedGrossUsd = 0;
  let importedCommissionUsd = 0;
  const importedOutcomesForAnalytics: CommercialOutcomeRecord[] = [];
  const cpSyncDispatches: Promise<unknown>[] = [];
  const cpSyncShareCodes: string[] = [];

  const rowResults: Array<{
    rowIndex: number;
    idempotencyKey: string | null;
    provider: string;
    bookingRef: string;
    status: "imported" | "duplicate_skipped" | "rejected";
    outcomeId?: string;
    reconciliationStatus?: "matched" | "unmatched";
    matchedHandoffId?: string | null;
    cpShareCode?: string | null;
    reason?: string;
  }> = [];

  for (let idx = 0; idx < rawRows.length; idx += 1) {
    const rawObj = rawRows[idx];
    if (!rawObj || typeof rawObj !== "object") {
      rejectedCount += 1;
      rowResults.push({
        rowIndex: idx + 1,
        idempotencyKey: null,
        provider: defaultProvider,
        bookingRef: "",
        status: "rejected",
        reason: "Row is not an object.",
      });
      continue;
    }

    const normalizedRow: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(rawObj)) {
      normalizedRow[normalizeHeaderKey(k)] = v;
    }

    const rawBookingRef = pickField(normalizedRow, [
      "booking_ref",
      "booking_reference",
      "order_id",
      "order_number",
      "booking_number",
      "reference",
      "provider_booking_ref",
      "booking_id",
      "uuid",
      "display_id",
      "shopping_cart_hash",
      "confirmation_number",
      "confirmation_code",
      "transaction_ref",
      "external_order_id",
      "trans_num",
      "rezgo_trans_num",
    ]);
    const provider = normalizeProvider(
      pickField(normalizedRow, ["provider", "source", "network", "platform"]),
      defaultProvider,
    );
    // FareHarbor exports display numeric booking IDs with a leading '#'.
    // Strip only that exact numeric form; preserve all other provider IDs.
    const bookingRef =
      provider === "fareharbor" && /^#\d+$/.test(rawBookingRef)
        ? rawBookingRef.slice(1)
        : rawBookingRef;

    if (!bookingRef) {
      rejectedCount += 1;
      rowResults.push({
        rowIndex: idx + 1,
        idempotencyKey: null,
        provider,
        bookingRef: "",
        status: "rejected",
        reason: "Missing booking_ref / order_id / reference.",
      });
      continue;
    }

    if (isDccInternalArtifactNotProviderConfirmation(bookingRef)) {
      rejectedCount += 1;
      rowResults.push({
        rowIndex: idx + 1,
        idempotencyKey: null,
        provider,
        bookingRef,
        status: "rejected",
        reason:
          "DCC internal receipt or handoff ID cannot be used as provider booking_ref.",
      });
      continue;
    }

    const handoffHint =
      sanitizeCampaignOrHandoffHintNoPii(
        pickField(normalizedRow, [
          "handoff_id",
          "sub_id",
          "utm_content",
          "dcc_handoff_id",
          "click_id",
          "partner_booking_ref",
          "campaign",
          "campaign_value",
          "utm_campaign",
          "cmp",
          "partner_reference",
          "external_reference_id",
          "voucher",
          "voucher_number",
          "asn_ref",
          "asn",
          "note",
        ]),
      ) || "";
    const extractedHandoffIdMatch = /(?:__|-|^|\b)((?:hndf|hof)_[A-Za-z0-9_-]{4,96})/i.exec(
      handoffHint,
    );
    const extractedHandoffId = extractedHandoffIdMatch?.[1] || handoffHint || null;

    const rawGrossField = pickField(normalizedRow, [
      "gross_usd",
      "amount",
      "total",
      "booking_value",
      "gross",
      "gross_value",
      "retail_price",
      "cart_total",
      "subtotal",
      "receipt_total",
      "amount_paid",
      "total_price",
      "sale_amount",
    ]);
    const grossUsd = parseMoneyAmount(rawGrossField);

    const rawCommissionField = pickField(normalizedRow, [
      "actual_income",
      "actual_commission",
      "partner_commission",
      "affiliate_commission",
      "commission_usd",
      "payout",
      "earnings",
      "commission",
      "paid_commission",
      "net_commission",
      "affiliate_payout",
    ]);
    const commissionUsd = parseMoneyAmount(rawCommissionField);

    const rawEstimatedField = pickField(normalizedRow, [
      "potential_income",
      "potential_commission",
      "estimated_commission",
      "commission_estimate",
    ]);
    const estimatedCommissionUsd = parseMoneyAmount(rawEstimatedField);

    const explicitCurrencyField = pickField(normalizedRow, [
      "currency",
      "currency_code",
      "payout_currency",
      "commission_currency",
    ]);
    const rowCurrency = explicitCurrencyField
      ? normalizeCurrencyCode(explicitCurrencyField)
      : detectCurrencyFromRawMoney(rawCommissionField) ||
        detectCurrencyFromRawMoney(rawEstimatedField) ||
        detectCurrencyFromRawMoney(rawGrossField) ||
        "USD";

    const productCode =
      pickField(normalizedRow, [
        "product_code",
        "product",
        "sku",
        "tour_code",
        "tour_id",
        "item_id",
        "product_id",
        "activity_id",
        "option_id",
        "tour_option_id",
      ]) || null;
    const rawStatus = pickField(normalizedRow, [
      "status",
      "booking_status",
      "state",
      "event_type",
    ]);
    const rowShareCode =
      sanitizeOpaqueTokenNoPii(
        pickField(normalizedRow, [
          "share_code",
          "cp_share_code",
          "planner_code",
          "plan_code",
        ]),
      ) || null;
    const travelerId = sanitizeOpaqueTokenNoPii(
      pickField(normalizedRow, ["traveler_id", "context_id", "ctx"]),
    );
    const bookedDate =
      pickField(normalizedRow, [
        "booked_date",
        "travel_date",
        "date_of_travel",
        "conduction_date",
        "tour_date",
        "availability_date",
        "start_date",
        "start",
        "date",
      ]) || null;
    const providerEventTime = parseOptionalIsoTimestamp(
      pickField(normalizedRow, [
        "provider_event_time",
        "booking_date",
        "created_at",
        "booked_at",
        "order_date",
      ]),
    );
    const rawPartySize = pickField(normalizedRow, [
      "party_size",
      "guests",
      "pax",
      "travelers",
      "number_of_participants",
      "participants",
    ]);
    const parsedPartySize = rawPartySize ? Number(rawPartySize) : NaN;
    const bookedPartySize =
      Number.isInteger(parsedPartySize) && parsedPartySize > 0
        ? parsedPartySize
        : null;

    const refundUsd = parseMoneyAmount(
      pickField(normalizedRow, [
        "refunded_usd",
        "refund_usd",
        "refund_amount",
        "refund",
      ]),
    );
    const providerAccountHint =
      pickField(normalizedRow, [
        "refid",
        "ref_id",
        "referral_id",
        "provider_account",
        "partner_id",
        "affiliate",
        "affiliate_company",
        "shortname",
      ]) || null;

    const eventType = mapStatusToEventType(rawStatus, commissionUsd, provider);
    const idempotencyKey = `reconcile:${provider}:${bookingRef.trim().toLowerCase()}`;
    const scopedEventKey = `${idempotencyKey}::${eventType}::${refundUsd ?? 0}`;

    if (
      seenIdempotencyKeys.has(scopedEventKey) ||
      (eventType === "COMMISSION_RECONCILED" &&
        seenIdempotencyKeys.has(idempotencyKey))
    ) {
      duplicateCount += 1;
      rowResults.push({
        rowIndex: idx + 1,
        idempotencyKey,
        provider,
        bookingRef,
        status: "duplicate_skipped",
      });
      continue;
    }

    const isCancelledOrRefunded =
      eventType === "BOOKING_CANCELLED" || eventType === "BOOKING_REFUNDED";
    const netRetainedGrossUsd =
      grossUsd !== null
        ? isCancelledOrRefunded
          ? 0
          : Number(Math.max(0, grossUsd - (refundUsd ?? 0)).toFixed(2))
        : null;
    const directRate = rowShareCode ? 0.05 : 0.1;
    const computedDirectCommission =
      netRetainedGrossUsd !== null
        ? Number((netRetainedGrossUsd * directRate).toFixed(2))
        : null;

    // Operator-MoR Direct rule:
    // - BOOKING_CONFIRMED / BOOKING_PENDING (pre-completion): estimated only, $0 invoiceable/paid.
    // - BOOKING_FULFILLED / BOOKING_AMENDED (partial refund on completed): invoiceable, $0 paid until settled.
    // - COMMISSION_RECONCILED: paid/settled.
    // - BOOKING_CANCELLED / BOOKING_REFUNDED: $0 estimated & $0 paid.
    const effectiveEstimatedCommission = isCancelledOrRefunded
      ? 0
      : provider === "direct"
        ? commissionUsd ?? estimatedCommissionUsd ?? computedDirectCommission
        : estimatedCommissionUsd ?? commissionUsd;
    const effectivePaidCommission = isCancelledOrRefunded
      ? 0
      : provider === "direct"
        ? eventType === "COMMISSION_RECONCILED"
          ? commissionUsd ?? computedDirectCommission ?? 0
          : 0
        : eventType === "COMMISSION_RECONCILED"
          ? commissionUsd ?? 0
          : 0;

    const outcome = await recordCommercialOutcome({
      reporterClientId: "admin:owner-control-center-reconcile-importer",
      reporterProvenance: "authorized_operational_evidence",
      provider,
      providerAccount:
        providerAccountHint ||
        (provider === "direct" ? "dccjuneau10" : undefined),
      providerBookingRef: bookingRef.trim(),
      eventType,
      providerEventTime,
      handoffId: extractedHandoffId,
      clickId: handoffHint || null,
      campaignOrRefValue: handoffHint || null,
      contextId: travelerId,
      bookedProductCode: productCode,
      bookedDate,
      bookedPartySize,
      bookingValueAmount: grossUsd,
      bookingValueCurrency: grossUsd !== null ? rowCurrency : null,
      estimatedCommissionAmount: effectiveEstimatedCommission,
      estimatedCommissionCurrency:
        effectiveEstimatedCommission !== null ? rowCurrency : null,
      paidCommissionAmount: effectivePaidCommission,
      paidCommissionCurrency: effectivePaidCommission !== null ? rowCurrency : null,
      rawPayload: {
        idempotencyKey,
        importFormat: format,
        rawStatus: rawStatus || "confirmed",
        refundedUsd: refundUsd,
        shareCode: rowShareCode,
        campaign: handoffHint || null,
        handoffId: extractedHandoffId,
        currency: rowCurrency,
      },
    });

    seenIdempotencyKeys.add(scopedEventKey);
    if (eventType === "COMMISSION_RECONCILED") {
      seenIdempotencyKeys.add(idempotencyKey);
    }

    if (outcome.duplicateDelivery) {
      duplicateCount += 1;
      rowResults.push({
        rowIndex: idx + 1,
        idempotencyKey,
        provider,
        bookingRef,
        status: "duplicate_skipped",
        outcomeId: outcome.outcomeId,
        reconciliationStatus: outcome.reconciliationStatus,
        matchedHandoffId: outcome.handoffId,
      });
      continue;
    }

    importedCount += 1;
    importedOutcomesForAnalytics.push(outcome);
    if (outcome.reconciliationStatus === "matched") {
      matchedHandoffCount += 1;
    } else {
      unmatchedCount += 1;
    }
    if (grossUsd !== null && !isCancelledOrRefunded) {
      importedGrossUsd = Number((importedGrossUsd + grossUsd).toFixed(2));
    }
    if (effectivePaidCommission !== null && effectivePaidCommission > 0) {
      importedCommissionUsd = Number(
        (importedCommissionUsd + effectivePaidCommission).toFixed(2),
      );
    }

    let resolvedShareCode = rowShareCode;
    if (!resolvedShareCode && outcome.handoffId) {
      const linkedHandoff = await getCommercialHandoffById(outcome.handoffId);
      const metaShare =
        (typeof linkedHandoff?.metadata?.shareCode === "string" &&
          linkedHandoff.metadata.shareCode.trim()) ||
        (typeof linkedHandoff?.metadata?.cpShareCode === "string" &&
          linkedHandoff.metadata.cpShareCode.trim()) ||
        null;
      if (metaShare) {
        resolvedShareCode = metaShare;
      }
    }

    if (resolvedShareCode) {
      cpSyncShareCodes.push(resolvedShareCode);
      cpSyncDispatches.push(
        syncAuthorizedBookingToCruisePromenade({
          shareCode: resolvedShareCode,
          bookingRef: bookingRef.trim(),
          provider,
          productCode,
          status: rawStatus || "confirmed",
          bookedDate,
          partySize: bookedPartySize,
        }),
      );
    }

    rowResults.push({
      rowIndex: idx + 1,
      idempotencyKey,
      provider,
      bookingRef,
      status: "imported",
      outcomeId: outcome.outcomeId,
      reconciliationStatus: outcome.reconciliationStatus,
      matchedHandoffId: outcome.handoffId,
      cpShareCode: resolvedShareCode,
    });
  }

  // Persist durable ledger state after batch reconciliation
  await syncDurableLedgerWithPostgres({ forcePushLocal: true });

  // Bridge imported outcomes (Viator, GetYourGuide, FareHarbor, Direct/Rezgo) into Analytics v2
  const analyticsBridge = await bridgeAndMaterializeCommercialOutcomes(
    importedOutcomesForAnalytics,
    {
      mode: "reconcile_import",
      actor: "admin:reconcile_import",
    },
  );

  // Non-blocking Cruise Promenade booking sync (bounded to 1.8s timeout inside helper; fire-and-forget)
  if (cpSyncDispatches.length > 0) {
    void Promise.allSettled(cpSyncDispatches);
  }

  const updatedDirectOutcomes = await listCommercialOutcomes({
    provider: "direct",
    limit: 100,
    excludeQa: false,
  });

  return NextResponse.json(
    {
      ok: true,
      reconciliationGovernance: OPERATOR_MOR_RECONCILIATION_GOVERNANCE,
      format,
      totalRows: rawRows.length,
      importedCount,
      duplicateCount,
      matchedHandoffCount,
      unmatchedCount,
      rejectedCount,
      importedGrossUsd,
      importedCommissionUsd,
      cpSyncTriggeredCount: cpSyncShareCodes.length,
      cpSyncShareCodes,
      analyticsBridge,
      readiness: buildWebhookReadinessSummary(),
      operatorMorSettlementSummary:
        buildOperatorMorLedgerFromDirectOutcomes(updatedDirectOutcomes),
      rows: rowResults,
    },
    { status: 200, headers: NO_STORE_HEADERS },
  );
}
