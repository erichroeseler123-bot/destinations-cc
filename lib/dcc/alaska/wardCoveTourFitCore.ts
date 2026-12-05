/**
 * Ward Cove Tour-Fit Calculation Engine (`v1.3` Provenance & Margin Rules)
 *
 * Pure, browser-safe calculation core (zero `node:fs` imports) so both server
 * routes/tests and the interactive Ward Cove drawer on `/ports/ketchikan` share
 * identical deterministic math.
 */

import {
  WARD_COVE_PILOT_OVERRIDE_SCHEMA_VERSION,
  getWardCovePilotOverride,
  type WardCoveEvidenceConfidence,
  type WardCovePickupOrDropoffZone,
  type WardCoveValueSourceKind,
} from "./wardCovePilotOverrides.v1_3";

export const WARD_COVE_TOUR_FIT_ENGINE_VERSION = "dcc.ward-cove.tour-fit.v1.3" as const;

export type WardCoveQueueScenario = "normal" | "peak";

export type WardCoveAllAboardBasis = "SOURCE_PROVIDED" | "DERIVED_ESTIMATE";

export type WardCovePublishedAllAboardSourceKind =
  | "cruise_line_daily_program"
  | "cruise_line_sailing_notice";

export interface WardCoveVerifiedAllAboardSource {
  kind: WardCovePublishedAllAboardSourceKind;
  source_url: string;
  checked_at: string; // YYYY-MM-DD
}

export type WardCoveTourFitStatus =
  | "FIT"
  | "TIGHT"
  | "CONDITIONAL"
  | "INELIGIBLE"
  | "UNSUPPORTED_BY_CURRENT_DATA";

export type WardCoveFailureCode =
  | "MISSES_OUTBOUND_CHECK_IN"
  | "MISSES_ALL_ABOARD_DEADLINE"
  | "BREACHES_SAFETY_BUFFER";

export interface WardCoveInventoryItemSlice {
  inventory_id: string;
  tour_id: string;
  title: string;
  operator_name: string | null;
  duration_minutes: number | null;
  scheduled_start_times: string[];
  check_in_cutoff_minutes: number | null;
  check_in_evidence_source: string | null;
  pickup_type: string | null;
  pickup_fulfillment_type: string | null;
  meeting_point_name: string | null;
  pickup_summary: string | null;
  booking_url: string | null;
  from_price_cents: number | null;
  quarantined?: boolean;
}

export interface WardCoveSailingSlice {
  sailing_id: string;
  ship_name: string;
  ship_slug: string;
  call_date: string;
  berth_zone: "WARD_COVE" | "DOWNTOWN_BERTHS_1_4" | "UNKNOWN";
  berth_source: string;
  arrival_time: string | null;
  departure_time: string | null;
  published_all_aboard_time: string | null;
  published_all_aboard_source: WardCoveVerifiedAllAboardSource | null;
  modeled_all_aboard_time: string | null;
  modeled_rule: string | null;
}

export interface CheckTourFitInput {
  inventory_id: string;
  departure_time?: string | null;
  queue_scenario?: WardCoveQueueScenario;
  safety_buffer_minutes?: number;
  sailing: {
    sailing_id?: string | null;
    ship_name?: string | null;
    call_date?: string | null;
    berth_zone?: "WARD_COVE" | "DOWNTOWN_BERTHS_1_4" | "UNKNOWN" | null;
    berth_source?: string | null;
    arrival_time?: string | null;
    departure_time?: string | null;
    /**
     * Candidate all-aboard time. Classified as `SOURCE_PROVIDED` ONLY when
     * `source_provided_all_aboard_source` supplies a verified line-issued URL +
     * ISO `checked_at` date (`cruise_line_daily_program` | `cruise_line_sailing_notice`).
     * Any unsourced cutoff is automatically reclassified as `DERIVED_ESTIMATE`.
     */
    source_provided_all_aboard_time?: string | null;
    source_provided_all_aboard_source?: WardCoveVerifiedAllAboardSource | null;
    /** Modeled / port-clock derived cutoff (never called official) */
    derived_all_aboard_time?: string | null;
    derived_all_aboard_rule?: string | null;
  };
  /** Optional traveler selection when an operator offers optional downtown vs. direct Ward Cove drop-off */
  selected_dropoff_mode?: "WARD_COVE_WELCOME_CENTER" | "DOWNTOWN_BERTH_2_RAIN_GAUGE" | null;
  /** Pre-loaded catalog slice (server passes snapshot slice; tests may inject or resolve from catalog) */
  inventory_record?: WardCoveInventoryItemSlice | null;
}

export interface WardCoveTimingStepProvenance {
  step_id: string;
  phase: "sailing_window" | "outbound" | "activity" | "inbound" | "margin";
  label: string;
  minutes: number;
  clock_window: string | null;
  source_kind: WardCoveValueSourceKind;
  confidence: WardCoveEvidenceConfidence;
  source_ref: string;
  assumption: string;
}

export interface CheckTourFitResult {
  engine_version: typeof WARD_COVE_TOUR_FIT_ENGINE_VERSION;
  override_schema_version: typeof WARD_COVE_PILOT_OVERRIDE_SCHEMA_VERSION;
  /** v1.3 rule: always labeled "Calculated", never "Live" or "Guaranteed" */
  calculation_label: "Calculated";
  inventory_id: string;
  tour_title: string | null;
  queue_scenario: WardCoveQueueScenario;
  status: WardCoveTourFitStatus;
  failure_codes: WardCoveFailureCode[];
  missing_fields: string[];
  unsupported_reason: string | null;

  // All-aboard provenance (v1.3)
  all_aboard_time: string | null;
  all_aboard_basis: WardCoveAllAboardBasis | null;
  all_aboard_source_ref: string | null;
  all_aboard_display_note: string | null;

