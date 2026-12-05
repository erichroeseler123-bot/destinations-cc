/**
 * Ward Cove Server-Side Catalog Adapter & WC-01..WC-07 Regression Scenarios (`v1.3`)
 *
 * Bridges DCC's read-only production data (`data/catalog/universal-tour-catalog.snapshot.json`
 * and `lib/dcc/cruise/portClockLedger.ts`) into `wardCoveTourFitCore.ts` without
 * modifying any production API or catalog schemas.
 */

import fs from "node:fs";
import path from "node:path";
import {
  PUBLISHED_ALL_ABOARD_SOURCE_KINDS,
  getPortClockLedger,
  hasCheckedSource,
} from "@/lib/dcc/cruise/portClockLedger";
import type { DurableTourRecord } from "@/lib/dcc/catalog/durableCatalogStore";
import {
  WARD_COVE_PILOT_INVENTORY_OVERRIDES_V1_3,
  RECORDED_WARD_COVE_SCHEMA_GAPS_V1_3,
} from "./wardCovePilotOverrides.v1_3";
import {
  check_tour_fit,
  evaluateWardCoveTourAcrossScenarios,
  type CheckTourFitInput,
  type CheckTourFitResult,
  type WardCoveDualScenarioEvaluation,
  type WardCoveInventoryItemSlice,
  type WardCoveSailingSlice,
  type WardCoveTourFitStatus,
  type WardCoveVerifiedAllAboardSource,
} from "./wardCoveTourFitCore";

export * from "./wardCovePilotOverrides.v1_3";
export * from "./wardCoveTourFitCore";

let cachedKetchikanInventoryMap: Map<string, WardCoveInventoryItemSlice> | null =
  null;

function toInventorySlice(rec: DurableTourRecord): WardCoveInventoryItemSlice {
  const primaryOption =
    rec.productOptions?.find(
      (o) =>
        Array.isArray(o.scheduledStartTimes) &&
        o.scheduledStartTimes.some((t) => t && t !== "00:00"),
    ) ||
    rec.productOptions?.[0] ||
    null;

  const startTimes = new Set<string>();
  for (const opt of rec.productOptions || []) {
    for (const st of opt.scheduledStartTimes || []) {
      if (st && st !== "00:00") startTimes.add(st);
    }
  }

  const sd = (rec.serviceDetails || {}) as Record<string, unknown>;
  const rawCheckIn =
    typeof sd.checkInCutoffMinutes === "number"
      ? sd.checkInCutoffMinutes
      : typeof sd.checkInBeforeDepartureMinutes === "number"
        ? sd.checkInBeforeDepartureMinutes
        : null;
  const rawCheckInSource =
    typeof sd.checkInEvidenceSource === "string"
      ? sd.checkInEvidenceSource
      : null;

  return {
    inventory_id: rec.providerProductCode || rec.tourId,
    tour_id: rec.tourId,
    title: rec.title,
    operator_name: rec.operatorName ?? null,
    duration_minutes:
      primaryOption?.durationMinutes ?? rec.durationMinutes ?? null,
    scheduled_start_times: [...startTimes].sort(),
    check_in_cutoff_minutes: rawCheckIn,
    check_in_evidence_source: rawCheckInSource,
    pickup_type: rec.pickupType ?? null,
    pickup_fulfillment_type: rec.pickupFulfillmentType ?? null,
    meeting_point_name: rec.meetingPointName ?? null,
    pickup_summary: rec.pickupSummary ?? null,
    booking_url: rec.bookingUrl ?? null,
    from_price_cents: rec.fromPriceCents ?? null,
    quarantined: Boolean((rec as { quarantined?: boolean }).quarantined),
  };
}

export function loadKetchikanInventoryMap(): ReadonlyMap<
  string,
  WardCoveInventoryItemSlice
> {
  if (cachedKetchikanInventoryMap) return cachedKetchikanInventoryMap;

  const snapshotPath = path.join(
    process.cwd(),
    "data",
    "catalog",
    "universal-tour-catalog.snapshot.json",
  );
  const parsed = JSON.parse(fs.readFileSync(snapshotPath, "utf8")) as {
    records?: DurableTourRecord[];
  };

  const map = new Map<string, WardCoveInventoryItemSlice>();
  for (const rec of parsed.records || []) {
    if (rec.destinationSlug !== "ketchikan" && rec.portSlug !== "ketchikan") {
      continue;
    }
    const slice = toInventorySlice(rec);
    map.set(slice.inventory_id.toUpperCase(), slice);
    map.set(slice.tour_id.toUpperCase(), slice);
  }
  cachedKetchikanInventoryMap = map;
  return map;
}

