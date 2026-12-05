"use client";

import React, { useMemo, useState } from "react";
import {
  DEFAULT_WARD_COVE_SAFETY_BUFFER_MINUTES,
  WARD_COVE_SAFETY_BUFFER_CONFIG_SOURCE,
  evaluateWardCoveTourAcrossScenarios,
  type CheckTourFitResult,
  type WardCoveInventoryItemSlice,
  type WardCoveQueueScenario,
  type WardCoveSailingSlice,
  type WardCoveTourFitStatus,
} from "@/lib/dcc/alaska/wardCoveTourFitCore";

export interface WardCoveTourFitSectionProps {
  inventorySlices: WardCoveInventoryItemSlice[];
  sailingPresets: WardCoveSailingSlice[];
  initialShipArrival?: string;
  initialAllAboard?: string;
  defaultDrawerOpen?: boolean;
}

const STATUS_STYLES: Record<
  WardCoveTourFitStatus,
  { badge: string; panel: string; label: string; shortButtonLabel: string }
> = {
  FIT: {
    badge: "border-emerald-400/50 bg-emerald-500/15 text-emerald-200",
    panel: "border-emerald-500/30 bg-slate-900/90",
    label: "Fits Window (Calculated)",
    shortButtonLabel: "Fits",
  },
  TIGHT: {
    badge: "border-amber-400/50 bg-amber-500/15 text-amber-200",
    panel: "border-amber-500/30 bg-slate-900/90",
    label: "Tight Margin (Calculated)",
    shortButtonLabel: "Tight",
  },
  CONDITIONAL: {
    badge: "border-cyan-400/50 bg-cyan-500/15 text-cyan-200",
    panel: "border-cyan-500/30 bg-slate-900/90",
    label: "Conditional Fit (Calculated)",
    shortButtonLabel: "Conditional",
  },
  INELIGIBLE: {
    badge: "border-rose-400/50 bg-rose-500/15 text-rose-200",
    panel: "border-rose-500/30 bg-slate-950/90",
    label: "Doesn’t Fit Safely (Calculated)",
    shortButtonLabel: "Doesn’t fit",
  },
  UNSUPPORTED_BY_CURRENT_DATA: {
    badge: "border-slate-500/50 bg-slate-800/80 text-slate-200",
    panel: "border-slate-700/70 bg-slate-950/90",
    label: "Can’t Calculate From Current Data",
    shortButtonLabel: "Not enough data",
  },
};

const CONFIDENCE_STYLES: Record<"HIGH" | "MEDIUM" | "LOW", string> = {
  HIGH: "border-emerald-500/40 bg-emerald-950/50 text-emerald-200",
  MEDIUM: "border-cyan-500/40 bg-cyan-950/50 text-cyan-200",
  LOW: "border-amber-500/40 bg-amber-950/50 text-amber-200",
};

const SOURCE_KIND_LABELS: Record<string, string> = {
  CATALOG_STRUCTURED_FIELD: "Catalog field",
  OFFICIAL_PORT_OR_OPERATOR_CLAIM: "Official port/operator rule",
  PILOT_OVERRIDE_FROM_CATALOG_TEXT: "Verified catalog text",
  PORT_CLOCK_LEDGER_DERIVED: "Port-clock estimate",
  USER_OR_SCENARIO_INPUT: "Scenario input",
  MODELED_OPERATIONAL_ASSUMPTION: "Modeled assumption",
  MODELED_PEAK_SURGE_ASSUMPTION: "Modeled peak queue",
};

const HUMAN_MISSING_FIELD_LABELS: Record<string, string> = {
  berth_assignment: "confirmed Ketchikan dock assignment (Ward Cove vs. Downtown)",
  ward_cove_berth_scope_mismatch: "Ward Cove dock assignment (this sailing uses Downtown Berths 1–4)",
  ship_arrival_time: "ship arrival time",
  all_aboard_or_departure_time: "ship departure or all-aboard time",
  valid_same_day_port_window: "same-day arrival and departure window",
  inventory_record: "catalog excursion record",
  quarantined_inventory: "active tour status",
  duration_minutes: "tour duration",
  scheduled_start_time: "published tour start times",
  valid_departure_time: "valid tour start time",
  catalog_supported_departure_time: "listed departure time for this tour",
  pickup_zone: "confirmed Ward Cove vs. downtown pickup point",
  dropoff_zone: "confirmed return drop-off point",
  check_in_cutoff_minutes: "operator check-in lead time",
};

