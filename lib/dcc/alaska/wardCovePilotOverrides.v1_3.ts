/**
 * Ward Cove Tour-Fit Pilot Overrides & Recorded Production Schema Gaps (`v1.3`)
 *
 * Scope: Ketchikan / The Mill at Ward Cove vertical slice ONLY.
 * Governance:
 * - Production catalog (`DurableTourRecord`) and port-clock (`PortClockRecord`) schemas
 *   are NOT modified.
 * - Overrides exist ONLY where critical Ward Cove calculation inputs (berth-specific
 *   pickup zone, return drop-off zone, or prose-only check-in cutoff) are absent or
 *   downtown-conflated in `data/catalog/universal-tour-catalog.snapshot.json`.
 * - Any `inventory_id` lacking verifiable start times, duration, pickup zone, or
 *   drop-off zone is intentionally omitted so `check_tour_fit` honestly returns
 *   `UNSUPPORTED_BY_CURRENT_DATA`.
 */

export const WARD_COVE_PILOT_OVERRIDE_SCHEMA_VERSION =
  "dcc.ward-cove.pilot-overrides.v1.3" as const;

export const WARD_COVE_SLICE_MATERIAL_CHANGE_DATE = "2026-12-05" as const;

export const WARD_COVE_PUBLICATION_EVIDENCE_SNAPSHOT_ID =
  "evidence:port:ketchikan:ward-cove-v1.3:2026-12-05" as const;

export type WardCovePickupOrDropoffZone =
  | "WARD_COVE_WELCOME_CENTER"
  | "DOWNTOWN_BERTH_4_SHUTTLE_DROP"
  | "DOWNTOWN_BERTH_2_RAIN_GAUGE"
  | "OPTIONAL_DOWNTOWN_OR_WARD_COVE";

export type WardCoveEvidenceConfidence = "HIGH" | "MEDIUM" | "LOW";

export type WardCoveValueSourceKind =
  | "CATALOG_STRUCTURED_FIELD"
  | "OFFICIAL_PORT_OR_OPERATOR_CLAIM"
  | "PILOT_OVERRIDE_FROM_CATALOG_TEXT"
  | "PORT_CLOCK_LEDGER_DERIVED"
  | "USER_OR_SCENARIO_INPUT"
  | "MODELED_OPERATIONAL_ASSUMPTION"
  | "MODELED_PEAK_SURGE_ASSUMPTION";

export interface RecordedSchemaGap {
  gapId: string;
  productionSurface: string;
  missingOrConflatedField: string;
  observedReality: string;
  pilotHandling: string;
}

/**
 * Audit findings recorded before coding against `origin/main` (2026-12-05).
 */
export const RECORDED_WARD_COVE_SCHEMA_GAPS_V1_3: readonly RecordedSchemaGap[] = [
  {
    gapId: "GAP-KTN-01",
    productionSurface: "data/cruise/port-clock/2026-11-23.json (PortClockRecord)",
    missingOrConflatedField: "publishedAllAboardTime & returnPoint (berth zone)",
    observedReality:
      "All 3 Ketchikan port-clock rows (ncl-norwegian-encore-20260510, widgety-celebeg07a396-240726, princess-discovery-princess-20260510) have publishedAllAboardTime: null, returnPoint: null, and status: 'unverified'; only modeledAllAboardTime (legacy_unsourced_value) is present.",
    pilotHandling:
      "Tag modeled/departure-derived cutoffs strictly as DERIVED_ESTIMATE (never official), require explicit Ward Cove berth context, and return UNSUPPORTED_BY_CURRENT_DATA when berth or arrival/cutoff cannot be established.",
  },
  {
    gapId: "GAP-KTN-02",
    productionSurface:
      "lib/dcc/cruisePortExcursionCatalogEngine.ts (CruisePortExcursionProfile['ketchikan'])",
    missingOrConflatedField: "Distinct Ward Cove vs. Downtown Berths 1–4 coordinates & transfer baseline",
    observedReality:
      "defaultPierName merges 'Ketchikan Downtown Berths 1–4 & Ward Cove' with a single 15-minute defaultOneWayPierTransferMinutes and downtown coordinates (55.3422, -131.6461), undercounting Ward Cove's ~6–7 mile shuttle + Berth IV-to-Berth 2 walk.",
    pilotHandling:
      "Model Ward Cove gangway clearance, complimentary Berth IV shuttle drive (20m official), normal vs. peak shuttle queue, and Berth IV → Berth 2 walk (15m) as separate provenance-tagged steps.",
  },
  {
    gapId: "GAP-KTN-03",
    productionSurface:
      "data/catalog/universal-tour-catalog.snapshot.json (DurableTourRecord / TourProductOptionRecord)",
    missingOrConflatedField: "wardCovePickupZone (berth-specific pickup eligibility)",
    observedReality:
      "6459PRTKTNMISTY and 69774P1 carry pickupFulfillmentType: 'pier_pickup' and transferBeforeMinutes: 15 calibrated for Downtown Berths 1–4 even though 69774P1 meetingPointName states 'WE DO NOT PICK UP AT WARD COVE' and 6459PRTKTNMISTY meets only at Downtown Berth 2 Rain Gauge.",
    pilotHandling:
      "Use versioned pilot override keyed by inventory_id to classify pickup_zone from verbatim catalog/operator prose without mutating production catalog schema.",
  },
  {
    gapId: "GAP-KTN-04",
    productionSurface:
      "data/catalog/universal-tour-catalog.snapshot.json (TourProductOptionRecord.verifiedReturns / dropoff)",
    missingOrConflatedField: "dropoff_zone & verifiedReturns",
    observedReality:
      "0 of 147 Ketchikan DurableTourRecord items populate verifiedReturns or a structured dropoff_zone enum.",
    pilotHandling:
      "Supply dropoff_zone via versioned pilot override ONLY where catalog pickupSummary / operator text explicitly states return location; otherwise return UNSUPPORTED_BY_CURRENT_DATA.",
  },
  {
    gapId: "GAP-KTN-05",
    productionSurface:
      "data/catalog/universal-tour-catalog.snapshot.json (scheduledStartTimes & serviceDetails.checkInCutoffMinutes)",
    missingOrConflatedField: "scheduledStartTimes[] and structured checkInCutoffMinutes",
    observedReality:
      "Several Ward Cove / Ketchikan SKUs (e.g., 5669508P1 'Ward Cove E-Bike & Totem Adventure', 168919P4 'Full Day Tour For Ward Cove Customers', 472133P3 'Misty Fjords Explorer', 144232P4) have empty scheduledStartTimes or null pickupType.",
    pilotHandling:
      "Do NOT fabricate departure schedules or pickup zones; return UNSUPPORTED_BY_CURRENT_DATA listing the exact missing fields.",
  },
];