export function getKetchikanInventorySliceById(
  inventoryId: string,
): WardCoveInventoryItemSlice | null {
  const map = loadKetchikanInventoryMap();
  const key = inventoryId.trim().toUpperCase();
  return (
    map.get(key) ??
    map.get(key.replace(/^DCC:TOUR:VIATOR:/i, "")) ??
    null
  );
}

/**
 * Returns the Ketchikan inventory items surfaced in the `/ports/ketchikan` Ward Cove slice:
 * all 6 pilot-overridden Ward Cove / Berth 2 / Berth 4 tours PLUS representative unsupported
 * Ward Cove catalog SKUs (`5669508P1`, `168919P4`, `472133P3`) so travelers & auditors see
 * honest `UNSUPPORTED_BY_CURRENT_DATA` behavior rather than silent omission or guessing.
 */
export function getWardCovePageInventorySlices(): WardCoveInventoryItemSlice[] {
  const ids = [
    ...Object.keys(WARD_COVE_PILOT_INVENTORY_OVERRIDES_V1_3),
    "5669508P1",
    "168919P4",
    "472133P3",
  ];
  const out: WardCoveInventoryItemSlice[] = [];
  for (const id of ids) {
    const found = getKetchikanInventorySliceById(id);
    if (found) out.push(found);
  }
  return out;
}

/**
 * Maps Ketchikan port-clock ledger rows (`data/cruise/port-clock/2026-11-23.json`).
 * Because `publishedAllAboardTime` is `null` on every Ketchikan port-clock row in DCC,
 * all presets carry `published_all_aboard_time: null` and evaluate strictly as `DERIVED_ESTIMATE`.
 */
export function getKetchikanSailingPresets(): WardCoveSailingSlice[] {
  const ledgerKetchikan = getPortClockLedger().portCalls.filter(
    (c) => c.portSlug === "ketchikan",
  );

  const mappedLedger: WardCoveSailingSlice[] = ledgerKetchikan.map((c) => {
    const isEncore = c.shipSlug === "norwegian-encore";
    const verifiedPublishedSource: WardCoveVerifiedAllAboardSource | null =
      c.publishedAllAboardTime &&
      c.publishedAllAboardSource &&
      PUBLISHED_ALL_ABOARD_SOURCE_KINDS.has(c.publishedAllAboardSource.kind) &&
      hasCheckedSource(c.publishedAllAboardSource)
        ? {
            kind: c.publishedAllAboardSource.kind as
              | "cruise_line_daily_program"
              | "cruise_line_sailing_notice",
            source_url: c.publishedAllAboardSource.url,
            checked_at: c.publishedAllAboardSource.checkedAt,
          }
        : null;

    return {
      sailing_id: c.sailingId,
      ship_name: c.shipName,
      ship_slug: c.shipSlug,
      call_date: c.callDate,
      berth_zone: isEncore
        ? "WARD_COVE"
        : c.returnPoint
          ? "DOWNTOWN_BERTHS_1_4"
          : "UNKNOWN",
      berth_source: isEncore
        ? "southeastAlaskaDirectoryData.ts:visitingShips[norwegian-encore] ('The Mill at Ward Cove')"
        : "port-clock/2026-11-23.json (returnPoint: null — unconfirmed in port-clock ledger)",
      arrival_time: c.arrivalTime,
      departure_time: c.departureTime,
      published_all_aboard_time: verifiedPublishedSource
        ? c.publishedAllAboardTime
        : null,
      published_all_aboard_source: verifiedPublishedSource,
      modeled_all_aboard_time: c.modeledAllAboardTime,
      modeled_rule: c.modelRule,
    };
  });

  return [
    ...mappedLedger,
    {
      sailing_id: "ward-cove-full-day-modeled-window",
      ship_name: "Ward Cove Full-Day Window (07:00–16:00 · Derived 15:30 Estimate)",
      ship_slug: "norwegian-bliss",
      call_date: "2026-07-15",
      berth_zone: "WARD_COVE",
      berth_source: "Modeled Ward Cove full-day schedule template",
      arrival_time: "07:00",
      departure_time: "16:00",
      published_all_aboard_time: null,
      published_all_aboard_source: null,
      modeled_all_aboard_time: "15:30",
      modeled_rule: "departure_minus_30",
    },
  ];
}

