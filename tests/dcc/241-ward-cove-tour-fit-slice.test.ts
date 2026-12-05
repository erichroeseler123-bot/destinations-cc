import test from "node:test";
import assert from "node:assert/strict";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import WardCoveTourFitSection from "@/app/components/dcc/WardCoveTourFitSection";
import { renderPortPage } from "@/app/ports/[slug]/PortPageShared";
import {
  DEFAULT_WARD_COVE_SAFETY_BUFFER_MINUTES,
  RECORDED_WARD_COVE_SCHEMA_GAPS_V1_3,
  WARD_COVE_PILOT_OVERRIDE_SCHEMA_VERSION,
  WARD_COVE_REGRESSION_SCENARIOS,
  WARD_COVE_SAFETY_BUFFER_CONFIG_SOURCE,
  WARD_COVE_TOUR_FIT_ENGINE_VERSION,
  checkWardCoveCatalogTourFit,
  evaluateWardCoveCatalogTourAcrossScenarios,
  getKetchikanSailingPresets,
  getWardCovePageInventorySlices,
} from "@/lib/dcc/alaska/wardCoveTourFit";

test("configured v1.3 safety buffer is 30 minutes", () => {
  assert.equal(DEFAULT_WARD_COVE_SAFETY_BUFFER_MINUTES, 30);
  assert.ok(
    WARD_COVE_SAFETY_BUFFER_CONFIG_SOURCE.includes(
      "DEFAULT_WARD_COVE_SAFETY_BUFFER_MINUTES",
    ),
  );
});

test("WC-01 through WC-07 regression suite (DERIVED_ESTIMATE cutoffs & 30m safety buffer, WC-04 normal and peak separate)", () => {
  const scenarioIds = WARD_COVE_REGRESSION_SCENARIOS.map((s) => s.scenarioId);
  assert.deepEqual(scenarioIds, [
    "WC-01",
    "WC-02",
    "WC-03",
    "WC-04-normal",
    "WC-04-peak",
    "WC-05",
    "WC-06",
    "WC-07",
  ]);

  for (const spec of WARD_COVE_REGRESSION_SCENARIOS) {
    const res = checkWardCoveCatalogTourFit(spec.input);

    assert.equal(res.engine_version, WARD_COVE_TOUR_FIT_ENGINE_VERSION);
    assert.equal(
      res.override_schema_version,
      WARD_COVE_PILOT_OVERRIDE_SCHEMA_VERSION,
    );
    assert.equal(res.safety_buffer_minutes, 30);
    assert.equal(
      res.calculation_label,
      "Calculated",
      `${spec.scenarioId} must always label results Calculated`,
    );
    assert.ok(
      !/\b(?:live|guaranteed)\b/i.test(res.summary),
      `${spec.scenarioId} summary must never claim Live or Guaranteed: ${res.summary}`,
    );

    // Every Ketchikan scenario uses DERIVED_ESTIMATE because publishedAllAboardTime is null in port-clock records
    assert.equal(
      res.all_aboard_basis,
      "DERIVED_ESTIMATE",
      `${spec.scenarioId} must classify unsourced Ketchikan cutoffs as DERIVED_ESTIMATE`,
    );
    assert.equal(
      res.status,
      spec.expected.status,
      `${spec.scenarioId} expected status ${spec.expected.status}, got ${res.status} (${res.summary})`,
    );
    assert.equal(
      res.minutes_before_all_aboard,
      spec.expected.minutes_before_all_aboard,
      `${spec.scenarioId} minutes_before_all_aboard mismatch`,
    );
    assert.equal(
      res.minutes_beyond_safety_buffer,
      spec.expected.minutes_beyond_safety_buffer,
      `${spec.scenarioId} minutes_beyond_safety_buffer mismatch`,
    );

    if (res.minutes_before_all_aboard !== null) {
      assert.equal(
        res.minutes_beyond_safety_buffer,
        res.minutes_before_all_aboard - 30,
        `${spec.scenarioId} dual-margin identity against 30m buffer must hold`,
      );
      assert.ok(
        res.timing_ledger.length >= 4,
        `${spec.scenarioId} must expose step-level provenance ledger`,
      );
      for (const step of res.timing_ledger) {
        assert.ok(step.source_ref.length > 0);
        assert.ok(step.assumption.length > 0);
        assert.ok(["HIGH", "MEDIUM", "LOW"].includes(step.confidence));
      }
    }

    if (spec.expected.dual_overall_status !== undefined) {
      const { queue_scenario: _ignored, ...dualInput } = spec.input;
      const dual = evaluateWardCoveCatalogTourAcrossScenarios(dualInput);
      assert.equal(dual.overall_status, spec.expected.dual_overall_status);
      assert.equal(
        dual.universally_ineligible,
        spec.expected.universally_ineligible,
      );
    }
  }
});