  // Key clock milestones
  ship_arrival_time: string | null;
  ship_departure_time: string | null;
  selected_tour_departure_time: string | null;
  required_check_in_deadline_time: string | null;
  earliest_traveler_arrival_at_check_in_time: string | null;
  outbound_slack_minutes: number | null;
  tour_end_time: string | null;
  estimated_ward_cove_gangway_return_time: string | null;

  // Dual margin outputs required by v1.3
  safety_buffer_minutes: number;
  minutes_before_all_aboard: number | null;
  minutes_beyond_safety_buffer: number | null;

  // Zones & override metadata
  pickup_zone: WardCovePickupOrDropoffZone | null;
  effective_dropoff_zone: Exclude<
    WardCovePickupOrDropoffZone,
    "OPTIONAL_DOWNTOWN_OR_WARD_COVE"
  > | null;
  used_pilot_override: boolean;
  conditions_required: string[];
  assumptions: string[];
  timing_ledger: WardCoveTimingStepProvenance[];
  summary: string;
}

export interface WardCoveDualScenarioEvaluation {
  calculation_label: "Calculated";
  inventory_id: string;
  tour_title: string | null;
  selected_tour_departure_time: string | null;
  /** v1.3 rule: never mark universally INELIGIBLE when only peak scenario fails */
  overall_status: WardCoveTourFitStatus;
  universally_ineligible: boolean;
  peak_only_failure: boolean;
  overall_summary: string;
  normal: CheckTourFitResult;
  peak: CheckTourFitResult;
}

/**
 * Configured v1.3 post-return gangway safety buffer (30 minutes).
 * Unlike coarse port-level buffers (60–120m in `cruisePortExcursionCatalogEngine.ts`
 * that bundle unmodeled shuttle transit into one lump sum), v1.3 itemizes every
 * Ward Cove shuttle drive, queue, and downtown walk step explicitly in `timing_ledger`,
 * leaving this 30-minute margin strictly for post-return gangway contingency before all-aboard.
 */
export const DEFAULT_WARD_COVE_SAFETY_BUFFER_MINUTES = 30;
export const WARD_COVE_SAFETY_BUFFER_CONFIG_SOURCE =
  "lib/dcc/alaska/wardCoveTourFitCore.ts:DEFAULT_WARD_COVE_SAFETY_BUFFER_MINUTES (v1.3 post-transit gangway contingency)" as const;

const COMFORTABLE_EXTRA_MARGIN_BEYOND_BUFFER_MINUTES = 20;
const MINIMUM_COMFORTABLE_OUTBOUND_SLACK_MINUTES = 15;

const WARD_COVE_SHUTTLE_CLAIM_REF =
  "dcc.claim-ledger.v1:ward-cove-2026-downtown-shuttle (https://wardcoveak.com/schedules/, checked 2026-11-22)";
const WARD_COVE_DOWNTOWN_WALK_FACT_REF =
  "approvedFactsFeed:mc-ktn-ward-cove-shuttle-and-2027-preseason-20261106 (https://wardcoveak.com/schedules/, checked 2026-11-06)";

const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

export function hasVerifiedLineAllAboardSource(
  source: WardCoveVerifiedAllAboardSource | null | undefined,
): source is WardCoveVerifiedAllAboardSource {
  if (!source) return false;
  if (
    source.kind !== "cruise_line_daily_program" &&
    source.kind !== "cruise_line_sailing_notice"
  ) {
    return false;
  }
  if (!ISO_DATE_RE.test(source.checked_at)) return false;
  const parsedDate = new Date(`${source.checked_at}T00:00:00Z`);
  if (
    !Number.isFinite(parsedDate.getTime()) ||
    parsedDate.toISOString().slice(0, 10) !== source.checked_at
  ) {
    return false;
  }
  try {
    const u = new URL(source.source_url);
    return u.protocol === "https:" || u.protocol === "http:";
  } catch {
    return false;
  }
}

export function parseHhMmToMinutes(raw: string | null | undefined): number | null {
  if (!raw || typeof raw !== "string") return null;
  const trimmed = raw.trim();
  const match12 = /^(\d{1,2}):(\d{2})\s*([ap])\.?m\.?$/i.exec(trimmed);
  if (match12) {
    let h = Number(match12[1]);
    const m = Number(match12[2]);
    const mer = match12[3].toUpperCase();
    if (h < 1 || h > 12 || m < 0 || m > 59) return null;
    if (mer === "A" && h === 12) h = 0;
    if (mer === "P" && h < 12) h += 12;
    return h * 60 + m;
  }
  const match24 = /^([01]?\d|2[0-3]):([0-5]\d)$/.exec(trimmed);
  if (!match24) return null;
  return Number(match24[1]) * 60 + Number(match24[2]);
}

export function formatMinutesToHhMm(totalMinutes: number): string {
  const normalized = ((Math.round(totalMinutes) % 1440) + 1440) % 1440;
  const h = Math.floor(normalized / 60);
  const m = normalized % 60;
  return `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}`;
}

