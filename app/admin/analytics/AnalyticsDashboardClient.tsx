"use client";

import { useState, useTransition } from "react";
import type { NetworkAndTripAnalyticsReport } from "@/lib/dcc/analytics/reporting";

const WINDOW_OPTIONS = ["24h", "7d", "28d"] as const;

const CONTENT_FAMILY_OPTIONS = [
  { value: "all", label: "All Content & Journey Families" },
  { value: "cruise_sailing", label: "Cruise Sailings & Port Plans" },
  { value: "hosted_group", label: "Hosted Group Cruises" },
  { value: "uncruise", label: "UnCruise / Expedition Voyages" },
  { value: "independent_alaska_ferry", label: "Independent Alaska (Ferry & Air)" },
  { value: "alaska_rv", label: "Alaska RV Planning" },
  { value: "fishing_lodges", label: "SE Alaska Fishing Lodges" },
  { value: "weekend_in_juneau", label: "Weekend in Juneau Stay Guide" },
  { value: "flightseeing", label: "Juneau Flightseeing (JFD)" },
  { value: "new_orleans_swamp", label: "New Orleans & Swamp Discovery" },
  { value: "operating_mor", label: "Direct Operating MoR (GoSno / PARR / Feastly)" },
  { value: "general_discovery", label: "General Discovery" },
] as const;