function formatSignedMinutes(value: number | null): string {
  if (value === null) return "—";
  return value >= 0 ? `+${value}m` : `${value}m`;
}

function describeMissingFieldsPlainly(missingFields: string[]): string[] {
  return missingFields.map(
    (field) => HUMAN_MISSING_FIELD_LABELS[field] || field.replace(/_/g, " "),
  );
}

function joinNaturalOr(items: string[]): string {
  if (items.length === 0) return "required timing details";
  if (items.length === 1) return items[0];
  if (items.length === 2) return `${items[0]} or ${items[1]}`;
  return `${items.slice(0, -1).join(", ")}, or ${items[items.length - 1]}`;
}

function buildPlainUnsupportedExplanation(result: CheckTourFitResult): string {
  if (result.missing_fields.includes("ward_cove_berth_scope_mismatch")) {
    return "This sailing is assigned to Downtown Ketchikan (Berths 1–4), where you step directly downtown without riding the Ward Cove shuttle.";
  }
  if (result.missing_fields.includes("berth_assignment")) {
    return "DCC’s port-clock record for this sailing doesn’t confirm whether the ship docks at The Mill at Ward Cove or Downtown Berths 1–4 yet. Select Ward Cove above only if your cruise documents confirm Ward Cove.";
  }
  const readableMissing = describeMissingFieldsPlainly(result.missing_fields);
  return `DCC doesn’t have ${joinNaturalOr(readableMissing)} verified on file for this tour yet, so we won’t guess whether it fits your ship window. Confirm exact pickup location, start time, and return drop-off directly with the operator before booking.`;
}