export interface WardCoveInventoryPilotOverride {
  inventory_id: string;
  canonical_tour_id: string;
  override_version: typeof WARD_COVE_PILOT_OVERRIDE_SCHEMA_VERSION;
  pickup_zone: Exclude<WardCovePickupOrDropoffZone, "OPTIONAL_DOWNTOWN_OR_WARD_COVE">;
  dropoff_zone: WardCovePickupOrDropoffZone;
  /** Only populated when `serviceDetails.checkInCutoffMinutes` is absent in snapshot JSON but stated in verbatim catalog text. */
  check_in_cutoff_minutes_override?: number;
  confidence: WardCoveEvidenceConfidence;
  source_kind: "PILOT_OVERRIDE_FROM_CATALOG_TEXT" | "OFFICIAL_PORT_OR_OPERATOR_CLAIM";
  source_citation: string;
  source_excerpt: string;
  checked_at: string;
  operational_condition_note?: string;
}

/**
 * Small versioned pilot override keyed by `inventory_id` (Viator product code, with tourId lookup support).
 * Every entry cites verbatim prose already stored in DCC's snapshot or approved research files.
 */
export const WARD_COVE_PILOT_INVENTORY_OVERRIDES_V1_3: Readonly<
  Record<string, WardCoveInventoryPilotOverride>