/**
 * Convenience wrapper that auto-loads `inventory_record` from DCC's Ketchikan snapshot
 * before running `check_tour_fit`.
 */
export function checkWardCoveCatalogTourFit(
  input: Omit<CheckTourFitInput, "inventory_record">,
): CheckTourFitResult {
  const rec = getKetchikanInventorySliceById(input.inventory_id);
  return check_tour_fit({
    ...input,
    inventory_record: rec,
  });
}

export function evaluateWardCoveCatalogTourAcrossScenarios(
  input: Omit<CheckTourFitInput, "inventory_record" | "queue_scenario">,
): WardCoveDualScenarioEvaluation {
  const rec = getKetchikanInventorySliceById(input.inventory_id);
  return evaluateWardCoveTourAcrossScenarios({
    ...input,
    inventory_record: rec,
  });
}

export interface WardCoveRegressionScenarioSpec {
  scenarioId:
    | "WC-01"
    | "WC-02"
    | "WC-03"
    | "WC-04-normal"
    | "WC-04-peak"
    | "WC-05"
    | "WC-06"
    | "WC-07";
  title: string;
  input: Omit<CheckTourFitInput, "inventory_record">;
  expected: {
    status: WardCoveTourFitStatus;
    all_aboard_basis: "SOURCE_PROVIDED" | "DERIVED_ESTIMATE" | null;
    minutes_before_all_aboard: number | null;
    minutes_beyond_safety_buffer: number | null;
    dual_overall_status?: WardCoveTourFitStatus;
    universally_ineligible?: boolean;
  };
}

/**
 * Canonical WC-01 through WC-07 regression suite (with WC-04 normal and peak kept as separate cases).
 * Because `publishedAllAboardTime` is `null` across all Ketchikan port-clock records in DCC,
 * every Ketchikan cutoff below is classified strictly as `DERIVED_ESTIMATE` against the 30-minute v1.3 safety buffer.
 */