function renderMetricOrUnavailable(
  val: number | "unavailable" | "excluded" | "not_applicable" | null | undefined,
  opts?: { currency?: boolean },
) {
  if (val === "unavailable" || val === null || val === undefined) {
    return (
      <span className="inline-flex items-center rounded-md border border-amber-400/40 bg-amber-500/15 px-2 py-0.5 text-xs font-semibold text-amber-200">
        Unavailable
      </span>
    );
  }
  if (val === "excluded") {
    return (
      <span className="inline-flex items-center rounded-md border border-zinc-600 bg-zinc-800 px-2 py-0.5 text-xs text-zinc-400">
        Excluded
      </span>
    );
  }
  if (val === "not_applicable") {
    return <span className="text-xs text-zinc-500">N/A</span>;
  }
  if (opts?.currency) {
    return `$${val.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
  }
  return val.toLocaleString();
}

function tierBadge(tier: string, initialRolloutTarget?: boolean) {
  switch (tier) {
    case "v2_end_to_end":
      return (
        <span className="rounded-md border border-emerald-400/40 bg-emerald-500/15 px-2 py-0.5 text-xs font-semibold text-emerald-200">
          {initialRolloutTarget ? "Priority v2 E2E" : "v2 End-to-End"}
        </span>
      );
    case "v2_server_adapter":
      return (
        <span className="rounded-md border border-sky-400/40 bg-sky-500/15 px-2 py-0.5 text-xs font-semibold text-sky-200">
          Server Adapter Only
        </span>
      );
    case "supplemental_manifest":
      return (
        <span className="rounded-md border border-violet-400/40 bg-violet-500/15 px-2 py-0.5 text-xs font-semibold text-violet-200">
          Supplemental Registry
        </span>
      );
    case "uninstrumented_unavailable":
      return (
        <span className="rounded-md border border-amber-400/40 bg-amber-500/15 px-2 py-0.5 text-xs font-semibold text-amber-200">
          Registered Only (Unwired)
        </span>
      );
    case "retired_or_redirected":
      return (
        <span className="rounded-md border border-zinc-500/40 bg-zinc-800/80 px-2 py-0.5 text-xs text-zinc-400">
          Retired
        </span>
      );
    case "excluded_external":
      return (
        <span className="rounded-md border border-orange-400/40 bg-orange-500/15 px-2 py-0.5 text-xs text-orange-200">
          Contained External
        </span>
      );
    default:
      return (
        <span className="rounded-md border border-zinc-600 bg-zinc-800 px-2 py-0.5 text-xs text-zinc-400">
          Excluded Community
        </span>
      );
  }
}

function collectionRuntimeBadge(
  state: string | undefined,
  qaCount: number,
  lastRealAt?: string | null,
) {
  switch (state) {
    case "collecting_real_traffic":
      return (
        <div>
          <span className="inline-flex rounded-md border border-emerald-400/50 bg-emerald-500/20 px-2 py-0.5 text-[11px] font-bold text-emerald-200">
            Collecting Pageview Beacons
          </span>
          {lastRealAt && (
            <div className="mt-0.5 text-[10px] text-zinc-400">
              Last: {lastRealAt.slice(0, 19)}Z
            </div>
          )}
        </div>
      );
    case "synthetic_verification_only":
      return (
        <div>
          <span className="inline-flex rounded-md border border-sky-400/50 bg-sky-500/20 px-2 py-0.5 text-[11px] font-bold text-sky-200">
            Synthetic Verification Only
          </span>
          <div className="mt-0.5 text-[10px] text-sky-300/80">
            {qaCount} synthetic probe{qaCount === 1 ? "" : "s"} · 0 real
          </div>
        </div>
      );
    case "wired_awaiting_traffic":
      return (
        <div>
          <span className="inline-flex rounded-md border border-zinc-500/50 bg-zinc-800 px-2 py-0.5 text-[11px] font-semibold text-zinc-300">
            Wired — 0 Events Yet
          </span>
          <div className="mt-0.5 text-[10px] text-zinc-500">Code ready; awaiting traffic</div>
        </div>
      );
    case "handoff_adapter_only":
      return (
        <div>
          <span className="inline-flex rounded-md border border-indigo-400/40 bg-indigo-500/15 px-2 py-0.5 text-[11px] font-semibold text-indigo-200">
            Handoff Adapter Only
          </span>
          <div className="mt-0.5 text-[10px] text-zinc-500">No client pageview SDK</div>
        </div>
      );
    case "registered_only_not_collecting":
      return (
        <div>
          <span className="inline-flex rounded-md border border-amber-400/40 bg-amber-500/15 px-2 py-0.5 text-[11px] font-semibold text-amber-200">
            Registered Only — Not Collecting
          </span>
          <div className="mt-0.5 text-[10px] text-zinc-500">Catalog entry; 0 collection</div>
        </div>
      );
    case "contained_or_retired":
      return (
        <span className="inline-flex rounded-md border border-zinc-600 bg-zinc-800/80 px-2 py-0.5 text-[11px] text-zinc-400">
          Contained / Retired
        </span>
      );
    default:
      return (
        <span className="inline-flex rounded-md border border-zinc-600 bg-zinc-800 px-2 py-0.5 text-[11px] text-zinc-400">
          Excluded by Contract
        </span>
      );
  }
}

function trackBadge(trackKey: string) {
  switch (trackKey) {
    case "clicks_and_intent":
      return (
        <span className="rounded border border-cyan-400/40 bg-cyan-500/15 px-1.5 py-0.5 text-[10px] font-semibold text-cyan-200">
          Clicks &amp; Intent
        </span>
      );
    case "card_impressions":
      return (
        <span className="rounded border border-slate-400/40 bg-slate-500/15 px-1.5 py-0.5 text-[10px] font-medium text-slate-300">
          Card Impression (Passive)
        </span>
      );
    case "saved_plan_changes":
      return (
        <span className="rounded border border-emerald-400/40 bg-emerald-500/15 px-1.5 py-0.5 text-[10px] font-semibold text-emerald-200">
          Saved Plan / Claim
        </span>
      );
    case "auto_hydration_or_noop":
      return (
        <span className="rounded border border-zinc-500/40 bg-zinc-800 px-1.5 py-0.5 text-[10px] font-medium text-zinc-400">
          Auto-Hydration / No-Op
        </span>
      );
    case "provider_handoffs":
      return (
        <span className="rounded border border-amber-400/40 bg-amber-500/15 px-1.5 py-0.5 text-[10px] font-semibold text-amber-200">
          Provider Handoff (Click)
        </span>
      );
    case "confirmed_bookings":
      return (
        <span className="rounded border border-indigo-400/40 bg-indigo-500/20 px-1.5 py-0.5 text-[10px] font-bold text-indigo-200">
          Confirmed Booking
        </span>
      );
    case "cancelled_or_refunded_outcomes":
      return (
        <span className="rounded border border-rose-400/40 bg-rose-500/15 px-1.5 py-0.5 text-[10px] font-semibold text-rose-200">
          Cancelled / Refunded
        </span>
      );
    default:
      return (
        <span className="rounded border border-white/15 bg-white/5 px-1.5 py-0.5 text-[10px] text-zinc-300">
          Pageview Context
        </span>
      );
  }
}

export default function AnalyticsDashboardClient({
  initialReport,
}: {
  initialReport: NetworkAndTripAnalyticsReport;
}) {
  const [report, setReport] = useState<NetworkAndTripAnalyticsReport>(initialReport);
  const [windowPreset, setWindowPreset] = useState<"24h" | "7d" | "28d">(
    initialReport.filters.windowPreset,
  );
  const [siteFilter, setSiteFilter] = useState<string>(initialReport.filters.siteId);
  const [familyFilter, setFamilyFilter] = useState<string>(initialReport.filters.contentFamily);
  const [envFilter, setEnvFilter] = useState<string>(initialReport.environment);
  const [customStartIso, setCustomStartIso] = useState<string>("");
  const [customEndIso, setCustomEndIso] = useState<string>("");
  const [isPending, startTransition] = useTransition();

  function refreshReport(next: {
    window?: "24h" | "7d" | "28d";
    site?: string;
    family?: string;
    env?: string;
    startIso?: string;
    endIso?: string;
    processPending?: boolean;
  }) {
    const w = next.window ?? windowPreset;
    const s = next.site ?? siteFilter;
    const f = next.family ?? familyFilter;
    const e = next.env ?? envFilter;
    const startVal = (next.startIso !== undefined ? next.startIso : customStartIso).trim();
    const endVal = (next.endIso !== undefined ? next.endIso : customEndIso).trim();

    startTransition(async () => {
      try {
        const qs = new URLSearchParams({
          window: w,
          site: s,
          family: f,
          env: e,
          ...(startVal ? { startIso: startVal } : {}),
          ...(endVal ? { endIso: endVal } : {}),
          ...(next.processPending ? { processPending: "1" } : {}),
        });
        const res = await fetch(`/api/admin/analytics/report?${qs.toString()}`, {
          cache: "no-store",
        });
        const data = (await res.json()) as NetworkAndTripAnalyticsReport;
        if (data && data.schemaVersion) {
          setReport(data);
        }
      } catch {
        // Keep current snapshot displayed if network request fails
      }
    });
  }

  function toggleRuntimeKillSwitch(nextActive: boolean) {
    startTransition(async () => {
      try {
        const res = await fetch("/api/admin/analytics/control", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            killSwitchActive: nextActive,
            actorNote: "admin_dashboard_toggle",
          }),
        });
        if (res.ok) {
          refreshReport({ processPending: false });
        }
      } catch {
        // ignore
      }
    });
  }

  const ts = report.trafficSummary;
  const tl = report.tripLifecycle;
  const th = report.telemetryHealth;
  const hyg = report.trafficHygieneAndExclusions;
  const fin = report.financialOutcomesSeparation;

  return (
    <main
      className="min-h-screen bg-zinc-950 px-6 py-8 text-white"
      data-testid="dcc-analytics-v2-dashboard"
    >
      <div className="mx-auto max-w-7xl space-y-8">
        {/* Header & Governance Metadata */}
        <header className="flex flex-col gap-4 rounded-2xl border border-white/10 bg-zinc-900/70 p-6 lg:flex-row lg:items-center lg:justify-between">
          <div>
            <div className="flex flex-wrap items-center gap-2 text-xs font-semibold uppercase tracking-wider text-indigo-300">
              <span>DCC Network &amp; Trip Lifecycle Analytics</span>
              <span>·</span>
              <code className="rounded bg-white/10 px-1.5 py-0.5 text-zinc-200">
                {report.metricDictionaryVersion}
              </code>
              <span>·</span>
              <span className="rounded bg-indigo-500/20 px-2 py-0.5 text-indigo-200">
                Env: {report.environment}
              </span>
              <span>·</span>
              <span
                data-testid="analytics-backend-badge"
                className="rounded border border-emerald-400/30 bg-emerald-500/15 px-2 py-0.5 text-emerald-200"
              >
                DB: {report.backendInfo?.backend}:{report.backendInfo?.databaseName}
                {report.backendInfo?.cacheHit ? " (cached)" : ""}
              </span>
              {report.dbTelemetry && (
                <span className="rounded bg-white/10 px-2 py-0.5 text-zinc-300">
                  {report.dbTelemetry.queryCount}q · {(report.dbTelemetry.transferredBytes / 1024).toFixed(1)} KB ·{" "}
                  {report.dbTelemetry.dbElapsedMs.toFixed(1)}ms
                </span>
              )}
            </div>
            <h1 className="mt-2 text-2xl font-black tracking-tight sm:text-3xl">
              Acquisition Traffic &amp; Connected Trip Lifecycle
            </h1>
            <p className="mt-1 text-sm text-zinc-400">
              Window: <code>{report.filters.startIso.slice(0, 19)}Z</code> →{" "}
              <code>{report.filters.endIso.slice(0, 19)}Z</code> (UTC) · Watermark:{" "}
              <code>{th?.watermark.processedThroughIso || "No events processed yet"}</code>
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {WINDOW_OPTIONS.map((w) => (
              <button
                key={w}
                type="button"
                onClick={() => {
                  setWindowPreset(w);
                  refreshReport({ window: w });
                }}
                className={`rounded-xl px-3.5 py-2 text-xs font-bold transition ${
                  windowPreset === w
                    ? "bg-indigo-500 text-white"
                    : "border border-white/15 bg-black/40 text-zinc-300 hover:bg-white/10"
                }`}
              >
                {w.toUpperCase()}
              </button>
            ))}

            <select
              aria-label="Environment filter"
              value={envFilter}
              onChange={(e) => {
                setEnvFilter(e.target.value);
                refreshReport({ env: e.target.value });
              }}
              className="rounded-xl border border-white/15 bg-zinc-900 px-3 py-2 text-xs font-semibold text-zinc-200"
            >
              <option value="preview">Preview (Nonprod)</option>
              <option value="production">Production</option>
              <option value="development">Development</option>
              <option value="test">Test</option>
            </select>

            <button
              type="button"
              disabled={isPending}
              onClick={() => refreshReport({ processPending: true })}
              className="rounded-xl border border-emerald-400/40 bg-emerald-500/15 px-3.5 py-2 text-xs font-bold text-emerald-200 hover:bg-emerald-500/25 disabled:opacity-50"
            >
              {isPending ? "Refreshing…" : "Run Worker & Refresh"}
            </button>
          </div>
        </header>

        {/* Stale / Outage Honest Banner */}
        {report.dataStatus !== "live_verified" && (
          <section
            role="alert"
            data-testid="analytics-degraded-banner"
            className={`rounded-2xl border p-5 ${
              report.dataStatus === "stale_last_good_snapshot"
                ? "border-amber-400/50 bg-amber-500/10 text-amber-100"
                : "border-rose-400/50 bg-rose-500/10 text-rose-100"
            }`}
          >
            <h2 className="text-base font-bold">
              {report.dataStatus === "stale_last_good_snapshot"
                ? "Showing Stale Last-Good Snapshot (Live Store Degraded)"
                : "Analytics Store Currently Unavailable — Metrics Not Zeroed"}
            </h2>
            <p className="mt-1 text-sm opacity-90">{report.staleOrUnavailableReason}</p>
          </section>
        )}

        {/* Dimension Filters + Ingestion Pipeline Health Strip */}
        <section className="grid gap-4 lg:grid-cols-3">
          <div className="rounded-2xl border border-white/10 bg-zinc-900/50 p-4 lg:col-span-2">
            <div className="grid gap-3 sm:grid-cols-2">
              <div>
                <label className="block text-xs font-semibold text-zinc-400">
                  Property / Spoke Filter
                </label>
                <select
                  aria-label="Site filter"
                  value={siteFilter}
                  onChange={(e) => {
                    setSiteFilter(e.target.value);
                    refreshReport({ site: e.target.value });
                  }}
                  className="mt-1.5 w-full rounded-xl border border-white/15 bg-zinc-950 px-3 py-2 text-sm text-white"
                >
                  <option value="all">All Registered Properties</option>
                  <option value="cruisepromenade">Cruise Promenade (CP)</option>
                  <option value="resortpromenade">Resort Promenade (RP)</option>
                  <option value="lastfrontiershoreexcursions">
                    Last Frontier Shore Excursions (LFSE)
                  </option>
                  <option value="juneauflightdeck">Juneau Flight Deck (JFD)</option>
                  <option value="destinationcommandcenter">Destination Command Center (DCC)</option>
                  <option value="welcometoneworleanstours">Welcome to New Orleans Tours (WTNO)</option>
                  <option value="welcometotheswamp">Welcome to the Swamp (WTS)</option>
                  <option value="gosno">GoSno (Direct MoR)</option>
                  <option value="partyatredrocks">Party at Red Rocks (Direct MoR)</option>
                  <option value="feastlyspread">FeastlySpread</option>
                  <option value="vibearoundtown">Vibing Around Tour Co.</option>
                  <option value="brinkberry">Brinkberry</option>
                  <option value="420friendlyairportpickup">420 Friendly Airport Pickup</option>
                  <option value="bluehillsoutpost">Blue Hills Outpost</option>
                  <option value="somersetshuttle">Somerset Amphitheater Shuttle</option>
                  <option value="welcometoalaskatours">Welcome to Alaska Tours (Contained)</option>
                  <option value="shuttleya">ShuttleYa</option>
                  <option value="limousineya">LimousineYa</option>
                  <option value="partybusya">PartyBusYa</option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-semibold text-zinc-400">
                  Content &amp; Journey Family
                </label>
                <select
                  aria-label="Content family filter"
                  value={familyFilter}
                  onChange={(e) => {
                    setFamilyFilter(e.target.value);
                    refreshReport({ family: e.target.value });
                  }}
                  className="mt-1.5 w-full rounded-xl border border-white/15 bg-zinc-950 px-3 py-2 text-sm text-white"
                >
                  {CONTENT_FAMILY_OPTIONS.map((opt) => (
                    <option key={opt.value} value={opt.value}>
                      {opt.label}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="mt-3 border-t border-white/10 pt-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs font-semibold text-zinc-300">
                  Release Cutoff / Custom UTC Window (Optional)
                </span>
                <div className="flex flex-wrap items-center gap-1.5">
                  <button
                    type="button"
                    data-testid="cutoff-preset-cp-t0"
                    onClick={() => {
                      const t0 = "2026-12-01T15:54:08Z";
                      setCustomStartIso(t0);
                      setCustomEndIso("");
                      setSiteFilter("cruisepromenade");
                      refreshReport({ site: "cruisepromenade", startIso: t0, endIso: "" });
                    }}
                    className="rounded-lg border border-cyan-400/40 bg-cyan-500/15 px-2.5 py-1 text-[11px] font-semibold text-cyan-200 hover:bg-cyan-500/25"
                  >
                    CP Sailing t=0 (15:54:08Z)
                  </button>
                  <button
                    type="button"
                    data-testid="cutoff-preset-cp-tours-r1"
                    onClick={() => {
                      const r1 = "2026-12-01T20:17:30Z";
                      setCustomStartIso(r1);
                      setCustomEndIso("");
                      setSiteFilter("cruisepromenade");
                      refreshReport({ site: "cruisepromenade", startIso: r1, endIso: "" });
                    }}
                    className="rounded-lg border border-amber-400/40 bg-amber-500/15 px-2.5 py-1 text-[11px] font-semibold text-amber-200 hover:bg-amber-500/25"
                  >
                    CP Tour R1 (20:17:30Z)
                  </button>
                  {(customStartIso || customEndIso) && (
                    <button
                      type="button"
                      onClick={() => {
                        setCustomStartIso("");
                        setCustomEndIso("");
                        refreshReport({ startIso: "", endIso: "" });
                      }}
                      className="rounded-lg border border-white/20 bg-white/5 px-2.5 py-1 text-[11px] text-zinc-300 hover:bg-white/10"
                    >
                      Clear Cutoff
                    </button>
                  )}
                </div>
              </div>
              <div className="mt-2 grid gap-2 sm:grid-cols-3">
                <input
                  type="text"
                  aria-label="Custom start ISO UTC"
                  placeholder="Start ISO (e.g. 2026-12-01T15:54:08Z)"
                  value={customStartIso}
                  onChange={(e) => setCustomStartIso(e.target.value)}
                  className="rounded-xl border border-white/15 bg-zinc-950 px-3 py-1.5 text-xs text-white placeholder:text-zinc-500"
                />
                <input
                  type="text"
                  aria-label="Custom end ISO UTC"
                  placeholder="End ISO (optional, defaults to now)"
                  value={customEndIso}
                  onChange={(e) => setCustomEndIso(e.target.value)}
                  className="rounded-xl border border-white/15 bg-zinc-950 px-3 py-1.5 text-xs text-white placeholder:text-zinc-500"
                />
                <button
                  type="button"
                  disabled={isPending}
                  onClick={() =>
                    refreshReport({ startIso: customStartIso, endIso: customEndIso })
                  }
                  className="rounded-xl border border-indigo-400/40 bg-indigo-500/20 px-3 py-1.5 text-xs font-bold text-indigo-200 hover:bg-indigo-500/30 disabled:opacity-50"
                >
                  Apply UTC Window
                </button>
              </div>
            </div>
          </div>

          <div className="rounded-2xl border border-white/10 bg-zinc-900/50 p-4 text-xs">
            <div className="flex items-center justify-between gap-2 font-bold text-zinc-200">
              <span>Pipeline Health &amp; Runtime Kill Switch</span>
              <div className="flex items-center gap-1.5">
                <span
                  data-testid="kill-switch-status-badge"
                  className={`rounded px-2 py-0.5 ${
                    th?.killSwitchActive
                      ? "bg-rose-500/20 text-rose-200"
                      : "bg-emerald-500/20 text-emerald-200"
                  }`}
                >
                  {th?.killSwitchActive
                    ? `Kill Switch ON (${th.killSwitchSource})`
                    : "Collector Healthy"}
                </span>
                {th && th.killSwitchSource !== "env_override" && (
                  <button
                    type="button"
                    data-testid="runtime-kill-switch-toggle"
                    disabled={isPending}
                    onClick={() => toggleRuntimeKillSwitch(!th.killSwitchActive)}
                    className="rounded border border-white/20 bg-white/5 px-2 py-0.5 text-[11px] font-semibold text-zinc-200 hover:bg-white/15 disabled:opacity-50"
                  >
                    {th.killSwitchActive ? "Resume" : "Halt Ingest"}
                  </button>
                )}
              </div>
            </div>
            {th ? (
              <div className="mt-2 grid grid-cols-3 gap-2 text-zinc-300">
                <div>
                  <span className="text-zinc-500">Pending Queue:</span>{" "}
                  <strong>{th.watermark.pendingQueueDepth}</strong>
                </div>
                <div>
                  <span className="text-zinc-500">Processed:</span>{" "}
                  <strong>{th.counters.processedTotal}</strong>
                </div>
                <div>
                  <span className="text-zinc-500">Deduped:</span>{" "}
                  <strong>
                    {th.counters.deduplicatedIngestTotal + th.counters.deduplicatedWorkerTotal}
                  </strong>
                </div>
                <div>
                  <span className="text-zinc-500">Late Fixed:</span>{" "}
                  <strong>{th.counters.lateEventsReconciledTotal}</strong>
                </div>
                <div>
                  <span className="text-zinc-500">Rejected:</span>{" "}
                  <strong>
                    {th.counters.rejectedInvalidTotal +
                      th.counters.rejectedUnauthorizedOutcomeTotal}
                  </strong>
                </div>
                <div>
                  <span className="text-zinc-500">Dead Letter:</span>{" "}
                  <strong>{th.watermark.deadLetterCount}</strong>
                </div>
              </div>
            ) : (
              <div className="mt-2">{renderMetricOrUnavailable("unavailable")}</div>
            )}
          </div>
        </section>

        {/* Layer 1: Acquisition & Observed Browser Traffic */}
        <section className="space-y-4 rounded-2xl border border-white/10 bg-zinc-900/60 p-6">
          <div>
            <h2 className="text-xl font-bold">
              Layer 1 — Network Acquisition &amp; Browser-ID Telemetry
            </h2>
            <p className="text-xs text-zinc-400">
              Browser IDs are created by first-party pageview beacons; they are not verified people.
              Click-only outbound requests are excluded. Stateless crawlers can mint fresh IDs.
            </p>
          </div>

          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-5">
            <div className="rounded-xl border border-white/10 bg-black/40 p-4">
              <div className="text-xs text-zinc-400">Pageview-backed browser IDs</div>
              <div className="mt-1 text-2xl font-black text-white">
                {renderMetricOrUnavailable(ts?.observedBrowsers)}
              </div>
              <div className="mt-1 text-xs text-zinc-500">Human status unverified · includes undetected crawlers</div>
            </div>
            <div className="rounded-xl border border-white/10 bg-black/40 p-4">
              <div className="text-xs text-zinc-400">30-minute session IDs</div>
              <div className="mt-1 text-2xl font-black text-white">
                {renderMetricOrUnavailable(ts?.sessions)}
              </div>
              <div className="mt-1 text-xs text-zinc-500">
                Returning IDs: {renderMetricOrUnavailable(ts?.returningBrowsers)}
              </div>
            </div>
            <div className="rounded-xl border border-white/10 bg-black/40 p-4">
              <div className="text-xs text-zinc-400">Logical Pageviews</div>
              <div className="mt-1 text-2xl font-black text-white">
                {renderMetricOrUnavailable(ts?.pageviews)}
              </div>
              <div className="mt-1 text-xs text-zinc-500">
                Guides: {renderMetricOrUnavailable(ts?.guideEngagements)} · Prints:{" "}
                {renderMetricOrUnavailable(ts?.printableOpens)}
              </div>
            </div>
            <div className="rounded-xl border border-white/10 bg-black/40 p-4">
              <div className="text-xs text-zinc-400">Cross-Site Arrivals</div>
              <div className="mt-1 text-2xl font-black text-cyan-200">
                {renderMetricOrUnavailable(ts?.crossSiteHandoffArrivals)}
              </div>
              <div className="mt-1 text-xs text-zinc-500">
                Verified `dcc_ctx_` arrivals: {renderMetricOrUnavailable(ts?.verifiedDccCtxArrivals)} ·
                outbound click events: {renderMetricOrUnavailable(ts?.crossSiteHandoffClicks)} (separate counts; not 1:1)
              </div>
            </div>
            <div className="rounded-xl border border-white/10 bg-black/40 p-4">
              <div className="text-xs text-zinc-400">Seller Handoff Events</div>
              <div className="mt-1 text-2xl font-black text-amber-200">
                {renderMetricOrUnavailable(ts?.sellerHandoffsTotal)}
              </div>
              <div className="mt-1 text-xs text-amber-300/80">Observed-browser + click-only seller events · not bookings or revenue</div>
            </div>
          </div>

          {ts && (
            <div data-testid="analytics-browser-depth" className="rounded-xl border border-amber-400/30 bg-amber-500/10 p-4 text-xs">
              <div className="font-bold text-amber-100">How much of this traffic is only one pageview?</div>
              <div className="mt-2 flex flex-wrap gap-x-6 gap-y-1 text-zinc-200">
                <span>One-view browser IDs: <strong>{renderMetricOrUnavailable(ts.singlePageviewBrowserIds)}</strong></span>
                <span>Multi-view browser IDs: <strong>{renderMetricOrUnavailable(ts.multiPageviewBrowserIds)}</strong></span>
                <span>One-view CP <code>/planner*</code> IDs: <strong>{renderMetricOrUnavailable(ts.singlePageviewCpPlannerIds)}</strong></span>
              </div>
              {(report.filters.siteId === "all" || report.filters.siteId === "cruisepromenade") && (
                <div data-testid="cp-interaction-backed-sessions" className="mt-3 border-t border-amber-300/20 pt-3">
                  <span className="font-semibold text-white">CP sessions with a deliberate on-page interaction: </span>
                  <strong>{renderMetricOrUnavailable(ts.cpInteractionBackedSessions)}</strong>
                  <p className="mt-1 text-amber-100/80">
                    One per session with a pageview in this window and an explicit click or keyboard action.
                    Passive readers are not included; automated browsers can still interact. This is not a verified count of people.
                    {ts.cpInteractionMeasurementStartedAt
                      ? ` Earliest in selected window: ${ts.cpInteractionMeasurementStartedAt}.`
                      : " No explicit interaction recorded in this selected window."}
                  </p>
                </div>
              )}
              {report.previousWindowComparison && (() => {
                const prev = report.previousWindowComparison;
                const prevMultiPct =
                  prev.observedBrowsers > 0
                    ? ((prev.multiPageviewBrowserIds / prev.observedBrowsers) * 100).toFixed(1)
                    : "0.0";
                const currMultiPct =
                  ts.observedBrowsers > 0
                    ? ((ts.multiPageviewBrowserIds / ts.observedBrowsers) * 100).toFixed(1)
                    : "0.0";
                const currHostedPv =
                  report.byContentFamily.find((f) => f.contentFamily === "hosted_group")?.pageviews ?? 0;
                const currClicksTotal =
                  report.downstreamTrackSeparation?.clicksAndIntent.observedEvents ?? 0;
                const currExplicitEvents =
                  report.eventSubMilestoneBreakdown
                    .filter(
                      (r) =>
                        r.eventType === "guide_engaged" &&
                        r.subMilestone === "explicit_interaction",
                    )
                    .reduce((acc, r) => acc + r.observedEvents, 0);
                const currClicksExclExplicit = Math.max(0, currClicksTotal - currExplicitEvents);
                const currSaved =
                  report.downstreamTrackSeparation?.savedPlanChanges.observedEvents ?? 0;
                const currHandoffs =
                  report.downstreamTrackSeparation?.providerHandoffs.observedEvents ?? 0;

                return (
                  <div
                    data-testid="matched-previous-window-comparison"
                    className="mt-3 border-t border-amber-300/20 pt-3 text-zinc-200"
                  >
                    <div className="font-semibold text-cyan-200">
                      Matched Prior Window Comparison ({prev.startIso.slice(0, 19)}Z →{" "}
                      {prev.endIso.slice(0, 19)}Z · {prev.durationHours}h)
                    </div>
                    <div className="mt-1.5 grid gap-x-6 gap-y-1 sm:grid-cols-2 lg:grid-cols-3">
                      <span>
                        Multi-view browser IDs:{" "}
                        <strong>
                          {prev.multiPageviewBrowserIds.toLocaleString()} →{" "}
                          {ts.multiPageviewBrowserIds.toLocaleString()}
                        </strong>{" "}
                        <span className="text-zinc-400">
                          ({prevMultiPct}% → {currMultiPct}%)
                        </span>
                      </span>
                      <span>
                        Logical pageviews:{" "}
                        <strong>
                          {prev.pageviews.toLocaleString()} → {ts.pageviews.toLocaleString()}
                        </strong>{" "}
                        <span className="text-zinc-400">
                          (hosted_group: {prev.hostedGroupPageviews.toLocaleString()} →{" "}
                          {currHostedPv.toLocaleString()})
                        </span>
                      </span>
                      <span>
                        CP interaction sessions:{" "}
                        <strong>
                          {prev.cpInteractionBackedSessions.toLocaleString()} →{" "}
                          {ts.cpInteractionBackedSessions.toLocaleString()}
                        </strong>
                      </span>
                      <span>
                        Clicks &amp; Intent:{" "}
                        <strong>
                          {prev.clicksAndIntentEvents.toLocaleString()} →{" "}
                          {currClicksTotal.toLocaleString()}
                        </strong>{" "}
                        <span className="text-zinc-400">
                          (excl. explicit_interaction:{" "}
                          {prev.clicksAndIntentExcludingExplicitInteraction.toLocaleString()} →{" "}
                          {currClicksExclExplicit.toLocaleString()})
                        </span>
                      </span>
                      <span>
                        Saved Plan / Claims:{" "}
                        <strong>
                          {prev.savedPlanChangesEvents.toLocaleString()} →{" "}
                          {currSaved.toLocaleString()}
                        </strong>
                      </span>
                      <span>
                        Session-backed handoffs:{" "}
                        <strong>
                          {prev.sessionBackedProviderHandoffs.toLocaleString()} →{" "}
                          {currHandoffs.toLocaleString()}
                        </strong>
                      </span>
                    </div>
                  </div>
                );
              })()}
              <p className="mt-2 text-amber-100/80">
                These are measured ID patterns, not human or bot counts. A single-view ID can be a person;
                an automated browser can visit multiple pages. Compare search reach with Search Console.
              </p>
            </div>
          )}

          {/* Traffic Classification & Hygiene Separation */}
          {hyg && (
            <div className="rounded-xl border border-white/10 bg-zinc-950/80 p-4 text-xs">
              <div className="font-bold text-zinc-200">
                Traffic Classification Separation (Mutually Exclusive Event Counts)
              </div>
              <p className="mt-1 text-zinc-500">
                Counts classify all recorded events by traffic class. Observed-browser includes all event types; use Logical Pageviews above for pageview totals.
              </p>
              <div className="mt-2 flex flex-wrap gap-4 text-zinc-300">
                <span>
                  Observed-browser events: <strong className="text-emerald-300">{hyg.observedBrowserEvents}</strong>
                </span>
                <span>
                  Known Bots Excluded: <strong className="text-rose-300">{hyg.knownBotEvents}</strong>
                </span>
                <span>
                  Suspected Automation / Prefetch:{" "}
                  <strong className="text-amber-300">{hyg.suspectedAutomationAndPrefetchEvents}</strong>
                </span>
                <span>
                  QA / Synthetic Verification Excluded:{" "}
                  <strong className="text-sky-300" data-testid="synthetic-excluded-count">
                    {hyg.qaOrSyntheticEvents}
                  </strong>
                </span>
                <span>
                  Internal Operator: <strong>{hyg.internalOperatorEvents}</strong>
                </span>
                <span>
                  Unclassified non-pageview events:{" "}
                  <strong className="text-zinc-400">{hyg.unclassifiedClickOnlyRequests}</strong>
                  <span className="text-zinc-500">(often click-only; broader than seller handoffs)</span>
                </span>
              </div>
              {report.syntheticVerificationSummary &&
                report.syntheticVerificationSummary.totalSyntheticVerificationEvents > 0 && (
                  <div className="mt-2 border-t border-white/10 pt-2 text-[11px] text-sky-200/90">
                    <strong>Synthetic Verification Probes (Excluded from Customer KPIs &amp; Trip Funnel):</strong>{" "}
                    {Object.entries(report.syntheticVerificationSummary.bySite)
                      .map(([site, cnt]) => `${site}: ${cnt}`)
                      .join(" · ")}
                  </div>
                )}
            </div>
          )}

          {/* Content Family, Landing Pages, Sources & Cross-Site Transitions */}
          <div className="grid gap-4 lg:grid-cols-3">
            <div className="rounded-xl border border-white/10 bg-black/30 p-4">
              <h3 className="text-sm font-bold text-zinc-200">By Content / Journey Family</h3>
              <div className="mt-2 space-y-1.5 text-xs">
                {report.byContentFamily.length === 0 ? (
                  <p className="text-zinc-500">No pageview beacons in selected slice.</p>
                ) : (
                  report.byContentFamily.map((row) => (
                    <div key={row.contentFamily} className="flex items-center justify-between">
                      <code className="text-zinc-300">{row.contentFamily}</code>
                      <span className="text-zinc-200">
                        {row.observedBrowsers} IDs · {row.pageviews} pv · {row.printableOpens}{" "}
                        prints
                      </span>
                    </div>
                  ))
                )}
              </div>
            </div>

            <div className="rounded-xl border border-white/10 bg-black/30 p-4">
              <h3 className="text-sm font-bold text-zinc-200">Top Redacted Landing Paths (Unverified Beacons)</h3>
              <div className="mt-2 space-y-1.5 text-xs">
                {report.topLandingPages.length === 0 ? (
                  <p className="text-zinc-500">No landing sessions in selected slice.</p>
                ) : (
                  report.topLandingPages.map((row) => (
                    <div key={row.value} className="flex items-center justify-between gap-2">
                      <code className="truncate text-zinc-300">{row.value}</code>
                      <span className="shrink-0 text-zinc-200">
                        {row.sessions} sess · {row.pageviews} pv
                      </span>
                    </div>
                  ))
                )}
              </div>
            </div>

            <div className="rounded-xl border border-white/10 bg-black/30 p-4">
              <h3 className="text-sm font-bold text-zinc-200">
                Beacon Sources, Campaigns &amp; Cross-Site Handoffs
              </h3>
              <div className="mt-2 space-y-1.5 text-xs">
                {report.topSourcesAndCampaigns.map((row) => (
                  <div key={row.value} className="flex items-center justify-between">
                    <span className="text-zinc-300">{row.value}</span>
                    <span className="text-zinc-200">{row.sessions} sess</span>
                  </div>
                ))}
                {report.crossSiteTransitions.length > 0 && (
                  <div className="mt-3 border-t border-white/10 pt-2">
                    <div className="font-semibold text-cyan-200">Supported Handoff Transitions</div>
                    {report.crossSiteTransitions.map((t, idx) => (
                      <div key={idx} className="mt-1 flex items-center justify-between">
                        <span>
                          {t.fromSiteId} → {t.toSiteId} ({t.continuityTier})
                        </span>
                        <strong>{t.transitionCount}</strong>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          </div>
        </section>

        {/* Downstream Track Separation & Event / Sub-Milestone Breakdown */}
        <section
          data-testid="downstream-track-and-submilestone-panel"
          className="space-y-4 rounded-2xl border border-cyan-400/25 bg-zinc-900/60 p-6"
        >
          <div>
            <h2 className="text-xl font-bold text-cyan-100">
              Event &amp; Sub-Milestone Breakdown — Separated Downstream Tracks
            </h2>
            <p className="text-xs text-zinc-400">
              QA, synthetic probes, known bots, prefetch/automation, and internal operator events
              are strictly excluded. Distinct session counts are deduplicated within each track and
              within each <code>(event_type, sub_milestone)</code> row.
            </p>
          </div>

          {report.downstreamTrackSeparation ? (
            <>
              <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
                <div
                  data-testid="track-card-clicks-intent"
                  className="rounded-xl border border-cyan-400/30 bg-black/40 p-4"
                >
                  <div className="text-xs font-semibold text-cyan-200">
                    1. Clicks &amp; Intent Engagement
                  </div>
                  <div className="mt-1 text-2xl font-black text-white">
                    {report.downstreamTrackSeparation.clicksAndIntent.observedEvents.toLocaleString()}
                  </div>
                  <div className="mt-1 text-xs text-zinc-300">
                    {report.downstreamTrackSeparation.clicksAndIntent.distinctSessions.toLocaleString()}{" "}
                    distinct sessions ·{" "}
                    {report.downstreamTrackSeparation.clicksAndIntent.distinctBrowsers.toLocaleString()}{" "}
                    browser IDs
                  </div>
                  <div className="mt-1 text-[11px] text-zinc-500">
                    UI clicks, compare/claim intent, details &amp; guide opens (excludes passive
                    card impressions &amp; persisted saves/claims)
                  </div>
                  {report.downstreamTrackSeparation.cardImpressions.observedEvents > 0 && (
                    <div className="mt-1 text-[11px] text-slate-400">
                      Separated passive card views:{" "}
                      <strong>
                        {report.downstreamTrackSeparation.cardImpressions.observedEvents.toLocaleString()}
                      </strong>{" "}
                      ({report.downstreamTrackSeparation.cardImpressions.distinctSessions.toLocaleString()}{" "}
                      sessions)
                    </div>
                  )}
                </div>

                <div
                  data-testid="track-card-saved-plan-changes"
                  className="rounded-xl border border-emerald-400/30 bg-black/40 p-4"
                >
                  <div className="text-xs font-semibold text-emerald-200">
                    2. Saved Plan &amp; Claim Changes
                  </div>
                  <div className="mt-1 text-2xl font-black text-white">
                    {report.downstreamTrackSeparation.savedPlanChanges.observedEvents.toLocaleString()}
                  </div>
                  <div className="mt-1 text-xs text-zinc-300">
                    {report.downstreamTrackSeparation.savedPlanChanges.distinctSessions.toLocaleString()}{" "}
                    distinct sessions ·{" "}
                    {report.downstreamTrackSeparation.savedPlanChanges.distinctBrowsers.toLocaleString()}{" "}
                    browser IDs
                  </div>
                  <div className="mt-1 text-[11px] text-zinc-500">
                    Persisted sailing claims, added tours/edits, server saves &amp; shared plan
                    actions · Auto-hydration/no-op excluded:{" "}
                    <strong>
                      {report.downstreamTrackSeparation.savedPlanChanges.autoHydrationOrNoOpExcludedEvents.toLocaleString()}
                    </strong>{" "}
                    ({report.downstreamTrackSeparation.savedPlanChanges.autoHydrationOrNoOpExcludedSessions.toLocaleString()}{" "}
                    sess)
                  </div>
                </div>

                <div
                  data-testid="track-card-provider-handoffs"
                  className="rounded-xl border border-amber-400/30 bg-black/40 p-4"
                >
                  <div className="text-xs font-semibold text-amber-200">
                    3. Provider Handoffs (Clicks Only)
                  </div>
                  <div className="mt-1 text-2xl font-black text-white">
                    {report.downstreamTrackSeparation.providerHandoffs.observedEvents.toLocaleString()}
                  </div>
                  <div className="mt-1 text-xs text-zinc-300">
                    {report.downstreamTrackSeparation.providerHandoffs.distinctSessions.toLocaleString()}{" "}
                    session-backed sessions
                  </div>
                  <div className="mt-1 text-[11px] text-amber-200/80">
                    Outbound checkout/booking handoffs (not confirmed bookings) · Sessionless
                    outbound requests:{" "}
                    <strong>
                      {report.downstreamTrackSeparation.providerHandoffs.sessionlessUnverifiedEvents.toLocaleString()}
                    </strong>
                  </div>
                </div>

                <div
                  data-testid="track-card-confirmed-bookings"
                  className="rounded-xl border border-indigo-400/30 bg-black/40 p-4"
                >
                  <div className="text-xs font-semibold text-indigo-200">
                    4. Confirmed Bookings (Verified)
                  </div>
                  <div className="mt-1 text-2xl font-black text-white">
                    {report.downstreamTrackSeparation.confirmedBookings.confirmedEvents.toLocaleString()}
                  </div>
                  <div className="mt-1 text-xs text-zinc-300">
                    {report.downstreamTrackSeparation.confirmedBookings.distinctSessions.toLocaleString()}{" "}
                    linked sessions
                  </div>
                  <div className="mt-1 text-[11px] text-zinc-500">
                    Server-authenticated outcomes only (unconnected affiliate feeds do not emit
                    real-time webhooks) · Cancelled/refunded:{" "}
                    {report.downstreamTrackSeparation.confirmedBookings.cancelledOrRefundedEvents}
                  </div>
                </div>
              </div>

              {report.downstreamTrackSeparation.providerHandoffs.bySubMilestoneAndProvider.length >
                0 && (
                <div className="rounded-xl border border-amber-400/20 bg-black/30 p-4 text-xs">
                  <h3 className="font-bold text-amber-100">
                    Provider Handoffs by Sub-Milestone &amp; Provider (Session-Backed vs.
                    Sessionless)
                  </h3>
                  <div className="mt-2 overflow-x-auto">
                    <table className="w-full text-left text-xs">
                      <thead className="border-b border-white/10 text-zinc-400">
                        <tr>
                          <th className="py-1.5 pr-3">Sub-Milestone</th>
                          <th className="py-1.5 pr-3">Provider</th>
                          <th className="py-1.5 pr-3">Session-Backed Clicks</th>
                          <th className="py-1.5 pr-3">Distinct Sessions</th>
                          <th className="py-1.5">Sessionless Outbound (No Seed)</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-white/5 text-zinc-200">
                        {report.downstreamTrackSeparation.providerHandoffs.bySubMilestoneAndProvider.map(
                          (h, idx) => (
                            <tr key={`${h.subMilestone || "none"}-${h.provider}-${idx}`}>
                              <td className="py-1.5 pr-3">
                                <code>{h.subMilestone || "(none)"}</code>
                              </td>
                              <td className="py-1.5 pr-3">
                                <code>{h.provider}</code>
                              </td>
                              <td className="py-1.5 pr-3 font-semibold text-white">
                                {h.observedEvents.toLocaleString()}
                              </td>
                              <td className="py-1.5 pr-3">
                                {h.distinctSessions.toLocaleString()}
                              </td>
                              <td className="py-1.5 text-zinc-400">
                                {h.sessionlessUnverifiedEvents.toLocaleString()}
                              </td>
                            </tr>
                          ),
                        )}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}

              <div className="rounded-xl border border-white/10 bg-black/30 p-4 text-xs">
                <h3 className="text-sm font-bold text-zinc-200">
                  Counts by <code>event_type</code> &amp; <code>sub_milestone</code> (QA &amp;
                  Synthetic Excluded)
                </h3>
                {report.eventSubMilestoneBreakdown.length === 0 ? (
                  <p className="mt-2 text-zinc-500">
                    No non-excluded events recorded in the selected window.
                  </p>
                ) : (
                  <div className="mt-2 overflow-x-auto">
                    <table
                      data-testid="event-submilestone-table"
                      className="w-full text-left text-xs"
                    >
                      <thead className="border-b border-white/10 text-zinc-400">
                        <tr>
                          <th className="py-2 pr-3">Event Type</th>
                          <th className="py-2 pr-3">Sub-Milestone</th>
                          <th className="py-2 pr-3">Track</th>
                          <th className="py-2 pr-3">Observed Events</th>
                          <th className="py-2 pr-3">Distinct Sessions</th>
                          <th className="py-2 pr-3">Browser IDs</th>
                          <th className="py-2">Sessionless Outbound</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-white/5 text-zinc-200">
                        {report.eventSubMilestoneBreakdown.map((row, idx) => (
                          <tr
                            key={`${row.eventType}-${row.subMilestone || "none"}-${row.trackKey}-${idx}`}
                          >
                            <td className="py-2 pr-3">
                              <code className="text-white">{row.eventType}</code>
                            </td>
                            <td className="py-2 pr-3">
                              <code className="text-zinc-300">
                                {row.subMilestone || "(none)"}
                              </code>
                            </td>
                            <td className="py-2 pr-3">{trackBadge(row.trackKey)}</td>
                            <td className="py-2 pr-3 font-semibold text-white">
                              {row.observedEvents.toLocaleString()}
                            </td>
                            <td className="py-2 pr-3">
                              {row.distinctSessions.toLocaleString()}
                            </td>
                            <td className="py-2 pr-3 text-zinc-400">
                              {row.distinctBrowsers.toLocaleString()}
                            </td>
                            <td className="py-2 text-zinc-400">
                              {row.sessionlessUnverifiedEvents.toLocaleString()}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            </>
          ) : (
            <div>{renderMetricOrUnavailable("unavailable")}</div>
          )}
        </section>

        {/* Layer 2: 10-Stage Trip Lifecycle & Confirmation Provenance */}
        <section className="space-y-4 rounded-2xl border border-indigo-400/25 bg-zinc-900/60 p-6">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <div>
              <h2 className="text-xl font-bold text-indigo-100">
                Layer 2 — Trip Lifecycle Cohorts (10 Distinct Milestones)
              </h2>
              <p className="text-xs text-zinc-400">
                Anonymous local drafts linked to persisted trips:{" "}
                <strong>{tl ? tl.draftToPersistedLinkedCount : "—"}</strong> (counted once, never
                double-counted). Invitations never count as collaboration; client events never
                certify payment.
              </p>
            </div>
          </div>

          {tl ? (
            <>
              <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
                {[
                  {
                    label: "1. Planning Entry",
                    val: tl.milestones.stage1_planningEntrySelected,
                    sub: "Guide / sailing CTA",
                  },
                  {
                    label: "2. Draft Started",
                    val: tl.milestones.stage2_draftStarted,
                    sub: "Real draft action or server save",
                  },
                  {
                    label: "3. Persisted Trip",
                    val: tl.milestones.stage3_tripPersisted,
                    sub: "Durable server save",
                  },
                  {
                    label: "4. Customized (Real)",
                    val: tl.milestones.stage4_firstMeaningfulCustomization,
                    sub: "Excludes templates/no-ops",
                  },
                  {
                    label: "5. Confirmation Applied",
                    val: tl.milestones.stage5_confirmationApplied,
                    sub: `Staged: ${tl.milestones.stage5_confirmationStaged} · Rejected: ${tl.milestones.stage5_confirmationRejected}`,
                  },
                  {
                    label: "6. Invitation Shared",
                    val: tl.milestones.stage6_invitationShared,
                    sub: "Not collaboration",
                  },
                  {
                    label: "7. Companion Participated",
                    val: tl.milestones.stage7_companionContributed,
                    sub: `Opened: ${tl.milestones.stage7_companionFirstOpened} · Companions: ${tl.milestones.stage7_distinctCompanionsCount} · Merges: ${tl.milestones.stage7_duplicateMergesReconciled}`,
                  },
                  {
                    label: "8. Later Return",
                    val: tl.milestones.stage8_returnedLaterSession,
                    sub: `D1+ (${tl.agedRetentionCohorts.d1Plus.returnedTrips}/${tl.agedRetentionCohorts.d1Plus.eligiblePersistedTrips} aged)`,
                  },
                  {
                    label: "9. Seller Handoff",
                    val: tl.milestones.stage9_sellerHandoffInitiated,
                    sub: "Clicks / handoffs only",
                  },
                  {
                    label: "10. Verified Outcome",
                    val: tl.milestones.stage10_confirmedOutcome,
                    sub: "Server-authenticated only",
                  },
                ].map((stage) => (
                  <div
                    key={stage.label}
                    className="rounded-xl border border-white/10 bg-black/40 p-3.5"
                  >
                    <div className="text-xs font-semibold text-indigo-200">{stage.label}</div>
                    <div className="mt-1 text-2xl font-black text-white">
                      {stage.val.toLocaleString()}
                    </div>
                    <div className="mt-1 text-[11px] text-zinc-400">{stage.sub}</div>
                  </div>
                ))}
              </div>

              <div className="rounded-xl border border-white/10 bg-black/30 p-4 text-sm text-zinc-300">
                <div>
                  Automatic local planner starts:{" "}
                  <strong className="text-white">{(tl.automaticLocalPlannerStarts ?? 0).toLocaleString()}</strong>
                  {" "}— excluded from Draft Started. These can happen when a planner page opens.
                </div>
                {(siteFilter === "all" || siteFilter === "cruisepromenade") && (
                  <div className="mt-2">
                    CP client Save/Publish events:{" "}
                    <strong className="text-white">{(tl.cpSaveActions?.attempted ?? 0).toLocaleString()}</strong> attempted
                    {" · "}
                    <strong className="text-white">{(tl.cpSaveActions?.succeeded ?? 0).toLocaleString()}</strong> succeeded
                    {" · "}
                    <strong className="text-white">{(tl.cpSaveActions?.failed ?? 0).toLocaleString()}</strong> failed
                    <p className="mt-1 text-xs text-zinc-400">
                      These are client telemetry events, not server-side saves. Persisted trips above come from server trip state; zero client events means no validated Save/Publish event was recorded in this window and does not negate a persisted trip.
                    </p>
                  </div>
                )}
              </div>

              {/* Confirmation 4-Dimension Provenance + Aged Retention */}
              <div className="grid gap-4 lg:grid-cols-2">
                <div className="rounded-xl border border-white/10 bg-black/30 p-4 text-xs">
                  <h3 className="text-sm font-bold text-zinc-200">
                    4-Dimension Confirmation Provenance (Zero PII / Zero Bodies)
                  </h3>
                  <div className="mt-2 grid grid-cols-2 gap-3 text-zinc-300">
                    <div>
                      <div className="font-semibold text-zinc-400">1. Extraction Channel</div>
                      {Object.entries(tl.confirmationProvenanceBreakdown.byExtractionChannel).map(
                        ([k, v]) => (
                          <div key={k} className="flex justify-between">
                            <code>{k}</code>
                            <strong>{v}</strong>
                          </div>
                        ),
                      )}
                    </div>
                    <div>
                      <div className="font-semibold text-zinc-400">2. Traveler Review / Edit</div>
                      {Object.entries(tl.confirmationProvenanceBreakdown.byReviewState).map(
                        ([k, v]) => (
                          <div key={k} className="flex justify-between">
                            <code>{k}</code>
                            <strong>{v}</strong>
                          </div>
                        ),
                      )}
                    </div>
                    <div>
                      <div className="font-semibold text-zinc-400">3. Provider Verification</div>
                      {Object.entries(tl.confirmationProvenanceBreakdown.byProviderVerification).map(
                        ([k, v]) => (
                          <div key={k} className="flex justify-between">
                            <code>{k}</code>
                            <strong>{v}</strong>
                          </div>
                        ),
                      )}
                    </div>
                    <div>
                      <div className="font-semibold text-zinc-400">4. DCC Day/Catalog Inference</div>
                      {Object.entries(tl.confirmationProvenanceBreakdown.byDccDayMatchMethod).map(
                        ([k, v]) => (
                          <div key={k} className="flex justify-between">
                            <code>{k}</code>
                            <strong>{v}</strong>
                          </div>
                        ),
                      )}
                    </div>
                  </div>
                </div>

                <div className="rounded-xl border border-white/10 bg-black/30 p-4 text-xs">
                  <h3 className="text-sm font-bold text-zinc-200">
                    Aged Cohort Retention &amp; Financial Track Separation
                  </h3>
                  <div className="mt-2 space-y-2 text-zinc-300">
                    <div className="flex justify-between">
                      <span>D1+ Multi-Day Return (Trips Persisted &ge; 24h ago):</span>
                      <strong>
                        {tl.agedRetentionCohorts.d1Plus.retentionRate === "insufficient_aged_cohort"
                          ? "Insufficient aged cohort (0 eligible)"
                          : `${tl.agedRetentionCohorts.d1Plus.retentionRate}% (${tl.agedRetentionCohorts.d1Plus.returnedTrips}/${tl.agedRetentionCohorts.d1Plus.eligiblePersistedTrips})`}
                      </strong>
                    </div>
                    <div className="flex justify-between">
                      <span>D7+ Multi-Day Return (Trips Persisted &ge; 7d ago):</span>
                      <strong>
                        {tl.agedRetentionCohorts.d7Plus.retentionRate === "insufficient_aged_cohort"
                          ? "Insufficient aged cohort (0 eligible)"
                          : `${tl.agedRetentionCohorts.d7Plus.retentionRate}% (${tl.agedRetentionCohorts.d7Plus.returnedTrips}/${tl.agedRetentionCohorts.d7Plus.eligiblePersistedTrips})`}
                      </strong>
                    </div>
                    {fin && (
                      <div className="mt-3 space-y-1 border-t border-white/10 pt-2">
                        <div className="flex justify-between">
                          <span>Direct MoR Gross Sales (Not Profit):</span>
                          <strong>
                            {renderMetricOrUnavailable(fin.directMorPaidGrossSalesUsd, {
                              currency: true,
                            })}
                          </strong>
                        </div>
                        <div className="flex justify-between">
                          <span>Verified Affiliate Commissions:</span>
                          <strong>
                            {renderMetricOrUnavailable(fin.verifiedAffiliateCommissionsUsd, {
                              currency: true,
                            })}
                          </strong>
                        </div>
                        <div className="flex justify-between text-zinc-400">
                          <span>Net Operating Profit:</span>
                          <span>{fin.netOperatingProfitLabel}</span>
                        </div>
                      </div>
                    )}
                  </div>
                </div>
              </div>
            </>
          ) : (
            <div>{renderMetricOrUnavailable("unavailable")}</div>
          )}
        </section>

        {/* Full Ecosystem Property & Instrumentation Coverage Table */}
        <section className="rounded-2xl border border-white/10 bg-zinc-900/60 p-6">
          <h2 className="text-lg font-bold">
            Canonical Ecosystem Registry vs. Active Event Collection ({report.sites.length}{" "}
            Properties)
          </h2>
          <p className="text-xs text-zinc-400">
            Sites merely registered in the governance catalog are explicitly separated from sites
            wired for v2 collection and sites receiving pageview beacons vs. synthetic verification
            events. Missing or unwired collection displays as <code>Unavailable</code>, never zero.
          </p>

          {report.portfolioCollectionSummary && (
            <div
              data-testid="portfolio-collection-summary"
              className="mt-3 grid gap-2 rounded-xl border border-white/10 bg-black/40 p-3 text-xs sm:grid-cols-3 lg:grid-cols-6"
            >
              <div>
                <div className="text-zinc-400">Collecting Pageview Beacons</div>
                <strong className="text-base text-emerald-300">
                  {report.portfolioCollectionSummary.collectingRealTrafficSites.length}
                </strong>
              </div>
              <div>
                <div className="text-zinc-400">Synthetic Probes Only</div>
                <strong className="text-base text-sky-300">
                  {report.portfolioCollectionSummary.syntheticVerificationOnlySites.length}
                </strong>
              </div>
              <div>
                <div className="text-zinc-400">Wired (0 Events Yet)</div>
                <strong className="text-base text-zinc-200">
                  {report.portfolioCollectionSummary.wiredAwaitingTrafficSites.length}
                </strong>
              </div>
              <div>
                <div className="text-zinc-400">Server Handoff Only</div>
                <strong className="text-base text-indigo-300">
                  {report.portfolioCollectionSummary.serverHandoffOnlySites.length}
                </strong>
              </div>
              <div>
                <div className="text-zinc-400">Registered Only (Not Collecting)</div>
                <strong className="text-base text-amber-300">
                  {report.portfolioCollectionSummary.registeredCatalogOnlyNotCollectingSites.length}
                </strong>
              </div>
              <div>
                <div className="text-zinc-400">Contained / Retired / Excluded</div>
                <strong className="text-base text-zinc-400">
                  {report.portfolioCollectionSummary.containedRetiredOrExcludedSites.length}
                </strong>
              </div>
            </div>
          )}

          <div className="mt-4 overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-white/10 text-zinc-400">
                <tr>
                  <th className="py-2 pr-3">Property</th>
                  <th className="py-2 pr-3">Wiring Tier</th>
                  <th className="py-2 pr-3">Live Collection State</th>
                  <th className="py-2 pr-3">Browser IDs</th>
                  <th className="py-2 pr-3">Session IDs</th>
                  <th className="py-2 pr-3">Pageviews</th>
                  <th className="py-2 pr-3">Guides / Prints</th>
                  <th className="py-2 pr-3">Handoffs (Clicks)</th>
                  <th className="py-2 pr-3">Bots / Synthetic</th>
                  <th className="py-2 pr-3">Verified Bookings</th>
                  <th className="py-2">MoR Gross / Comm</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/5 text-zinc-200">
                {report.sites.map((s) => (
                  <tr key={s.siteId}>
                    <td className="py-2.5 pr-3 max-w-xs">
                      <div className="font-semibold text-white">{s.displayName}</div>
                      <div className="text-[11px] text-zinc-400">{s.canonicalDomain}</div>
                      <div className="mt-0.5 text-[10px] text-zinc-500 leading-snug">
                        {s.redirectAndSourceNotes}
                      </div>
                    </td>
                    <td className="py-2.5 pr-3">
                      <div>{tierBadge(s.instrumentationTier, s.initialRolloutTarget)}</div>
                      <div className="mt-1 text-[10px] text-zinc-500">
                        GSC:{" "}
                        {s.externalSourcesStatus.gsc === "snapshot_attached_2026_11_19"
                          ? "Nov 19 zip"
                          : "Unavailable"}{" "}
                        · GA4: Unavailable
                      </div>
                    </td>
                    <td className="py-2.5 pr-3">
                      {collectionRuntimeBadge(
                        s.collectionRuntimeState,
                        s.qaEventsExcluded,
                        s.lastRealEventAt,
                      )}
                    </td>
                    <td className="py-2.5 pr-3">
                      {renderMetricOrUnavailable(s.observedBrowsers)}
                    </td>
                    <td className="py-2.5 pr-3">{renderMetricOrUnavailable(s.sessions)}</td>
                    <td className="py-2.5 pr-3">{renderMetricOrUnavailable(s.pageviews)}</td>
                    <td className="py-2.5 pr-3">
                      {renderMetricOrUnavailable(s.guideEngagements)} /{" "}
                      {renderMetricOrUnavailable(s.printableOpens)}
                    </td>
                    <td className="py-2.5 pr-3">{s.sellerHandoffs}</td>
                    <td className="py-2.5 pr-3 text-zinc-400">
                      {s.knownBotEventsExcluded}b / {s.qaEventsExcluded}qa
                    </td>
                    <td className="py-2.5 pr-3">
                      {renderMetricOrUnavailable(s.confirmedBookings)}
                    </td>
                    <td className="py-2.5">
                      {s.commercialModel === "owned_direct_checkout"
                        ? renderMetricOrUnavailable(s.ownedMorGrossSalesUsd, { currency: true })
                        : renderMetricOrUnavailable(s.verifiedCommissionsUsd, { currency: true })}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      </div>
    </main>
  );
}