> = {
  "6459PRTKTNMISTY": {
    inventory_id: "6459PRTKTNMISTY",
    canonical_tour_id: "dcc:tour:viator:6459PRTKTNMISTY",
    override_version: WARD_COVE_PILOT_OVERRIDE_SCHEMA_VERSION,
    pickup_zone: "DOWNTOWN_BERTH_2_RAIN_GAUGE",
    dropoff_zone: "DOWNTOWN_BERTH_2_RAIN_GAUGE",
    confidence: "HIGH",
    source_kind: "OFFICIAL_PORT_OR_OPERATOR_CLAIM",
    source_citation:
      "southeastAlaskaDirectoryOperatorsAndTours.ts (tour:taquan-air:misty-fjords-floatplane-flightseeing) & universal-tour-catalog.snapshot.json (6459PRTKTNMISTY)",
    source_excerpt:
      "Direct pickup at Berth 2 Rain Gauge 10–15m prior; no independent pickup at Ward Cove — Ward Cove ships must take the complimentary shuttle to Downtown Berth IV first and walk to Berth 2.",
    checked_at: "2026-11-17",
  },
  "357396P2": {
    inventory_id: "357396P2",
    canonical_tour_id: "dcc:tour:viator:357396P2",
    override_version: WARD_COVE_PILOT_OVERRIDE_SCHEMA_VERSION,
    pickup_zone: "WARD_COVE_WELCOME_CENTER",
    dropoff_zone: "OPTIONAL_DOWNTOWN_OR_WARD_COVE",
    check_in_cutoff_minutes_override: 10,
    confidence: "HIGH",
    source_kind: "PILOT_OVERRIDE_FROM_CATALOG_TEXT",
    source_citation: "universal-tour-catalog.snapshot.json (357396P2 pickupSummary)",
    source_excerpt:
      "Ships that are docked at Ward Cove: enter the large red brick building, look for 'Tour Departures' sign (Emerald Forest Tours); 10 minutes prior check-in; drop-off back to Ward Cove after tour (or optional downtown drop-off on request).",
    checked_at: "2026-11-22",
    operational_condition_note:
      "Traveler must request direct return drop-off at Ward Cove Welcome Center rather than electing optional in-town drop-off on tight port windows.",
  },
  "295647P3": {
    inventory_id: "295647P3",
    canonical_tour_id: "dcc:tour:viator:295647P3",
    override_version: WARD_COVE_PILOT_OVERRIDE_SCHEMA_VERSION,
    pickup_zone: "WARD_COVE_WELCOME_CENTER",
    dropoff_zone: "WARD_COVE_WELCOME_CENTER",
    confidence: "MEDIUM",
    source_kind: "PILOT_OVERRIDE_FROM_CATALOG_TEXT",
    source_citation:
      "universal-tour-catalog.snapshot.json (295647P3 meetingPointName & checkInEvidenceSource)",
    source_excerpt:
      "Ketchikan Cruise Berth / Ward Cove Welcome Center Tour Pickup Zone · 15 minutes prior check-in.",
    checked_at: "2026-11-22",
  },
  "69774P1": {
    inventory_id: "69774P1",
    canonical_tour_id: "dcc:tour:viator:69774P1",
    override_version: WARD_COVE_PILOT_OVERRIDE_SCHEMA_VERSION,
    pickup_zone: "DOWNTOWN_BERTH_2_RAIN_GAUGE",
    dropoff_zone: "DOWNTOWN_BERTH_2_RAIN_GAUGE",
    check_in_cutoff_minutes_override: 15,
    confidence: "HIGH",
    source_kind: "PILOT_OVERRIDE_FROM_CATALOG_TEXT",
    source_citation: "universal-tour-catalog.snapshot.json (69774P1 meetingPointName)",
    source_excerpt:
      "WE DO NOT PICK UP AT WARD COVE. (THEY PROVIDE FREE SHUTTLES) We meet at Berth 2 in downtown Ketchikan in front of 131 Front St.",
    checked_at: "2026-11-22",
  },
  "6566KETCHZIP": {
    inventory_id: "6566KETCHZIP",
    canonical_tour_id: "dcc:tour:viator:6566KETCHZIP",
    override_version: WARD_COVE_PILOT_OVERRIDE_SCHEMA_VERSION,
    pickup_zone: "DOWNTOWN_BERTH_2_RAIN_GAUGE",
    dropoff_zone: "DOWNTOWN_BERTH_2_RAIN_GAUGE",
    check_in_cutoff_minutes_override: 15,
    confidence: "MEDIUM",
    source_kind: "PILOT_OVERRIDE_FROM_CATALOG_TEXT",
    source_citation: "universal-tour-catalog.snapshot.json (6566KETCHZIP meetingPointName)",
    source_excerpt:
      "Ward Cove Guests: Please take the complimentary shuttle service into town. From there, follow the pier to The Rock (Berth 2). Recommend getting in line for the shuttle one hour prior to scheduled tour.",
    checked_at: "2026-11-22",
  },
  "376912P1": {
    inventory_id: "376912P1",
    canonical_tour_id: "dcc:tour:viator:376912P1",
    override_version: WARD_COVE_PILOT_OVERRIDE_SCHEMA_VERSION,
    pickup_zone: "DOWNTOWN_BERTH_4_SHUTTLE_DROP",
    dropoff_zone: "DOWNTOWN_BERTH_4_SHUTTLE_DROP",
    check_in_cutoff_minutes_override: 10,
    confidence: "HIGH",
    source_kind: "PILOT_OVERRIDE_FROM_CATALOG_TEXT",
    source_citation: "universal-tour-catalog.snapshot.json (376912P1 meetingPointName)",
    source_excerpt:
      "Guests arriving at Ward Cove take the free shuttle to downtown, dropping at Berth 4, where your guide meets you right at Berth 4.",
    checked_at: "2026-11-22",
  },
};

export function getWardCovePilotOverride(
  inventoryId: string | null | undefined,
): WardCoveInventoryPilotOverride | null {
  if (!inventoryId) return null;
  const trimmed = inventoryId.trim();
  if (!trimmed) return null;
  const upper = trimmed.toUpperCase();
  if (WARD_COVE_PILOT_INVENTORY_OVERRIDES_V1_3[upper]) {
    return WARD_COVE_PILOT_INVENTORY_OVERRIDES_V1_3[upper];
  }
  const stripped = upper.replace(/^DCC:TOUR:VIATOR:/i, "");
  return WARD_COVE_PILOT_INVENTORY_OVERRIDES_V1_3[stripped] ?? null;
}