function buildUnsupportedResult(params: {
  input: CheckTourFitInput;
  queueScenario: WardCoveQueueScenario;
  safetyBufferMinutes: number;
  missingFields: string[];
  reason: string;
  allAboardTime?: string | null;
  allAboardBasis?: WardCoveAllAboardBasis | null;
  allAboardSourceRef?: string | null;
  allAboardNote?: string | null;
}): CheckTourFitResult {
  return {
    engine_version: WARD_COVE_TOUR_FIT_ENGINE_VERSION,
    override_schema_version: WARD_COVE_PILOT_OVERRIDE_SCHEMA_VERSION,
    calculation_label: "Calculated",
    inventory_id: params.input.inventory_id,
    tour_title: params.input.inventory_record?.title ?? null,
    queue_scenario: params.queueScenario,
    status: "UNSUPPORTED_BY_CURRENT_DATA",
    failure_codes: [],
    missing_fields: params.missingFields,
    unsupported_reason: params.reason,
    all_aboard_time: params.allAboardTime ?? null,
    all_aboard_basis: params.allAboardBasis ?? null,
    all_aboard_source_ref: params.allAboardSourceRef ?? null,
    all_aboard_display_note: params.allAboardNote ?? null,
    ship_arrival_time: params.input.sailing.arrival_time ?? null,
    ship_departure_time: params.input.sailing.departure_time ?? null,
    selected_tour_departure_time: params.input.departure_time ?? null,
    required_check_in_deadline_time: null,
    earliest_traveler_arrival_at_check_in_time: null,
    outbound_slack_minutes: null,
    tour_end_time: null,
    estimated_ward_cove_gangway_return_time: null,
    safety_buffer_minutes: params.safetyBufferMinutes,
    minutes_before_all_aboard: null,
    minutes_beyond_safety_buffer: null,
    pickup_zone: null,
    effective_dropoff_zone: null,
    used_pilot_override: false,
    conditions_required: [],
    assumptions: [
      "DCC refuses to fabricate missing start times, pickup/drop-off zones, durations, or berth assignments.",
    ],
    timing_ledger: [],
    summary: `Calculated: Unsupported by current data (${params.reason})`,
  };
}

/**
 * Deterministic Ward Cove `check_tour_fit` implementation enforcing v1.3 provenance & margin rules.
 */