export default function WardCoveTourFitSection({
  inventorySlices,
  sailingPresets,
  initialShipArrival,
  initialAllAboard,
  defaultDrawerOpen = false,
}: WardCoveTourFitSectionProps) {
  const defaultPreset =
    sailingPresets.find((s) => s.berth_zone === "WARD_COVE") ||
    sailingPresets[0];

  const [selectedPresetId, setSelectedPresetId] = useState<string>(
    defaultPreset?.sailing_id || "custom",
  );
  const [berthZone, setBerthZone] = useState<
    "WARD_COVE" | "DOWNTOWN_BERTHS_1_4" | "UNKNOWN"
  >(defaultPreset?.berth_zone || "WARD_COVE");
  const [arrivalTime, setArrivalTime] = useState<string>(
    initialShipArrival || defaultPreset?.arrival_time || "07:00",
  );
  const [departureTime, setDepartureTime] = useState<string>(
    defaultPreset?.departure_time || "13:15",
  );
  const [allAboardTime, setAllAboardTime] = useState<string>(
    initialAllAboard ||
      defaultPreset?.published_all_aboard_time ||
      defaultPreset?.modeled_all_aboard_time ||
      "12:45",
  );
  const [customCutoffEdited, setCustomCutoffEdited] = useState<boolean>(
    Boolean(initialAllAboard),
  );

  const defaultTour =
    inventorySlices.find((item) => item.inventory_id === "6459PRTKTNMISTY") ||
    inventorySlices[0];

  const [selectedInventoryId, setSelectedInventoryId] = useState<string>(
    defaultTour?.inventory_id || "",
  );

  const selectedInventory = useMemo(
    () =>
      inventorySlices.find((i) => i.inventory_id === selectedInventoryId) ||
      null,
    [inventorySlices, selectedInventoryId],
  );

  const [selectedTourStart, setSelectedTourStart] = useState<string>(() => {
    if (defaultTour?.inventory_id === "6459PRTKTNMISTY") return "09:15";
    return defaultTour?.scheduled_start_times?.[0] || "";
  });

  const [activeQueueView, setActiveQueueView] =
    useState<WardCoveQueueScenario>("normal");
  const [drawerOpen, setDrawerOpen] = useState<boolean>(defaultDrawerOpen);

  const handlePresetChange = (nextId: string) => {
    setSelectedPresetId(nextId);
    setCustomCutoffEdited(false);
    const preset = sailingPresets.find((p) => p.sailing_id === nextId);
    if (!preset) return;
    setBerthZone(preset.berth_zone);
    if (preset.arrival_time) setArrivalTime(preset.arrival_time);
    if (preset.departure_time) setDepartureTime(preset.departure_time);
    if (preset.published_all_aboard_time) {
      setAllAboardTime(preset.published_all_aboard_time);
    } else if (preset.modeled_all_aboard_time) {
      setAllAboardTime(preset.modeled_all_aboard_time);
    }
  };

  const handleInventoryChange = (nextInventoryId: string) => {
    setSelectedInventoryId(nextInventoryId);
    const nextItem = inventorySlices.find(
      (i) => i.inventory_id === nextInventoryId,
    );
    if (!nextItem) {
      setSelectedTourStart("");
      return;
    }
    const preferred =
      nextItem.scheduled_start_times.find((t) => t === "09:15" || t === "08:30") ||
      nextItem.scheduled_start_times[0] ||
      "";
    setSelectedTourStart(preferred);
  };

  const dualEvaluation = useMemo(() => {
    const activePreset = sailingPresets.find(
      (p) => p.sailing_id === selectedPresetId,
    );
    const hasVerifiedPresetCutoff =
      !customCutoffEdited &&
      Boolean(activePreset?.published_all_aboard_time) &&
      Boolean(activePreset?.published_all_aboard_source) &&
      allAboardTime === activePreset?.published_all_aboard_time;

    return evaluateWardCoveTourAcrossScenarios({
      inventory_id: selectedInventoryId,
      departure_time: selectedTourStart || null,
      safety_buffer_minutes: DEFAULT_WARD_COVE_SAFETY_BUFFER_MINUTES,
      inventory_record: selectedInventory,
      sailing: {
        sailing_id: selectedPresetId,
        ship_name: activePreset?.ship_name || "Custom Ward Cove Sailing",
        call_date: activePreset?.call_date || null,
        berth_zone: berthZone,
        berth_source:
          activePreset?.berth_source || "Traveler-selected berth context",
        arrival_time: arrivalTime,
        departure_time: departureTime || null,
        source_provided_all_aboard_time: hasVerifiedPresetCutoff
          ? allAboardTime
          : null,
        source_provided_all_aboard_source: hasVerifiedPresetCutoff
          ? activePreset?.published_all_aboard_source
          : null,
        derived_all_aboard_time: !hasVerifiedPresetCutoff ? allAboardTime : null,
        derived_all_aboard_rule: !hasVerifiedPresetCutoff
          ? customCutoffEdited
            ? "traveler-entered unsourced cutoff (reclassified to DERIVED_ESTIMATE)"
            : activePreset?.modeled_rule || "port-clock modeled estimate"
          : null,
      },
    });
  }, [
    selectedPresetId,
    sailingPresets,
    selectedInventoryId,
    selectedTourStart,
    selectedInventory,
    berthZone,
    arrivalTime,
    departureTime,
    allAboardTime,
    customCutoffEdited,
  ]);

  const activeResult =
    activeQueueView === "peak" ? dualEvaluation.peak : dualEvaluation.normal;
  const activeStyle = STATUS_STYLES[activeResult.status];
  const overallStyle = STATUS_STYLES[dualEvaluation.overall_status];
  const isUnsupported = activeResult.status === "UNSUPPORTED_BY_CURRENT_DATA";

  return (
    <section
      id="ward-cove-tour-fit"
      data-dcc-ward-cove-slice="v1.3"
      data-dcc-calculation-label="Calculated"
      className="max-w-6xl mx-auto px-4 sm:px-6 pt-6 overflow-x-clip"
    >
      <div className={`rounded-2xl border p-4 sm:p-6 shadow-lg overflow-hidden ${activeStyle.panel}`}>
        <div className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-3">
          <div className="space-y-1.5 max-w-3xl min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <span className="rounded-full border border-cyan-400/40 bg-cyan-950/50 px-2.5 py-0.5 text-[11px] font-bold uppercase tracking-wider text-cyan-200">
                Calculated · Not Live or Guaranteed
              </span>
              <span className="text-[11px] sm:text-xs font-semibold uppercase tracking-wider text-slate-400">
                The Mill at Ward Cove Timing Check
              </span>
            </div>
            <h2 className="text-lg sm:text-xl font-bold leading-snug text-white">
              Docking at Ward Cove? Check calculated excursion &amp; shuttle fit
            </h2>
            <p className="text-xs sm:text-sm leading-relaxed text-slate-300">
              Ships at The Mill at Ward Cove (~6–7 miles north of downtown Ketchikan) rely on complimentary shuttles to Berth IV plus a 15-minute walk for Berth 2 meetings unless an operator dispatches directly from Ward Cove.
            </p>
          </div>

          <div className="flex flex-wrap sm:flex-col items-start sm:items-end gap-1.5 min-w-0">
            <span
              data-dcc-overall-status={dualEvaluation.overall_status}
              className={`rounded-xl border px-3 py-1.5 text-xs font-bold ${overallStyle.badge}`}
            >
              Overall: {overallStyle.label}
            </span>
            {activeResult.all_aboard_basis ? (
              <span
                data-dcc-all-aboard-basis={activeResult.all_aboard_basis}
                className={`rounded-lg border px-2.5 py-1 text-[11px] font-semibold ${
                  activeResult.all_aboard_basis === "SOURCE_PROVIDED"
                    ? "border-emerald-500/40 bg-emerald-950/40 text-emerald-200"
                    : "border-amber-500/40 bg-amber-950/40 text-amber-200"
                }`}
              >
                {activeResult.all_aboard_basis === "SOURCE_PROVIDED"
                  ? `Confirmed all-aboard: ${activeResult.all_aboard_time}`
                  : `Estimated all-aboard: ${activeResult.all_aboard_time} (departure-based)`}
              </span>
            ) : null}
          </div>
        </div>

        {/* Prominent Plain-Language Estimated Cutoff Callout */}
        {activeResult.all_aboard_basis === "DERIVED_ESTIMATE" ? (
          <div
            data-dcc-estimated-cutoff-banner="true"
            className="mt-4 rounded-xl border border-amber-500/35 bg-amber-950/35 px-3.5 py-2.5 text-xs leading-relaxed text-amber-100"
          >
            <strong className="text-amber-200">Estimated all-aboard cutoff — not confirmed from your cruise line:</strong>{" "}
            This calculation uses a departure-based all-aboard estimate (
            <strong>{activeResult.all_aboard_time}</strong>
            {activeResult.ship_departure_time
              ? ` from scheduled ${activeResult.ship_departure_time} departure`
              : ""}
            ). DCC is not confirming your ship’s actual gangway cutoff—always verify the official all-aboard time in your cruise line’s daily program.
          </div>
        ) : null}

        {/* Inputs Row */}
        <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          <label className="space-y-1 text-xs min-w-0">
            <span className="font-semibold text-slate-300">Sailing Preset</span>
            <select
              value={selectedPresetId}
              onChange={(e) => handlePresetChange(e.target.value)}
              className="w-full min-w-0 rounded-xl border border-slate-700 bg-slate-950 px-3 py-2.5 text-xs text-white"
            >
              {sailingPresets.map((p) => (
                <option key={p.sailing_id} value={p.sailing_id}>
                  {p.ship_name} ({p.call_date} · {p.arrival_time || "?"}–{p.departure_time || "?"})
                </option>
              ))}
            </select>
          </label>

          <label className="space-y-1 text-xs min-w-0">
            <span className="font-semibold text-slate-300">Ketchikan Berth Assignment</span>
            <select
              value={berthZone}
              onChange={(e) =>
                setBerthZone(
                  e.target.value as "WARD_COVE" | "DOWNTOWN_BERTHS_1_4" | "UNKNOWN",
                )
              }
              className="w-full min-w-0 rounded-xl border border-slate-700 bg-slate-950 px-3 py-2.5 text-xs text-white"
            >
              <option value="WARD_COVE">The Mill at Ward Cove</option>
              <option value="UNKNOWN">Unconfirmed / Not Yet Listed</option>
              <option value="DOWNTOWN_BERTHS_1_4">Downtown Berths 1–4</option>
            </select>
          </label>

          <div className="grid grid-cols-2 gap-2 text-xs sm:col-span-2 lg:col-span-1 min-w-0">
            <label className="space-y-1 min-w-0">
              <span className="font-semibold text-slate-300">Ship Arrival</span>
              <input
                type="time"
                value={arrivalTime}
                onChange={(e) => setArrivalTime(e.target.value)}
                className="w-full min-w-0 rounded-xl border border-slate-700 bg-slate-950 px-2.5 py-2.5 text-xs text-white"
              />
            </label>
            <label className="space-y-1 min-w-0">
              <span className="font-semibold text-slate-300">Est. All-Aboard</span>
              <input
                type="time"
                value={allAboardTime}
                onChange={(e) => {
                  setAllAboardTime(e.target.value);
                  setCustomCutoffEdited(true);
                }}
                className="w-full min-w-0 rounded-xl border border-slate-700 bg-slate-950 px-2.5 py-2.5 text-xs text-white"
              />
            </label>
          </div>
        </div>

        {/* Inventory & Departure Row */}
        <div className="mt-3 grid gap-3 sm:grid-cols-12">
          <label className="sm:col-span-6 space-y-1 text-xs min-w-0">
            <span className="font-semibold text-slate-300">Ketchikan Excursion</span>
            <select
              value={selectedInventoryId}
              onChange={(e) => handleInventoryChange(e.target.value)}
              className="w-full min-w-0 rounded-xl border border-slate-700 bg-slate-950 px-3 py-2.5 text-xs text-white"
            >
              {inventorySlices.map((item) => (
                <option key={item.inventory_id} value={item.inventory_id}>
                  {item.title} ({item.duration_minutes ? `${item.duration_minutes}m` : "duration unlisted"} · {item.inventory_id})
                </option>
              ))}
            </select>
          </label>

          <label className="sm:col-span-3 space-y-1 text-xs min-w-0">
            <span className="font-semibold text-slate-300">Tour Start Time</span>
            {selectedInventory && selectedInventory.scheduled_start_times.length > 0 ? (
              <select
                value={selectedTourStart}
                onChange={(e) => setSelectedTourStart(e.target.value)}
                className="w-full min-w-0 rounded-xl border border-slate-700 bg-slate-950 px-3 py-2.5 text-xs text-white"
              >
                {selectedInventory.scheduled_start_times.map((st) => (
                  <option key={st} value={st}>
                    {st}
                  </option>
                ))}
              </select>
            ) : (
              <div className="rounded-xl border border-slate-800 bg-slate-950/70 px-3 py-2.5 text-xs text-slate-400">
                Start times not listed
              </div>
            )}
          </label>

          <div className="sm:col-span-3 space-y-1 text-xs min-w-0">
            <span className="font-semibold text-slate-300">Shuttle Queue Scenario</span>
            <div className="grid grid-cols-2 gap-1.5">
              {(["normal", "peak"] as const).map((mode) => {
                const scenarioRes =
                  mode === "peak" ? dualEvaluation.peak : dualEvaluation.normal;
                const isSelected = activeQueueView === mode;
                const btnLabel = STATUS_STYLES[scenarioRes.status].shortButtonLabel;
                return (
                  <button
                    key={mode}
                    type="button"
                    onClick={() => setActiveQueueView(mode)}
                    className={`min-w-0 rounded-xl border px-2 py-2 text-[11px] font-bold transition ${
                      isSelected
                        ? "border-cyan-400 bg-cyan-500/20 text-white"
                        : "border-slate-700 bg-slate-950 text-slate-400 hover:text-slate-200"
                    }`}
                  >
                    <span className="block text-[10px] uppercase tracking-wider opacity-80 truncate">
                      {mode === "normal" ? "Normal Queue" : "Peak (2-Ship)"}
                    </span>
                    <span className="block truncate">{btnLabel}</span>
                  </button>
                );
              })}
            </div>
          </div>
        </div>

        {/* Summary & Dual Margins */}
        <div className="mt-4 rounded-xl border border-white/10 bg-black/30 p-3.5 sm:p-4 overflow-hidden">
          <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-3">
            <div className="space-y-1.5 max-w-2xl min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <span
                  data-dcc-scenario-status={activeResult.status}
                  className={`rounded-lg border px-2.5 py-0.5 text-xs font-bold ${activeStyle.badge}`}
                >
                  {isUnsupported
                    ? "Can’t calculate fit from current data"
                    : `${activeQueueView === "normal" ? "Normal queues" : "Peak 2-ship queues"}: ${activeStyle.label}`}
                </span>
                {dualEvaluation.peak_only_failure ? (
                  <span className="rounded-lg border border-cyan-400/40 bg-cyan-950/50 px-2.5 py-0.5 text-[11px] font-semibold text-cyan-200">
                    Fits/Tight in Normal · Fails Only Under Peak Queues
                  </span>
                ) : null}
              </div>

              {isUnsupported ? (
                <p
                  data-dcc-plain-unsupported-message="true"
                  className="text-xs sm:text-sm leading-relaxed text-slate-200"
                >
                  {buildPlainUnsupportedExplanation(activeResult)}
                </p>
              ) : (
                <p className="text-xs sm:text-sm leading-relaxed text-slate-200">
                  {activeResult.summary}
                </p>
              )}
            </div>

            {!isUnsupported ? (
              <div className="grid grid-cols-2 sm:flex sm:flex-wrap gap-2.5 shrink-0 min-w-0">
                <div className="min-w-0 rounded-xl border border-slate-800 bg-slate-950/80 px-3 py-2 sm:text-right">
                  <div className="text-[10px] uppercase tracking-wider text-slate-400">
                    Before Est. All-Aboard
                  </div>
                  <div
                    data-dcc-minutes-before-all-aboard={String(
                      activeResult.minutes_before_all_aboard ?? "null",
                    )}
                    className="text-base font-black text-white"
                  >
                    {formatSignedMinutes(activeResult.minutes_before_all_aboard)}
                  </div>
                </div>
                <div className="min-w-0 rounded-xl border border-slate-800 bg-slate-950/80 px-3 py-2 sm:text-right">
                  <div className="text-[10px] uppercase tracking-wider text-slate-400">
                    Beyond {activeResult.safety_buffer_minutes}m Buffer
                  </div>
                  <div
                    data-dcc-minutes-beyond-safety-buffer={String(
                      activeResult.minutes_beyond_safety_buffer ?? "null",
                    )}
                    className={`text-base font-black ${
                      activeResult.minutes_beyond_safety_buffer === null
                        ? "text-slate-400"
                        : activeResult.minutes_beyond_safety_buffer >= 0
                          ? "text-emerald-300"
                          : "text-rose-300"
                    }`}
                  >
                    {formatSignedMinutes(activeResult.minutes_beyond_safety_buffer)}
                  </div>
                </div>
              </div>
            ) : null}
          </div>

          {/* Compact Expandable Timing Math & Assumptions Drawer */}
          <div className="mt-3 border-t border-white/10 pt-3 min-w-0">
            <button
              type="button"
              aria-expanded={drawerOpen}
              onClick={() => setDrawerOpen((prev) => !prev)}
              className="flex w-full items-center justify-between gap-2 text-left text-xs font-bold text-cyan-300 hover:text-cyan-200 transition py-1"
            >
              <span className="min-w-0">
                {drawerOpen ? "▾ Hide" : "▸ View"}{" "}
                {isUnsupported
                  ? "what information is missing & provenance details"
                  : `calculated timing math, both margins & assumptions (${activeResult.timing_ledger.length} steps)`}
              </span>
              <span className="hidden sm:inline text-[11px] font-normal text-slate-400 shrink-0">
                Engine {activeResult.engine_version}
              </span>
            </button>

            {drawerOpen ? (
              <div
                data-dcc-assumptions-drawer="open"
                className="mt-3 space-y-3 text-xs text-slate-300 min-w-0 pb-6 sm:pb-1"
              >
                {/* Explicit Dual Margin & Provenance Breakdown inside the Drawer */}
                <div
                  data-dcc-drawer-margins="true"
                  className="grid gap-2.5 sm:grid-cols-2 rounded-xl border border-slate-800 bg-slate-950/80 p-3 min-w-0"
                >
                  <div className="min-w-0 [overflow-wrap:anywhere]">
                    <div className="flex items-baseline justify-between gap-2 text-[11px] font-bold text-white">
                      <span className="min-w-0">
                        1. Time before est. all-aboard (<code className="break-all text-[10px]">minutes_before_all_aboard</code>)
                      </span>
                      <span className="text-cyan-300 shrink-0 text-sm font-black">
                        {formatSignedMinutes(activeResult.minutes_before_all_aboard)}
                      </span>
                    </div>
                    <p className="mt-1 text-[11px] leading-relaxed text-slate-400">
                      Formula: all-aboard cutoff ({activeResult.all_aboard_time || "—"} ·{" "}
                      <code className="break-all text-[10px]">{activeResult.all_aboard_basis || "N/A"}</code>) minus estimated Ward Cove gangway return (
                      {activeResult.estimated_ward_cove_gangway_return_time || "—"}).
                    </p>
                    {activeResult.all_aboard_source_ref ? (
                      <p className="mt-0.5 text-[10px] text-slate-500">
                        Cutoff provenance: {activeResult.all_aboard_source_ref}
                      </p>
                    ) : null}
                  </div>
                  <div className="min-w-0 [overflow-wrap:anywhere]">
                    <div className="flex items-baseline justify-between gap-2 text-[11px] font-bold text-white">
                      <span className="min-w-0">
                        2. Margin beyond safety buffer (<code className="break-all text-[10px]">minutes_beyond_safety_buffer</code>)
                      </span>
                      <span
                        className={`shrink-0 text-sm font-black ${
                          activeResult.minutes_beyond_safety_buffer !== null &&
                          activeResult.minutes_beyond_safety_buffer < 0
                            ? "text-rose-300"
                            : "text-emerald-300"
                        }`}
                      >
                        {formatSignedMinutes(activeResult.minutes_beyond_safety_buffer)}
                      </span>
                    </div>
                    <p className="mt-1 text-[11px] leading-relaxed text-slate-400">
                      Formula: <code className="break-all text-[10px]">minutes_before_all_aboard</code> (
                      {formatSignedMinutes(activeResult.minutes_before_all_aboard)}) minus{" "}
                      <code>{activeResult.safety_buffer_minutes}m</code> post-transit safety buffer.
                    </p>
                    <p className="mt-0.5 text-[10px] text-slate-500">
                      Configured in: <code className="break-all">{WARD_COVE_SAFETY_BUFFER_CONFIG_SOURCE}</code>
                    </p>
                  </div>
                </div>

                {activeResult.missing_fields.length > 0 ? (
                  <div className="rounded-xl border border-amber-500/35 bg-amber-950/30 p-3 space-y-1.5 min-w-0 [overflow-wrap:anywhere]">
                    <div className="font-bold text-amber-200">
                      Why DCC won’t guess this tour’s fit yet:
                    </div>
                    <ul className="list-disc pl-4 space-y-1 text-slate-200">
                      {describeMissingFieldsPlainly(activeResult.missing_fields).map(
                        (item) => (
                          <li key={item}>Missing {item}</li>
                        ),
                      )}
                    </ul>
                    <p className="text-[10px] text-slate-400 pt-1">
                      Diagnostic status: <code className="break-all">UNSUPPORTED_BY_CURRENT_DATA</code> · Fields:{" "}
                      <code className="break-all">{activeResult.missing_fields.join(", ")}</code>
                    </p>
                  </div>
                ) : null}

                {activeResult.conditions_required.length > 0 ? (
                  <div className="rounded-xl border border-cyan-500/35 bg-cyan-950/30 p-3 min-w-0 [overflow-wrap:anywhere]">
                    <div className="font-bold text-cyan-200">
                      Conditions Required for Eligibility:
                    </div>
                    <ul className="mt-1 list-disc pl-4 space-y-1">
                      {activeResult.conditions_required.map((cond) => (
                        <li key={cond}>{cond}</li>
                      ))}
                    </ul>
                  </div>
                ) : null}

                {activeResult.timing_ledger.length > 0 ? (
                  <>
                    {/* Mobile stacked cards (<640px) — zero horizontal overflow */}
                    <div className="space-y-2 sm:hidden min-w-0">
                      {activeResult.timing_ledger.map((step) => (
                        <div
                          key={step.step_id}
                          className="rounded-xl border border-slate-800 bg-slate-950/70 p-3 space-y-1.5 min-w-0 [overflow-wrap:anywhere]"
                        >
                          <div className="flex items-start justify-between gap-2 min-w-0">
                            <span className="font-semibold text-slate-100 leading-snug min-w-0">
                              {step.label}
                            </span>
                            <span className="font-bold text-white shrink-0">
                              {step.minutes}m
                            </span>
                          </div>
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span className="font-mono text-[11px] text-cyan-200">
                              {step.clock_window || "—"}
                            </span>
                            <span
                              className={`rounded border px-1.5 py-0.5 text-[10px] font-bold ${CONFIDENCE_STYLES[step.confidence]}`}
                            >
                              {step.confidence} · {SOURCE_KIND_LABELS[step.source_kind] || step.source_kind}
                            </span>
                          </div>
                          <p className="text-[11px] leading-relaxed text-slate-400">
                            {step.assumption}
                          </p>
                          <p className="text-[10px] text-slate-500">
                            Source: {step.source_ref}
                          </p>
                        </div>
                      ))}
                    </div>

                    {/* Tablet/Desktop table (>=640px) */}
                    <div className="hidden sm:block overflow-x-auto rounded-xl border border-slate-800">
                      <table className="w-full text-left border-collapse">
                        <thead>
                          <tr className="border-b border-slate-800 bg-slate-950/90 text-[11px] uppercase tracking-wider text-slate-400">
                            <th className="px-3 py-2">Step</th>
                            <th className="px-3 py-2">Clock</th>
                            <th className="px-3 py-2">Minutes</th>
                            <th className="px-3 py-2">Confidence</th>
                            <th className="px-3 py-2">Source &amp; Assumption</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-800/80 bg-slate-950/50">
                          {activeResult.timing_ledger.map((step) => (
                            <tr key={step.step_id}>
                              <td className="px-3 py-2 font-medium text-slate-200">
                                {step.label}
                              </td>
                              <td className="px-3 py-2 whitespace-nowrap font-mono text-[11px] text-cyan-200">
                                {step.clock_window || "—"}
                              </td>
                              <td className="px-3 py-2 whitespace-nowrap font-bold text-white">
                                {step.minutes}m
                              </td>
                              <td className="px-3 py-2 whitespace-nowrap">
                                <span
                                  className={`rounded border px-1.5 py-0.5 text-[10px] font-bold ${CONFIDENCE_STYLES[step.confidence]}`}
                                >
                                  {step.confidence} · {step.source_kind}
                                </span>
                              </td>
                              <td className="px-3 py-2 text-[11px] text-slate-400 [overflow-wrap:anywhere]">
                                <div>{step.assumption}</div>
                                <div className="text-[10px] text-slate-500 mt-0.5">
                                  Source: {step.source_ref}
                                </div>
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </>
                ) : null}

                {activeResult.assumptions.length > 0 ? (
                  <div className="rounded-xl border border-slate-800 bg-slate-950/60 p-3 min-w-0 [overflow-wrap:anywhere]">
                    <div className="font-bold text-slate-200">
                      Active Timing &amp; Margin Assumptions:
                    </div>
                    <ul className="mt-1 list-disc pl-4 space-y-1 text-[11px] leading-relaxed text-slate-400">
                      {activeResult.assumptions.map((assumption) => (
                        <li key={assumption}>{assumption}</li>
                      ))}
                    </ul>
                  </div>
                ) : null}

                <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-1.5 text-[11px] text-slate-400 pt-1 min-w-0 [overflow-wrap:anywhere]">
                  <span>
                    All figures are <strong>Calculated</strong> planning models—not live bus GPS, live seat availability, or a cruise-line return guarantee.
                  </span>
                  {activeResult.used_pilot_override ? (
                    <span className="text-[10px] text-slate-500">
                      Override map: <code className="break-all">{activeResult.override_schema_version}</code> (keyed by <code className="break-all">{activeResult.inventory_id}</code>)
                    </span>
                  ) : null}
                </div>
              </div>
            ) : null}
          </div>
        </div>
      </div>
    </section>
  );
}