test("v1.3 provenance gate: unsourced source_provided_all_aboard_time is reclassified to DERIVED_ESTIMATE; verified line document stays SOURCE_PROVIDED", () => {
  const unsourced = checkWardCoveCatalogTourFit({
    inventory_id: "357396P2",
    departure_time: "08:30",
    selected_dropoff_mode: "WARD_COVE_WELCOME_CENTER",
    sailing: {
      sailing_id: "unsourced-test",
      berth_zone: "WARD_COVE",
      arrival_time: "07:00",
      departure_time: "16:00",
      source_provided_all_aboard_time: "15:30",
      source_provided_all_aboard_source: null,
    },
  });
  assert.equal(unsourced.all_aboard_basis, "DERIVED_ESTIMATE");
  assert.ok(unsourced.all_aboard_display_note?.includes("NOT an official"));

  const verifiedLineSource = checkWardCoveCatalogTourFit({
    inventory_id: "357396P2",
    departure_time: "08:30",
    selected_dropoff_mode: "WARD_COVE_WELCOME_CENTER",
    sailing: {
      sailing_id: "sourced-test",
      berth_zone: "WARD_COVE",
      arrival_time: "07:00",
      departure_time: "16:00",
      source_provided_all_aboard_time: "15:30",
      source_provided_all_aboard_source: {
        kind: "cruise_line_daily_program",
        source_url: "https://www.ncl.com/freestyle-daily/encore-ketchikan-2026-05-15",
        checked_at: "2026-05-15",
      },
    },
  });
  assert.equal(verifiedLineSource.all_aboard_basis, "SOURCE_PROVIDED");
});

test("v1.3 rule: peak-only failure (WC-04) is never marked universally ineligible", () => {
  const wc04NormalSpec = WARD_COVE_REGRESSION_SCENARIOS.find(
    (s) => s.scenarioId === "WC-04-normal",
  )!;
  const { queue_scenario: _q, ...baseInput } = wc04NormalSpec.input;
  const dual = evaluateWardCoveCatalogTourAcrossScenarios(baseInput);

  assert.equal(dual.normal.status, "TIGHT");
  assert.equal(dual.normal.minutes_before_all_aboard, 40);
  assert.equal(dual.normal.minutes_beyond_safety_buffer, 10);

  assert.equal(dual.peak.status, "INELIGIBLE");
  assert.equal(dual.peak.minutes_before_all_aboard, 20);
  assert.equal(dual.peak.minutes_beyond_safety_buffer, -10);

  assert.equal(dual.peak_only_failure, true);
  assert.equal(dual.universally_ineligible, false);
  assert.equal(dual.overall_status, "CONDITIONAL");
});

test("Ketchikan presets carry zero unsourced published_all_aboard_time values", () => {
  const presets = getKetchikanSailingPresets();
  assert.ok(presets.length >= 4);
  for (const preset of presets) {
    assert.equal(
      preset.published_all_aboard_time,
      null,
      `Preset ${preset.sailing_id} should not claim published_all_aboard_time when port-clock ledger is null`,
    );
  }
});

test("expandable drawer displays both margins and their assumptions, and /ports/ketchikan page renders", async () => {
  assert.ok(RECORDED_WARD_COVE_SCHEMA_GAPS_V1_3.length >= 5);

  const openDrawerHtml = renderToStaticMarkup(
    React.createElement(WardCoveTourFitSection, {
      inventorySlices: getWardCovePageInventorySlices(),
      sailingPresets: getKetchikanSailingPresets(),
      defaultDrawerOpen: true,
    }),
  );

  assert.ok(openDrawerHtml.includes("Calculated · Not Live or Guaranteed"));
  assert.ok(openDrawerHtml.includes('data-dcc-all-aboard-basis="DERIVED_ESTIMATE"'));
  assert.ok(openDrawerHtml.includes('data-dcc-estimated-cutoff-banner="true"'));
  assert.ok(
    openDrawerHtml.includes(
      "Estimated all-aboard cutoff — not confirmed from your cruise line",
    ),
  );
  assert.ok(openDrawerHtml.includes('data-dcc-assumptions-drawer="open"'));
  assert.ok(openDrawerHtml.includes('data-dcc-drawer-margins="true"'));
  assert.ok(openDrawerHtml.includes("minutes_before_all_aboard"));
  assert.ok(openDrawerHtml.includes("minutes_beyond_safety_buffer"));
  assert.ok(openDrawerHtml.includes("+40m"));
  assert.ok(openDrawerHtml.includes("+10m"));
  assert.ok(openDrawerHtml.includes("30m"));
  assert.ok(openDrawerHtml.includes("Active Timing &amp; Margin Assumptions"));
  assert.ok(
    openDrawerHtml.includes("DEFAULT_WARD_COVE_SAFETY_BUFFER_MINUTES"),
  );

  // Plain-language rendering for UNSUPPORTED_BY_CURRENT_DATA
  const unsupportedOnlySlice = getWardCovePageInventorySlices().filter(
    (s) => s.inventory_id === "5669508P1",
  );
  const unsupportedHtml = renderToStaticMarkup(
    React.createElement(WardCoveTourFitSection, {
      inventorySlices: unsupportedOnlySlice,
      sailingPresets: getKetchikanSailingPresets(),
    }),
  );
  assert.ok(
    unsupportedHtml.includes("Can’t Calculate From Current Data"),
    "Unsupported badge should use plain language",
  );
  assert.ok(
    unsupportedHtml.includes('data-dcc-plain-unsupported-message="true"'),
  );
  assert.ok(
    unsupportedHtml.includes("published tour start times") &&
      unsupportedHtml.includes("confirmed Ward Cove vs. downtown pickup point"),
    "Unsupported message should explain missing fields in plain language",
  );

  const ketchikanPageTree = await renderPortPage("ketchikan", false, {});
  const ketchikanPageHtml = renderToStaticMarkup(ketchikanPageTree);
  assert.ok(ketchikanPageHtml.includes('id="ward-cove-tour-fit"'));
  assert.ok(ketchikanPageHtml.includes("The Mill at Ward Cove Timing Check"));
});