export function check_tour_fit(input: CheckTourFitInput): CheckTourFitResult {
  const queueScenario: WardCoveQueueScenario =
    input.queue_scenario === "peak" ? "peak" : "normal";
  const safetyBufferMinutes =
    typeof input.safety_buffer_minutes === "number" &&
    Number.isFinite(input.safety_buffer_minutes) &&
    input.safety_buffer_minutes >= 0
      ? Math.round(input.safety_buffer_minutes)
      : DEFAULT_WARD_COVE_SAFETY_BUFFER_MINUTES;

  const missingFields: string[] = [];

  // 1. Validate Ward Cove berth context (never silently assume Ward Cove vs. Downtown)
  if (input.sailing.berth_zone !== "WARD_COVE") {
    missingFields.push(
      input.sailing.berth_zone === "DOWNTOWN_BERTHS_1_4"
        ? "ward_cove_berth_scope_mismatch"
        : "berth_assignment",
    );
    return buildUnsupportedResult({
      input,
      queueScenario,
      safetyBufferMinutes,
      missingFields,
      reason:
        input.sailing.berth_zone === "DOWNTOWN_BERTHS_1_4"
          ? "Sailing is assigned to Downtown Berths 1–4; Ward Cove shuttle slice applies strictly to The Mill at Ward Cove calls."
          : "Ship berth assignment (Ward Cove vs. Downtown Berths 1–4) is unconfirmed in current sailing data.",
    });
  }

  // 2. Resolve ship arrival & all-aboard provenance (strict SOURCE_PROVIDED vs DERIVED_ESTIMATE)
  const arrivalMin = parseHhMmToMinutes(input.sailing.arrival_time);
  if (arrivalMin === null) {
    missingFields.push("ship_arrival_time");
  }

  const departureMin = parseHhMmToMinutes(input.sailing.departure_time);
  const candidateSourceProvidedMin = parseHhMmToMinutes(
    input.sailing.source_provided_all_aboard_time,
  );
  const verifiedLineSource = hasVerifiedLineAllAboardSource(
    input.sailing.source_provided_all_aboard_source,
  )
    ? input.sailing.source_provided_all_aboard_source
    : null;
  const explicitDerivedMin = parseHhMmToMinutes(input.sailing.derived_all_aboard_time);

  let allAboardMin: number | null = null;
  let allAboardBasis: WardCoveAllAboardBasis | null = null;
  let allAboardDisplayNote: string | null = null;
  let allAboardSourceRef: string | null = null;

  if (candidateSourceProvidedMin !== null && verifiedLineSource) {
    allAboardMin = candidateSourceProvidedMin;
    allAboardBasis = "SOURCE_PROVIDED";
    allAboardSourceRef = `${verifiedLineSource.kind} (${verifiedLineSource.source_url}, checked ${verifiedLineSource.checked_at})`;
    allAboardDisplayNote = `Source-provided all-aboard cutoff (${formatMinutesToHhMm(candidateSourceProvidedMin)} from ${verifiedLineSource.kind}, checked ${verifiedLineSource.checked_at}).`;
  } else if (candidateSourceProvidedMin !== null && !verifiedLineSource) {
    // Reclassify any unsourced candidate cutoff strictly as DERIVED_ESTIMATE
    allAboardMin = candidateSourceProvidedMin;
    allAboardBasis = "DERIVED_ESTIMATE";
    allAboardSourceRef =
      "Reclassified to DERIVED_ESTIMATE (no verified cruise-line daily program or sailing notice URL/check-date on file)";
    allAboardDisplayNote = `Derived estimate (${formatMinutesToHhMm(candidateSourceProvidedMin)}; unsourced cutoff reclassified to DERIVED_ESTIMATE) — NOT an official cruise-line deadline; verify in your ship's daily program.`;
  } else if (explicitDerivedMin !== null) {
    allAboardMin = explicitDerivedMin;
    allAboardBasis = "DERIVED_ESTIMATE";
    const ruleLabel =
      input.sailing.derived_all_aboard_rule || "port-clock modeled estimate";
    allAboardSourceRef = `Port-clock derived estimate (${ruleLabel})`;
    allAboardDisplayNote = `Derived estimate (${formatMinutesToHhMm(explicitDerivedMin)} via ${ruleLabel}) — NOT an official cruise-line deadline; verify in your ship's daily program.`;
  } else if (departureMin !== null) {
    allAboardMin = departureMin - 30;
    allAboardBasis = "DERIVED_ESTIMATE";
    allAboardSourceRef = "Derived rule: scheduled departure minus 30 minutes";
    allAboardDisplayNote = `Derived estimate (${formatMinutesToHhMm(allAboardMin)} = scheduled ${formatMinutesToHhMm(departureMin)} departure minus 30m) — NOT an official cruise-line deadline; verify onboard.`;
  } else {
    missingFields.push("all_aboard_or_departure_time");
  }

  if (
    arrivalMin !== null &&
    allAboardMin !== null &&
    allAboardMin <= arrivalMin
  ) {
    missingFields.push("valid_same_day_port_window");
  }

  // 3. Validate inventory record & pilot override
  const rec = input.inventory_record;
  if (!rec) {
    missingFields.push("inventory_record");
    return buildUnsupportedResult({
      input,
      queueScenario,
      safetyBufferMinutes,
      missingFields,
      reason: `Inventory ID "${input.inventory_id}" is not present in the Ketchikan durable catalog snapshot.`,
      allAboardTime: allAboardMin !== null ? formatMinutesToHhMm(allAboardMin) : null,
      allAboardBasis,
      allAboardSourceRef,
      allAboardNote: allAboardDisplayNote,
    });
  }

  if (rec.quarantined) {
    missingFields.push("quarantined_inventory");
    return buildUnsupportedResult({
      input,
      queueScenario,
      safetyBufferMinutes,
      missingFields,
      reason: `Inventory ID "${rec.inventory_id}" is quarantined in DCC's catalog.`,
      allAboardTime: allAboardMin !== null ? formatMinutesToHhMm(allAboardMin) : null,
      allAboardBasis,
      allAboardSourceRef,
      allAboardNote: allAboardDisplayNote,
    });
  }

  const pilotOverride = getWardCovePilotOverride(rec.inventory_id);

  // Duration
  const durationMinutes =
    typeof rec.duration_minutes === "number" && rec.duration_minutes > 0
      ? Math.round(rec.duration_minutes)
      : null;
  if (durationMinutes === null) {
    missingFields.push("duration_minutes");
  }

  // Start times
  const validCatalogStartTimes = (rec.scheduled_start_times || []).filter(
    (t) => t !== "00:00" && parseHhMmToMinutes(t) !== null,
  );
  let selectedStartMin: number | null = null;
  if (input.departure_time) {
    const reqMin = parseHhMmToMinutes(input.departure_time);
    if (reqMin === null) {
      missingFields.push("valid_departure_time");
    } else if (
      validCatalogStartTimes.length > 0 &&
      !validCatalogStartTimes.some((t) => parseHhMmToMinutes(t) === reqMin)
    ) {
      missingFields.push("catalog_supported_departure_time");
    } else if (validCatalogStartTimes.length === 0) {
      missingFields.push("scheduled_start_time");
    } else {
      selectedStartMin = reqMin;
    }
  } else if (validCatalogStartTimes.length > 0) {
    selectedStartMin = parseHhMmToMinutes(validCatalogStartTimes[0]);
  } else {
    missingFields.push("scheduled_start_time");
  }

  // Pickup & drop-off zones
  if (!pilotOverride) {
    missingFields.push("pickup_zone", "dropoff_zone");
  }

  // Check-in cutoff
  const structuredCheckIn =
    typeof rec.check_in_cutoff_minutes === "number" &&
    rec.check_in_cutoff_minutes >= 0
      ? Math.round(rec.check_in_cutoff_minutes)
      : null;
  const checkInCutoffMinutes =
    structuredCheckIn ?? pilotOverride?.check_in_cutoff_minutes_override ?? null;
  if (checkInCutoffMinutes === null) {
    missingFields.push("check_in_cutoff_minutes");
  }

  if (
    missingFields.length > 0 ||
    arrivalMin === null ||
    allAboardMin === null ||
    allAboardBasis === null ||
    !allAboardSourceRef ||
    durationMinutes === null ||
    selectedStartMin === null ||
    !pilotOverride ||
    checkInCutoffMinutes === null
  ) {
    return buildUnsupportedResult({
      input,
      queueScenario,
      safetyBufferMinutes,
      missingFields,
      reason: `Missing or unverified fields required for honest Ward Cove calculation: ${missingFields.join(", ")}.`,
      allAboardTime: allAboardMin !== null ? formatMinutesToHhMm(allAboardMin) : null,
      allAboardBasis,
      allAboardSourceRef,
      allAboardNote: allAboardDisplayNote,
    });
  }

  // 4. Assemble provenance-tagged timing steps
  const ledger: WardCoveTimingStepProvenance[] = [];
  const assumptions: string[] = [];
  const conditionsRequired: string[] = [];

  if (allAboardBasis === "DERIVED_ESTIMATE") {
    assumptions.push(allAboardDisplayNote!);
  }

  // Outbound Step A: Gangway disembarkation & terminal exit
  const gangwayDisembarkMin = queueScenario === "peak" ? 25 : 15;
  let cursorMin = arrivalMin + gangwayDisembarkMin;
  ledger.push({
    step_id: "outbound_gangway_disembark",
    phase: "outbound",
    label:
      queueScenario === "peak"
        ? "Ship gangway clearance & Ward Cove mill exit (peak multi-ship)"
        : "Ship gangway clearance & Ward Cove mill exit (normal)",
    minutes: gangwayDisembarkMin,
    clock_window: `${formatMinutesToHhMm(arrivalMin)} → ${formatMinutesToHhMm(cursorMin)}`,
    source_kind:
      queueScenario === "peak"
        ? "MODELED_PEAK_SURGE_ASSUMPTION"
        : "MODELED_OPERATIONAL_ASSUMPTION",
    confidence: queueScenario === "peak" ? "LOW" : "MEDIUM",
    source_ref: input.sailing.berth_source || "DCC Ward Cove gangway clearance model v1.3",
    assumption:
      queueScenario === "peak"
        ? "Assumes 25m gangway + security exit queue when two megaships disembark simultaneously at Ward Cove."
        : "Assumes 15m standard walk off gangway into Ward Cove Welcome Center.",
  });
  assumptions.push(ledger[ledger.length - 1].assumption);

  // Outbound Step B & C: Ward Cove shuttle queue + drive + Berth IV walk (depends on pickup_zone)
  const pickupZone = pilotOverride.pickup_zone;
  if (pickupZone === "WARD_COVE_WELCOME_CENTER") {
    const walkMin = 5;
    const prev = cursorMin;
    cursorMin += walkMin;
    ledger.push({
      step_id: "outbound_ward_cove_staging_walk",
      phase: "outbound",
      label: "Walk inside Ward Cove Welcome Center to Tour Departures sign",
      minutes: walkMin,
      clock_window: `${formatMinutesToHhMm(prev)} → ${formatMinutesToHhMm(cursorMin)}`,
      source_kind: pilotOverride.source_kind,
      confidence: pilotOverride.confidence,
      source_ref: pilotOverride.source_citation,
      assumption:
        "Direct Ward Cove pickup confirmed via pilot override; zero downtown shuttle transit required outbound.",
    });
  } else {
    const outboundQueueMin = queueScenario === "peak" ? 25 : 10;
    const prevQueue = cursorMin;
    cursorMin += outboundQueueMin;
    ledger.push({
      step_id: "outbound_ward_cove_shuttle_queue",
      phase: "outbound",
      label:
        queueScenario === "peak"
          ? "Ward Cove complimentary shuttle boarding queue (peak surge)"
          : "Ward Cove complimentary shuttle boarding queue (normal)",
      minutes: outboundQueueMin,
      clock_window: `${formatMinutesToHhMm(prevQueue)} → ${formatMinutesToHhMm(cursorMin)}`,
      source_kind:
        queueScenario === "peak"
          ? "MODELED_PEAK_SURGE_ASSUMPTION"
          : "OFFICIAL_PORT_OR_OPERATOR_CLAIM",
      confidence: queueScenario === "peak" ? "LOW" : "MEDIUM",
      source_ref: WARD_COVE_SHUTTLE_CLAIM_REF,
      assumption:
        queueScenario === "peak"
          ? "Models 25m morning outbound motorcoach line when two large ships unload at Ward Cove."
          : "Models 10m boarding queue (pairing with 20m drive to match Ward Cove's published 30m appointment allowance to Berth IV).",
    });
    assumptions.push(ledger[ledger.length - 1].assumption);

    const shuttleDriveMin = 20;
    const prevDrive = cursorMin;
    cursorMin += shuttleDriveMin;
    ledger.push({
      step_id: "outbound_ward_cove_shuttle_drive",
      phase: "outbound",
      label: "Ward Cove → Downtown Berth IV complimentary motorcoach drive",
      minutes: shuttleDriveMin,
      clock_window: `${formatMinutesToHhMm(prevDrive)} → ${formatMinutesToHhMm(cursorMin)}`,
      source_kind: "OFFICIAL_PORT_OR_OPERATOR_CLAIM",
      confidence: "HIGH",
      source_ref: WARD_COVE_SHUTTLE_CLAIM_REF,
      assumption:
        "Published ~20-minute motorcoach drive along North Tongass Hwy from Ward Cove Welcome Center to Berth IV.",
    });

    const walkFromBerth4Min =
      pickupZone === "DOWNTOWN_BERTH_2_RAIN_GAUGE" ? 15 : 3;
    const prevWalk = cursorMin;
    cursorMin += walkFromBerth4Min;
    ledger.push({
      step_id: "outbound_berth4_to_meeting_walk",
      phase: "outbound",
      label:
        pickupZone === "DOWNTOWN_BERTH_2_RAIN_GAUGE"
          ? "Walk from Berth IV shuttle drop to Berth 2 Visitors Bureau / Rain Gauge"
          : "Step off Berth IV shuttle to Berth 4 guide handoff",
      minutes: walkFromBerth4Min,
      clock_window: `${formatMinutesToHhMm(prevWalk)} → ${formatMinutesToHhMm(cursorMin)}`,
      source_kind:
        pickupZone === "DOWNTOWN_BERTH_2_RAIN_GAUGE"
          ? "OFFICIAL_PORT_OR_OPERATOR_CLAIM"
          : "MODELED_OPERATIONAL_ASSUMPTION",
      confidence: pickupZone === "DOWNTOWN_BERTH_2_RAIN_GAUGE" ? "HIGH" : "MEDIUM",
      source_ref:
        pickupZone === "DOWNTOWN_BERTH_2_RAIN_GAUGE"
          ? `${WARD_COVE_DOWNTOWN_WALK_FACT_REF} · ${pilotOverride.source_citation}`
          : pilotOverride.source_citation,
      assumption:
        pickupZone === "DOWNTOWN_BERTH_2_RAIN_GAUGE"
          ? "Operator does not pick up at Ward Cove; uses Ward Cove's published 15-minute walk from Berth IV to downtown Berth 2."
          : "Operator meets guests directly at the Berth IV shuttle drop zone (3m curb handoff).",
    });
    assumptions.push(ledger[ledger.length - 1].assumption);
  }

  const earliestArrivalAtCheckInMin = cursorMin;
  const requiredCheckInDeadlineMin = selectedStartMin - checkInCutoffMinutes;
  const outboundSlackMinutes =
    requiredCheckInDeadlineMin - earliestArrivalAtCheckInMin;

  ledger.push({
    step_id: "activity_check_in_cutoff",
    phase: "activity",
    label: "Operator check-in cutoff before tour start",
    minutes: checkInCutoffMinutes,
    clock_window: `${formatMinutesToHhMm(requiredCheckInDeadlineMin)} → ${formatMinutesToHhMm(selectedStartMin)}`,
    source_kind:
      structuredCheckIn !== null
        ? "CATALOG_STRUCTURED_FIELD"
        : "PILOT_OVERRIDE_FROM_CATALOG_TEXT",
    confidence: structuredCheckIn !== null ? "HIGH" : pilotOverride.confidence,
    source_ref:
      rec.check_in_evidence_source || pilotOverride.source_citation,
    assumption: `Must arrive at meeting point ${checkInCutoffMinutes} minutes prior to ${formatMinutesToHhMm(selectedStartMin)} departure.`,
  });

  const tourEndMin = selectedStartMin + durationMinutes;
  ledger.push({
    step_id: "activity_duration",
    phase: "activity",
    label: "Scheduled excursion duration",
    minutes: durationMinutes,
    clock_window: `${formatMinutesToHhMm(selectedStartMin)} → ${formatMinutesToHhMm(tourEndMin)}`,
    source_kind: "CATALOG_STRUCTURED_FIELD",
    confidence: "HIGH",
    source_ref: `universal-tour-catalog.snapshot.json (${rec.inventory_id}.durationMinutes)`,
    assumption: `Uses catalog duration of ${durationMinutes} minutes.`,
  });

  // 5. Resolve effective drop-off zone & inbound return transfer
  let effectiveDropoffZone: Exclude<
    WardCovePickupOrDropoffZone,
    "OPTIONAL_DOWNTOWN_OR_WARD_COVE"
  >;
  if (pilotOverride.dropoff_zone === "OPTIONAL_DOWNTOWN_OR_WARD_COVE") {
    if (input.selected_dropoff_mode === "DOWNTOWN_BERTH_2_RAIN_GAUGE") {
      effectiveDropoffZone = "DOWNTOWN_BERTH_2_RAIN_GAUGE";
    } else {
      effectiveDropoffZone = "WARD_COVE_WELCOME_CENTER";
      if (!input.selected_dropoff_mode) {
        conditionsRequired.push(
          pilotOverride.operational_condition_note ||
            "Request direct Ward Cove drop-off from your guide rather than optional downtown drop-off.",
        );
      }
    }
  } else {
    effectiveDropoffZone = pilotOverride.dropoff_zone;
  }

  let returnCursorMin = tourEndMin;
  if (effectiveDropoffZone === "WARD_COVE_WELCOME_CENTER") {
    const regangwayWalkMin = 5;
    const prev = returnCursorMin;
    returnCursorMin += regangwayWalkMin;
    ledger.push({
      step_id: "inbound_ward_cove_regangway_walk",
      phase: "inbound",
      label: "Direct drop-off at Ward Cove Welcome Center → ship gangway walk",
      minutes: regangwayWalkMin,
      clock_window: `${formatMinutesToHhMm(prev)} → ${formatMinutesToHhMm(returnCursorMin)}`,
      source_kind: pilotOverride.source_kind,
      confidence: pilotOverride.confidence,
      source_ref: pilotOverride.source_citation,
      assumption: "Operator drops directly at Ward Cove Welcome Center (~5m walk to security/gangway).",
    });
  } else {
    const walkToBerth4Min =
      effectiveDropoffZone === "DOWNTOWN_BERTH_2_RAIN_GAUGE" ? 15 : 3;
    const prevWalk = returnCursorMin;
    returnCursorMin += walkToBerth4Min;
    ledger.push({
      step_id: "inbound_walk_to_berth4_shuttle",
      phase: "inbound",
      label:
        effectiveDropoffZone === "DOWNTOWN_BERTH_2_RAIN_GAUGE"
          ? "Walk from Downtown Berth 2 drop-off to Berth IV Ward Cove shuttle staging"
          : "Transfer at Berth IV drop-off to Ward Cove return shuttle line",
      minutes: walkToBerth4Min,
      clock_window: `${formatMinutesToHhMm(prevWalk)} → ${formatMinutesToHhMm(returnCursorMin)}`,
      source_kind:
        effectiveDropoffZone === "DOWNTOWN_BERTH_2_RAIN_GAUGE"
          ? "OFFICIAL_PORT_OR_OPERATOR_CLAIM"
          : "MODELED_OPERATIONAL_ASSUMPTION",
      confidence:
        effectiveDropoffZone === "DOWNTOWN_BERTH_2_RAIN_GAUGE" ? "HIGH" : "MEDIUM",
      source_ref: WARD_COVE_DOWNTOWN_WALK_FACT_REF,
      assumption:
        effectiveDropoffZone === "DOWNTOWN_BERTH_2_RAIN_GAUGE"
          ? "15-minute walk from downtown Berth 2 to Berth IV return shuttle pickup."
          : "3-minute transition at Berth IV shuttle staging.",
    });

    const inboundQueueMin = queueScenario === "peak" ? 30 : 10;
    const prevQueue = returnCursorMin;
    returnCursorMin += inboundQueueMin;
    ledger.push({
      step_id: "inbound_berth4_shuttle_queue",
      phase: "inbound",
      label:
        queueScenario === "peak"
          ? "Berth IV → Ward Cove return shuttle queue (peak all-aboard surge)"
          : "Berth IV → Ward Cove return shuttle queue (normal)",
      minutes: inboundQueueMin,
      clock_window: `${formatMinutesToHhMm(prevQueue)} → ${formatMinutesToHhMm(returnCursorMin)}`,
      source_kind:
        queueScenario === "peak"
          ? "MODELED_PEAK_SURGE_ASSUMPTION"
          : "MODELED_OPERATIONAL_ASSUMPTION",
      confidence: queueScenario === "peak" ? "LOW" : "MEDIUM",
      source_ref: WARD_COVE_SHUTTLE_CLAIM_REF,
      assumption:
        queueScenario === "peak"
          ? "Models 30m return shuttle queue at Berth IV during peak multi-ship return window; also confirm ship's last-shuttle notice onboard."
          : "Models 10m normal return shuttle wait at Berth IV; confirm date-specific last shuttle onboard.",
    });
    assumptions.push(ledger[ledger.length - 1].assumption);

    const inboundDriveMin = 20;
    const prevDrive = returnCursorMin;
    returnCursorMin += inboundDriveMin;
    ledger.push({
      step_id: "inbound_shuttle_drive_to_ward_cove",
      phase: "inbound",
      label: "Downtown Berth IV → Ward Cove complimentary motorcoach drive",
      minutes: inboundDriveMin,
      clock_window: `${formatMinutesToHhMm(prevDrive)} → ${formatMinutesToHhMm(returnCursorMin)}`,
      source_kind: "OFFICIAL_PORT_OR_OPERATOR_CLAIM",
      confidence: "HIGH",
      source_ref: WARD_COVE_SHUTTLE_CLAIM_REF,
      assumption: "Published ~20-minute return motorcoach drive to Ward Cove Welcome Center.",
    });

    const regangwayWalkMin = 5;
    const prevGangway = returnCursorMin;
    returnCursorMin += regangwayWalkMin;
    ledger.push({
      step_id: "inbound_ward_cove_terminal_walk",
      phase: "inbound",
      label: "Ward Cove bus unloading → ship security gangway walk",
      minutes: regangwayWalkMin,
      clock_window: `${formatMinutesToHhMm(prevGangway)} → ${formatMinutesToHhMm(returnCursorMin)}`,
      source_kind: "MODELED_OPERATIONAL_ASSUMPTION",
      confidence: "MEDIUM",
      source_ref: "DCC Ward Cove gangway clearance model v1.3",
      assumption: "5-minute walk from Ward Cove Welcome Center bus drop to ship security.",
    });
  }

  const estimatedGangwayReturnMin = returnCursorMin;
  const minutesBeforeAllAboard = allAboardMin - estimatedGangwayReturnMin;
  const minutesBeyondSafetyBuffer =
    minutesBeforeAllAboard - safetyBufferMinutes;

  const safetyBufferAssumption = `Applies configured ${safetyBufferMinutes}-minute post-transit gangway safety buffer (${WARD_COVE_SAFETY_BUFFER_CONFIG_SOURCE}) prior to ${formatMinutesToHhMm(allAboardMin)} (${allAboardBasis}).`;
  assumptions.push(safetyBufferAssumption);

  ledger.push({
    step_id: "margin_safety_buffer",
    phase: "margin",
    label: `Post-transit Ward Cove gangway safety buffer (${allAboardBasis === "SOURCE_PROVIDED" ? "against source-provided all-aboard" : "against derived all-aboard estimate"})`,
    minutes: safetyBufferMinutes,
    clock_window: `${formatMinutesToHhMm(allAboardMin - safetyBufferMinutes)} → ${formatMinutesToHhMm(allAboardMin)}`,
    source_kind:
      allAboardBasis === "SOURCE_PROVIDED"
        ? "OFFICIAL_PORT_OR_OPERATOR_CLAIM"
        : "PORT_CLOCK_LEDGER_DERIVED",
    confidence: allAboardBasis === "SOURCE_PROVIDED" ? "HIGH" : "LOW",
    source_ref: `${WARD_COVE_SAFETY_BUFFER_CONFIG_SOURCE} · ${allAboardSourceRef}`,
    assumption: safetyBufferAssumption,
  });

  // 6. Determine scenario-specific status (`FIT`, `TIGHT`, `CONDITIONAL`, `INELIGIBLE`)
  const failureCodes: WardCoveFailureCode[] = [];
  if (outboundSlackMinutes < 0) {
    failureCodes.push("MISSES_OUTBOUND_CHECK_IN");
  }
  if (minutesBeforeAllAboard <= 0) {
    failureCodes.push("MISSES_ALL_ABOARD_DEADLINE");
  } else if (minutesBeyondSafetyBuffer < 0) {
    failureCodes.push("BREACHES_SAFETY_BUFFER");
  }

  let status: WardCoveTourFitStatus;
  if (failureCodes.length > 0) {
    status = "INELIGIBLE";
  } else if (conditionsRequired.length > 0) {
    status = "CONDITIONAL";
  } else if (
    minutesBeyondSafetyBuffer < COMFORTABLE_EXTRA_MARGIN_BEYOND_BUFFER_MINUTES ||
    outboundSlackMinutes < MINIMUM_COMFORTABLE_OUTBOUND_SLACK_MINUTES
  ) {
    status = "TIGHT";
  } else {
    status = "FIT";
  }

  const cutoffTag =
    allAboardBasis === "DERIVED_ESTIMATE"
      ? `derived all-aboard estimate (${formatMinutesToHhMm(allAboardMin)})`
      : `source-provided all-aboard (${formatMinutesToHhMm(allAboardMin)})`;

  const summary =
    status === "INELIGIBLE"
      ? failureCodes.includes("MISSES_OUTBOUND_CHECK_IN")
        ? `Calculated (${queueScenario}): Ineligible — earliest arrival at check-in is ${formatMinutesToHhMm(earliestArrivalAtCheckInMin)}, missing the ${formatMinutesToHhMm(requiredCheckInDeadlineMin)} check-in cutoff by ${Math.abs(outboundSlackMinutes)}m.`
        : failureCodes.includes("MISSES_ALL_ABOARD_DEADLINE")
          ? `Calculated (${queueScenario}): Ineligible — estimated Ward Cove return at ${formatMinutesToHhMm(estimatedGangwayReturnMin)} is ${Math.abs(minutesBeforeAllAboard)}m AFTER ${cutoffTag}.`
          : `Calculated (${queueScenario}): Ineligible for ${queueScenario} scenario — returns ${minutesBeforeAllAboard}m before ${cutoffTag} (${minutesBeyondSafetyBuffer}m vs. ${safetyBufferMinutes}m safety buffer).`
      : `Calculated (${queueScenario}): ${status} — back at Ward Cove ~${formatMinutesToHhMm(estimatedGangwayReturnMin)} (${minutesBeforeAllAboard}m before ${cutoffTag}; ${minutesBeyondSafetyBuffer >= 0 ? `+${minutesBeyondSafetyBuffer}m` : `${minutesBeyondSafetyBuffer}m`} beyond ${safetyBufferMinutes}m safety buffer).`;

  return {
    engine_version: WARD_COVE_TOUR_FIT_ENGINE_VERSION,
    override_schema_version: WARD_COVE_PILOT_OVERRIDE_SCHEMA_VERSION,
    calculation_label: "Calculated",
    inventory_id: rec.inventory_id,
    tour_title: rec.title,
    queue_scenario: queueScenario,
    status,
    failure_codes: failureCodes,
    missing_fields: [],
    unsupported_reason: null,
    all_aboard_time: formatMinutesToHhMm(allAboardMin),
    all_aboard_basis: allAboardBasis,
    all_aboard_source_ref: allAboardSourceRef,
    all_aboard_display_note: allAboardDisplayNote,
    ship_arrival_time: formatMinutesToHhMm(arrivalMin),
    ship_departure_time: departureMin !== null ? formatMinutesToHhMm(departureMin) : null,
    selected_tour_departure_time: formatMinutesToHhMm(selectedStartMin),
    required_check_in_deadline_time: formatMinutesToHhMm(requiredCheckInDeadlineMin),
    earliest_traveler_arrival_at_check_in_time: formatMinutesToHhMm(
      earliestArrivalAtCheckInMin,
    ),
    outbound_slack_minutes: outboundSlackMinutes,
    tour_end_time: formatMinutesToHhMm(tourEndMin),
    estimated_ward_cove_gangway_return_time: formatMinutesToHhMm(
      estimatedGangwayReturnMin,
    ),
    safety_buffer_minutes: safetyBufferMinutes,
    minutes_before_all_aboard: minutesBeforeAllAboard,
    minutes_beyond_safety_buffer: minutesBeyondSafetyBuffer,
    pickup_zone: pickupZone,
    effective_dropoff_zone: effectiveDropoffZone,
    used_pilot_override: true,
    conditions_required: conditionsRequired,
    assumptions,
    timing_ledger: ledger,
    summary,
  };
}