export const WARD_COVE_REGRESSION_SCENARIOS: readonly WardCoveRegressionScenarioSpec[] =
  [
    {
      scenarioId: "WC-01",
      title:
        "Direct Ward Cove pickup & direct Ward Cove return on 07:00–16:00 call (15:30 DERIVED_ESTIMATE via departure_minus_30) -> FIT",
      input: {
        inventory_id: "357396P2",
        departure_time: "08:30",
        queue_scenario: "normal",
        selected_dropoff_mode: "WARD_COVE_WELCOME_CENTER",
        sailing: {
          sailing_id: "ward-cove-full-day-modeled-window",
          ship_name: "Norwegian Bliss",
          call_date: "2026-07-15",
          berth_zone: "WARD_COVE",
          berth_source: "southeastAlaskaDirectoryData.ts Ward Cove NCL pattern",
          arrival_time: "07:00",
          departure_time: "16:00",
          derived_all_aboard_time: "15:30",
          derived_all_aboard_rule: "departure_minus_30",
        },
      },
      expected: {
        status: "FIT",
        all_aboard_basis: "DERIVED_ESTIMATE",
        minutes_before_all_aboard: 235,
        minutes_beyond_safety_buffer: 205,
        dual_overall_status: "FIT",
        universally_ineligible: false,
      },
    },
    {
      scenarioId: "WC-02",
      title:
        "Downtown Berth 2 tour (69774P1 @ 10:30, 150m) on 07:00–15:00 call (14:30 DERIVED_ESTIMATE) returning 13:50 (+40m before cutoff, +10m beyond 30m buffer) -> TIGHT",
      input: {
        inventory_id: "69774P1",
        departure_time: "10:30",
        queue_scenario: "normal",
        sailing: {
          sailing_id: "ward-cove-mid-day-modeled-window",
          ship_name: "Norwegian Encore",
          call_date: "2026-06-19",
          berth_zone: "WARD_COVE",
          berth_source:
            "southeastAlaskaDirectoryData.ts:visitingShips[norwegian-encore]",
          arrival_time: "07:00",
          departure_time: "15:00",
          derived_all_aboard_time: "14:30",
          derived_all_aboard_rule: "departure_minus_30",
        },
      },
      expected: {
        status: "TIGHT",
        all_aboard_basis: "DERIVED_ESTIMATE",
        minutes_before_all_aboard: 40,
        minutes_beyond_safety_buffer: 10,
      },
    },
    {
      scenarioId: "WC-03",
      title:
        "Port-clock ledger Encore call (07:00–13:15, 12:45 DERIVED_ESTIMATE) + optional downtown/Ward Cove drop-off (357396P2 @ 08:00) -> CONDITIONAL",
      input: {
        inventory_id: "357396P2",
        departure_time: "08:00",
        queue_scenario: "normal",
        sailing: {
          sailing_id: "ncl-norwegian-encore-20260510",
          ship_name: "Norwegian Encore",
          call_date: "2026-05-15",
          berth_zone: "WARD_COVE",
          berth_source:
            "southeastAlaskaDirectoryData.ts:visitingShips[norwegian-encore]",
          arrival_time: "07:00",
          departure_time: "13:15",
          derived_all_aboard_time: "12:45",
          derived_all_aboard_rule: "legacy_unsourced_value (port-clock ledger)",
        },
      },
      expected: {
        status: "CONDITIONAL",
        all_aboard_basis: "DERIVED_ESTIMATE",
        minutes_before_all_aboard: 100,
        minutes_beyond_safety_buffer: 70,
        dual_overall_status: "CONDITIONAL",
        universally_ineligible: false,
      },
    },
    {
      scenarioId: "WC-04-normal",
      title:
        "Misty Fjords floatplane at Berth 2 (6459PRTKTNMISTY @ 09:15, 120m) on 07:00–13:15 Encore call (12:45 DERIVED_ESTIMATE) under NORMAL queues -> TIGHT (+40m before cutoff, +10m beyond 30m buffer)",
      input: {
        inventory_id: "6459PRTKTNMISTY",
        departure_time: "09:15",
        queue_scenario: "normal",
        sailing: {
          sailing_id: "ncl-norwegian-encore-20260510",
          ship_name: "Norwegian Encore",
          call_date: "2026-05-15",
          berth_zone: "WARD_COVE",
          berth_source:
            "southeastAlaskaDirectoryData.ts:visitingShips[norwegian-encore]",
          arrival_time: "07:00",
          departure_time: "13:15",
          derived_all_aboard_time: "12:45",
          derived_all_aboard_rule: "legacy_unsourced_value (port-clock ledger)",
        },
      },
      expected: {
        status: "TIGHT",
        all_aboard_basis: "DERIVED_ESTIMATE",
        minutes_before_all_aboard: 40,
        minutes_beyond_safety_buffer: 10,
        dual_overall_status: "CONDITIONAL",
        universally_ineligible: false,
      },
    },
    {
      scenarioId: "WC-04-peak",
      title:
        "Same Misty Fjords floatplane (6459PRTKTNMISTY @ 09:15, 120m) under PEAK two-ship Ward Cove shuttle queues -> scenario INELIGIBLE (+20m before cutoff, -10m vs 30m buffer), overall CONDITIONAL (not universally ineligible)",
      input: {
        inventory_id: "6459PRTKTNMISTY",
        departure_time: "09:15",
        queue_scenario: "peak",
        sailing: {
          sailing_id: "ncl-norwegian-encore-20260510",
          ship_name: "Norwegian Encore",
          call_date: "2026-05-15",
          berth_zone: "WARD_COVE",
          berth_source:
            "southeastAlaskaDirectoryData.ts:visitingShips[norwegian-encore]",
          arrival_time: "07:00",
          departure_time: "13:15",
          derived_all_aboard_time: "12:45",
          derived_all_aboard_rule: "legacy_unsourced_value (port-clock ledger)",
        },
      },
      expected: {
        status: "INELIGIBLE",
        all_aboard_basis: "DERIVED_ESTIMATE",
        minutes_before_all_aboard: 20,
        minutes_beyond_safety_buffer: -10,
        dual_overall_status: "CONDITIONAL",
        universally_ineligible: false,
      },
    },
    {
      scenarioId: "WC-05",
      title:
        "Early 08:00 Downtown Berth 2 departure (69774P1, 07:45 check-in) from 07:00 Ward Cove arrival (12:45 DERIVED_ESTIMATE) -> INELIGIBLE (outbound check-in impossible)",
      input: {
        inventory_id: "69774P1",
        departure_time: "08:00",
        queue_scenario: "normal",
        sailing: {
          sailing_id: "ncl-norwegian-encore-20260510",
          ship_name: "Norwegian Encore",
          call_date: "2026-05-15",
          berth_zone: "WARD_COVE",
          berth_source:
            "southeastAlaskaDirectoryData.ts:visitingShips[norwegian-encore]",
          arrival_time: "07:00",
          departure_time: "13:15",
          derived_all_aboard_time: "12:45",
          derived_all_aboard_rule: "legacy_unsourced_value (port-clock ledger)",
        },
      },
      expected: {
        status: "INELIGIBLE",
        all_aboard_basis: "DERIVED_ESTIMATE",
        minutes_before_all_aboard: 85,
        minutes_beyond_safety_buffer: 55,
        dual_overall_status: "INELIGIBLE",
        universally_ineligible: true,
      },
    },
    {
      scenarioId: "WC-06",
      title:
        "285-minute Bear Encounter (295647P3 @ 08:00) on short 07:00–13:15 (12:45 DERIVED_ESTIMATE) Ward Cove call -> INELIGIBLE (returns 5m after derived cutoff)",
      input: {
        inventory_id: "295647P3",
        departure_time: "08:00",
        queue_scenario: "normal",
        sailing: {
          sailing_id: "ncl-norwegian-encore-20260510",
          ship_name: "Norwegian Encore",
          call_date: "2026-05-15",
          berth_zone: "WARD_COVE",
          berth_source:
            "southeastAlaskaDirectoryData.ts:visitingShips[norwegian-encore]",
          arrival_time: "07:00",
          departure_time: "13:15",
          derived_all_aboard_time: "12:45",
          derived_all_aboard_rule: "legacy_unsourced_value (port-clock ledger)",
        },
      },
      expected: {
        status: "INELIGIBLE",
        all_aboard_basis: "DERIVED_ESTIMATE",
        minutes_before_all_aboard: -5,
        minutes_beyond_safety_buffer: -35,
        dual_overall_status: "INELIGIBLE",
        universally_ineligible: true,
      },
    },
    {
      scenarioId: "WC-07",
      title:
        "Catalog SKU 5669508P1 ('Ward Cove E-Bike & Totem Adventure') missing scheduledStartTimes, checkInCutoffMinutes, and verified zones -> UNSUPPORTED_BY_CURRENT_DATA",
      input: {
        inventory_id: "5669508P1",
        queue_scenario: "normal",
        sailing: {
          sailing_id: "ncl-norwegian-encore-20260510",
          ship_name: "Norwegian Encore",
          call_date: "2026-05-15",
          berth_zone: "WARD_COVE",
          berth_source:
            "southeastAlaskaDirectoryData.ts:visitingShips[norwegian-encore]",
          arrival_time: "07:00",
          departure_time: "13:15",
          derived_all_aboard_time: "12:45",
          derived_all_aboard_rule: "legacy_unsourced_value (port-clock ledger)",
        },
      },
      expected: {
        status: "UNSUPPORTED_BY_CURRENT_DATA",
        all_aboard_basis: "DERIVED_ESTIMATE",
        minutes_before_all_aboard: null,
        minutes_beyond_safety_buffer: null,
        dual_overall_status: "UNSUPPORTED_BY_CURRENT_DATA",
        universally_ineligible: false,
      },
    },
  ];

export function getWardCoveAuditSummary() {
  return {
    overrideSchemaVersion: "dcc.ward-cove.pilot-overrides.v1.3",
    overriddenInventoryIds: Object.keys(WARD_COVE_PILOT_INVENTORY_OVERRIDES_V1_3),
    recordedSchemaGaps: RECORDED_WARD_COVE_SCHEMA_GAPS_V1_3,
  };
}