/**
 * Evaluates both `normal` and `peak` Ward Cove shuttle queue scenarios side-by-side.
 * Enforces v1.3 rule: NEVER mark a tour universally `INELIGIBLE` if it fails only under `peak`.
 */
export function evaluateWardCoveTourAcrossScenarios(
  baseInput: Omit<CheckTourFitInput, "queue_scenario">,
): WardCoveDualScenarioEvaluation {
  const normal = check_tour_fit({ ...baseInput, queue_scenario: "normal" });
  const peak = check_tour_fit({ ...baseInput, queue_scenario: "peak" });

  if (normal.status === "UNSUPPORTED_BY_CURRENT_DATA") {
    return {
      calculation_label: "Calculated",
      inventory_id: normal.inventory_id,
      tour_title: normal.tour_title,
      selected_tour_departure_time: normal.selected_tour_departure_time,
      overall_status: "UNSUPPORTED_BY_CURRENT_DATA",
      universally_ineligible: false,
      peak_only_failure: false,
      overall_summary: normal.summary,
      normal,
      peak,
    };
  }

  const normalPasses = normal.status !== "INELIGIBLE";
  const peakFails = peak.status === "INELIGIBLE";
  const peakOnlyFailure = normalPasses && peakFails;
  const universallyIneligible =
    normal.status === "INELIGIBLE" && peak.status === "INELIGIBLE";

  let overallStatus: WardCoveTourFitStatus;
  let overallSummary: string;

  if (universallyIneligible) {
    overallStatus = "INELIGIBLE";
    overallSummary = normal.summary;
  } else if (peakOnlyFailure) {
    overallStatus = "CONDITIONAL";
    overallSummary = `Calculated: Conditional (${normal.status} under normal queues at +${normal.minutes_beyond_safety_buffer}m beyond ${normal.safety_buffer_minutes}m buffer, but INELIGIBLE under peak two-ship queues at ${peak.minutes_beyond_safety_buffer}m vs. ${peak.safety_buffer_minutes}m buffer).`;
  } else if (
    normal.status === "CONDITIONAL" ||
    peak.status === "CONDITIONAL"
  ) {
    overallStatus = "CONDITIONAL";
    overallSummary = normal.summary;
  } else if (normal.status === "TIGHT" || peak.status === "TIGHT") {
    overallStatus = "TIGHT";
    overallSummary = `Calculated: Tight (${normal.minutes_before_all_aboard}m before all-aboard normal / ${peak.minutes_before_all_aboard}m peak).`;
  } else {
    overallStatus = "FIT";
    overallSummary = `Calculated: Fit in both normal (+${normal.minutes_beyond_safety_buffer}m beyond buffer) and peak (+${peak.minutes_beyond_safety_buffer}m beyond buffer) scenarios.`;
  }

  return {
    calculation_label: "Calculated",
    inventory_id: normal.inventory_id,
    tour_title: normal.tour_title,
    selected_tour_departure_time: normal.selected_tour_departure_time,
    overall_status: overallStatus,
    universally_ineligible: universallyIneligible,
    peak_only_failure: peakOnlyFailure,
    overall_summary: overallSummary,
    normal,
    peak,
  };
}
