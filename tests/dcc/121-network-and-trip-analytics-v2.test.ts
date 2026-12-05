import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { after, before, describe, test } from "node:test";
import { NextRequest } from "next/server";

import {
  ANALYTICS_SITE_REGISTRY,
  resolveCanonicalAnalyticsSite,
} from "@/lib/dcc/analytics/contract";
import {
  bucketizeTravelDateHint,
  deriveAnalyticsTripKey,
  deriveReportingSubjectId,
  sanitizeAnalyticsPath,
  sanitizeAnalyticsProps,
} from "@/lib/dcc/analytics/identityAndPrivacy";
import {
  closeAndResetAnalyticsDbForTests,
  enqueueNormalizedAnalyticsBatch,
  getAnalyticsExecutor,
  getAnalyticsSqliteDb,
  readAnalyticsHealthCounters,
  setAnalyticsRuntimeControls,
  setSimulateAnalyticsStoreOutageForTests,
} from "@/lib/dcc/analytics/store";
import { flushServerlessAfterTasks } from "@/lib/dcc/analytics/serverlessLifecycle";
import { collectAnalyticsRawPayload } from "@/lib/dcc/analytics/collector";
import {
  purgeSyntheticOrExpiredAnalyticsRecords,
  runAnalyticsWorker,
} from "@/lib/dcc/analytics/worker";
import {
  buildNetworkAndTripAnalyticsReport,
  clearReportMemorySnapshotsForTests,
} from "@/lib/dcc/analytics/reporting";
import { OPTIONS as collectOptions, POST as collectPost } from "@/app/api/v2/analytics/collect/route";
import { GET as adminReportGet } from "@/app/api/admin/analytics/report/route";
import { POST as reconcileImportPost } from "@/app/api/admin/commerce/reconcile-import/route";
import {
  pollAndBridgeFareHarborOutcomes,
  pollAndBridgeGetYourGuideOutcomes,
  pollAndBridgeViatorOutcomes,
} from "@/app/api/internal/analytics/process/route";
import { bridgeAndMaterializeCommercialOutcomes } from "@/lib/dcc/analytics/viatorOutcomeBridge";
import { GET as goOutGet } from "@/app/go/out/route";
import {
  recordCommercialOutcome,
  resetCommercialMemoryStoreForTests,
} from "@/lib/dcc/commerce";
import { buildUnifiedPortfolioFunnelReport } from "@/lib/dcc/commerce/portfolioFunnelReport";
import type { DurableLedgerState } from "@/lib/dcc/storage/durableTransactionalStore";

const TEST_SQLITE_DIR = path.join(os.tmpdir(), "dcc-analytics-suite-121");
const TEST_SQLITE_PATH = path.join(
  TEST_SQLITE_DIR,
  `suite-121-${process.pid}-${Date.now()}.sqlite`,
);

function resetTestSqliteStore() {
  setSimulateAnalyticsStoreOutageForTests(false);
  clearReportMemorySnapshotsForTests();
  closeAndResetAnalyticsDbForTests(true);
  fs.mkdirSync(TEST_SQLITE_DIR, { recursive: true });
  process.env.DCC_ANALYTICS_SQLITE_PATH = TEST_SQLITE_PATH;
  process.env.DCC_ANALYTICS_INTERNAL_SECRET = "test-internal-secret-121";
  process.env.DCC_ANALYTICS_ENV = "production";
  delete process.env.DCC_ANALYTICS_DISABLE_COLLECTION;
  delete process.env.DCC_ANALYTICS_KILL_SWITCH;
}

describe("121 — DCC Network Traffic & Trip-Lifecycle Analytics v2", () => {
  before(() => {
    resetTestSqliteStore();
  });

  after(() => {
    setSimulateAnalyticsStoreOutageForTests(false);
    clearReportMemorySnapshotsForTests();
    closeAndResetAnalyticsDbForTests(true);
    delete process.env.DCC_ANALYTICS_ENV;
  });

  test("121a. Canonical site registry, alias resolution, and site-scoped pseudonymous identity isolation", () => {
    assert.ok(ANALYTICS_SITE_REGISTRY.length >= 17);

    // Priority end-to-end properties + operating MoR + isolated sites
    assert.equal(resolveCanonicalAnalyticsSite("cruisepromenade.com").siteId, "cruisepromenade");
    assert.equal(resolveCanonicalAnalyticsSite("cruise-promenade").siteId, "cruisepromenade");
    assert.equal(
      resolveCanonicalAnalyticsSite("cruisepromenade-git-feat-test.vercel.app").siteId,
      "cruisepromenade",
    );
    const rpResolved = resolveCanonicalAnalyticsSite("resortpromenade.com");
    assert.equal(rpResolved.siteId, "resortpromenade");
    assert.equal(rpResolved.entry?.commercialModel, "owned_planning_hub");
    assert.equal(rpResolved.entry?.instrumentationTier, "v2_end_to_end");
    assert.equal(rpResolved.entry?.pageviewCollectionWired, true);
    assert.equal(rpResolved.entry?.inActive12Portfolio, false);
    assert.equal(resolveCanonicalAnalyticsSite("www.resortpromenade.com").siteId, "resortpromenade");
    assert.equal(resolveCanonicalAnalyticsSite("resort-promenade").siteId, "resortpromenade");
    assert.equal(resolveCanonicalAnalyticsSite("dcc:site:resort-promenade").siteId, "resortpromenade");
    assert.equal(
      resolveCanonicalAnalyticsSite(
        "resort-promenade-git-feat-3784d2-erichroeseler123-bots-projects.vercel.app",
      ).siteId,
      "resortpromenade",
    );
    assert.equal(
      resolveCanonicalAnalyticsSite("www.lastfrontiershoreexcursions.com").siteId,
      "lastfrontiershoreexcursions",
    );
    assert.equal(
      resolveCanonicalAnalyticsSite("lastfrontier-alaska").siteId,
      "lastfrontiershoreexcursions",
    );
    assert.equal(resolveCanonicalAnalyticsSite("juneau-flight-deck").siteId, "juneauflightdeck");
    assert.equal(resolveCanonicalAnalyticsSite("wno-commerce").siteId, "welcometoneworleanstours");
    assert.equal(resolveCanonicalAnalyticsSite("gosno.co").siteId, "gosno");
    assert.equal(resolveCanonicalAnalyticsSite("partyatredrocks").siteId, "partyatredrocks");
    for (const [domain, siteId] of [
      ["shuttleya.com", "shuttleya"],
      ["limousineya.com", "limousineya"],
      ["partybusya.com", "partybusya"],
    ] as const) {
      const resolved = resolveCanonicalAnalyticsSite(domain);
      assert.equal(resolved.siteId, siteId);
      assert.equal(resolved.entry?.pageviewCollectionWired, true);
      assert.equal(resolved.entry?.outcomeFeedMode === "direct_mor_summary", false);
    }


    // Excluded properties remain explicitly registered and isolated from active-12 portfolio
    const rc = resolveCanonicalAnalyticsSite("rollcallusa.com");
    assert.equal(rc.siteId, "rollcallusa");
    assert.equal(rc.entry?.inActive12Portfolio, false);
    assert.equal(rc.entry?.instrumentationTier, "excluded_community");

    const wta = resolveCanonicalAnalyticsSite("welcometoalaskatours.com");
    assert.equal(wta.siteId, "welcometoalaskatours");
    assert.equal(wta.entry?.inActive12Portfolio, false);

    // Site-scoped pseudonymous subject ID: same browser seed across 2 sites produces distinct reportingSubjectIds
    const jfdSub = deriveReportingSubjectId({
      siteId: "juneauflightdeck",
      browserSeed: "bseed_traveler_same_device_001",
    });
    const cpSub = deriveReportingSubjectId({
      siteId: "cruisepromenade",
      browserSeed: "bseed_traveler_same_device_001",
    });
    const cpSubRepeat = deriveReportingSubjectId({
      siteId: "cruisepromenade",
      browserSeed: "bseed_traveler_same_device_001",
    });

    assert.ok(jfdSub.reportingSubjectId?.startsWith("rsub_v1_"));
    assert.ok(cpSub.reportingSubjectId?.startsWith("rsub_v1_"));
    assert.notEqual(jfdSub.reportingSubjectId, cpSub.reportingSubjectId);
    assert.equal(cpSub.reportingSubjectId, cpSubRepeat.reportingSubjectId);

    // Irreversible analyticsTripKey normalizes hex shareCode casing and never grants trip access
    const atkUpper = deriveAnalyticsTripKey({ rawTripIdentifier: "68A1B2C3D4E5F60718293A4B" });
    const atkLower = deriveAnalyticsTripKey({ rawTripIdentifier: "68a1b2c3d4e5f60718293a4b" });
    assert.ok(atkUpper?.startsWith("atk_v1_"));
    assert.equal(atkUpper, atkLower);
    assert.ok(!atkUpper!.includes("68a1b2c3"));
  });

  test("121b. Complete JFD -> LFSE -> CP cross-site journey, 10-stage trip lifecycle, 4-dimension provenance, household headcount, duplicate merge, aged return, and outcome auth gate", async () => {
    resetTestSqliteStore();

    const baseTimeMs = Date.parse("2026-11-15T14:00:00.000Z");
    const isoPlusMin = (mins: number) => new Date(baseTimeMs + mins * 60_000).toISOString();

    const prodBrowserHeaders = (host: string, extra?: Record<string, string>) =>
      new Headers({
        host,
        origin: `https://${host}`,
        "accept-language": "en-US,en;q=0.9",
        "user-agent":
          "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
        ...(extra || {}),
      });

    // 1. JFD UnCruise helicopter guide discovery + cross-site handoff click to LFSE
    const jfdCollect = await collectAnalyticsRawPayload({
      rawBodyText: JSON.stringify({
        deliveryId: "dlv_jfd_1",
        events: [
          {
            logicalEventId: "evt_jfd_pv_1",
            eventType: "page_viewed",
            occurredAt: isoPlusMin(0),
            site: "juneauflightdeck",
            environment: "production",
            browserSeed: "bseed_org_01",
            sessionId: "sess_jfd_01",
            path: "/juneau-helicopter-tours/uncruise",
            landingPath: "/juneau-helicopter-tours/uncruise",
            utmSource: "google",
            utmMedium: "organic",
            contentFamily: "uncruise",
          },
          {
            logicalEventId: "evt_jfd_xclick_lfse",
            eventType: "cross_site_handoff_clicked",
            occurredAt: isoPlusMin(2),
            site: "juneauflightdeck",
            environment: "production",
            browserSeed: "bseed_org_01",
            sessionId: "sess_jfd_01",
            path: "/juneau-helicopter-tours/uncruise",
            targetSite: "lastfrontiershoreexcursions",
            handoffId: "hndf_jfd_lfse_01",
          },
        ],
      }),
      headers: prodBrowserHeaders("juneauflightdeck.com"),
    });
    assert.equal(jfdCollect.queuedCount, 2);

    // 2. LFSE Weekend in Juneau + Fishing Lodges arrival, guide engagement, printable view, and handoff to CP
    const lfseCollect = await collectAnalyticsRawPayload({
      rawBodyText: JSON.stringify({
        deliveryId: "dlv_lfse_1",
        events: [
          {
            logicalEventId: "evt_lfse_pv_1",
            eventType: "page_viewed",
            occurredAt: isoPlusMin(3),
            site: "lastfrontiershoreexcursions",
            environment: "production",
            browserSeed: "bseed_lfse_01",
            sessionId: "sess_lfse_01",
            path: "/guides/weekend-in-juneau",
            referrer: "https://juneauflightdeck.com/juneau-helicopter-tours/uncruise",
            contentFamily: "weekend_in_juneau",
          },
          {
            logicalEventId: "evt_lfse_arr_1",
            eventType: "cross_site_handoff_arrived",
            occurredAt: isoPlusMin(3),
            site: "lastfrontiershoreexcursions",
            environment: "production",
            browserSeed: "bseed_lfse_01",
            sessionId: "sess_lfse_01",
            path: "/guides/weekend-in-juneau",
            referrer: "https://juneauflightdeck.com/juneau-helicopter-tours/uncruise",
            handoffId: "hndf_jfd_lfse_01",
          },
          {
            logicalEventId: "evt_lfse_pv_2",
            eventType: "page_viewed",
            occurredAt: isoPlusMin(6),
            site: "lastfrontiershoreexcursions",
            environment: "production",
            browserSeed: "bseed_lfse_01",
            sessionId: "sess_lfse_01",
            path: "/southeast-alaska/fishing-lodges",
            navigationType: "spa_route_change",
            contentFamily: "fishing_lodges",
          },
          {
            logicalEventId: "evt_lfse_guide_1",
            eventType: "guide_engaged",
            occurredAt: isoPlusMin(7),
            site: "lastfrontiershoreexcursions",
            environment: "production",
            browserSeed: "bseed_lfse_01",
            sessionId: "sess_lfse_01",
            path: "/southeast-alaska/fishing-lodges",
            contentFamily: "fishing_lodges",
          },
          {
            logicalEventId: "evt_lfse_print_1",
            eventType: "printable_view_opened",
            occurredAt: isoPlusMin(8),
            site: "lastfrontiershoreexcursions",
            environment: "production",
            browserSeed: "bseed_lfse_01",
            sessionId: "sess_lfse_01",
            path: "/southeast-alaska/fishing-lodges",
            contentFamily: "fishing_lodges",
          },
          {
            logicalEventId: "evt_lfse_xclick_cp",
            eventType: "cross_site_handoff_clicked",
            occurredAt: isoPlusMin(9),
            site: "lastfrontiershoreexcursions",
            environment: "production",
            browserSeed: "bseed_lfse_01",
            sessionId: "sess_lfse_01",
            path: "/guides/weekend-in-juneau",
            targetSite: "cruisepromenade",
            handoffId: "hndf_lfse_cp_01",
            contextTokenPresent: true,
          },
        ],
      }),
      headers: prodBrowserHeaders("www.lastfrontiershoreexcursions.com"),
    });
    assert.equal(lfseCollect.queuedCount, 6);

    // 3. Cruise Promenade arrival, planning entry, local draft, template/no-op saves, and persisted trip unification
    const rawPrivateShareCode = "68a1b2c3d4e5f60718293a4b";
    const cpClientCollect = await collectAnalyticsRawPayload({
      rawBodyText: JSON.stringify({
        deliveryId: "dlv_cp_client_1",
        events: [
          {
            logicalEventId: "evt_cp_pv_1",
            eventType: "page_viewed",
            occurredAt: isoPlusMin(10),
            site: "cruisepromenade",
            environment: "production",
            browserSeed: "bseed_cp_org_01",
            sessionId: "sess_cp_org_01",
            path: "/planner",
            referrer: "https://www.lastfrontiershoreexcursions.com/guides/weekend-in-juneau",
            contextTokenPresent: true,
          },
          {
            logicalEventId: "evt_cp_arr_1",
            eventType: "cross_site_handoff_arrived",
            occurredAt: isoPlusMin(10),
            site: "cruisepromenade",
            environment: "production",
            browserSeed: "bseed_cp_org_01",
            sessionId: "sess_cp_org_01",
            path: "/planner",
            referrer: "https://www.lastfrontiershoreexcursions.com/guides/weekend-in-juneau",
            handoffId: "hndf_lfse_cp_01",
            contextTokenPresent: true,
          },
          {
            logicalEventId: "evt_cp_entry_1",
            eventType: "planning_entry_selected",
            occurredAt: isoPlusMin(11),
            site: "cruisepromenade",
            environment: "production",
            browserSeed: "bseed_cp_org_01",
            sessionId: "sess_cp_org_01",
            path: "/planner",
            draftKey: "drk_alaska_trip_01",
            journeyKind: "cruise_sailing",
            physicalSailingId: "norwegian-bliss:2027-07-10",
            travelDateHint: "2027-07-10",
          },
          {
            logicalEventId: "evt_cp_draft_1",
            eventType: "trip_draft_started",
            occurredAt: isoPlusMin(12),
            site: "cruisepromenade",
            environment: "production",
            browserSeed: "bseed_cp_org_01",
            sessionId: "sess_cp_org_01",
            path: "/planner",
            draftKey: "drk_alaska_trip_01",
            journeyKind: "cruise_sailing",
            physicalSailingId: "norwegian-bliss:2027-07-10",
            isTemplateOrHydration: true,
          },
          // Template hydration & no-op saves MUST NOT count as Stage 4 customization!
          {
            logicalEventId: "evt_cp_cust_hydration_ignored",
            eventType: "trip_customized",
            occurredAt: isoPlusMin(13),
            site: "cruisepromenade",
            environment: "production",
            browserSeed: "bseed_cp_org_01",
            sessionId: "sess_cp_org_01",
            path: "/planner",
            draftKey: "drk_alaska_trip_01",
            isTemplateOrHydration: true,
          },
          {
            logicalEventId: "evt_cp_cust_noop_ignored",
            eventType: "trip_customized",
            occurredAt: isoPlusMin(14),
            site: "cruisepromenade",
            environment: "production",
            browserSeed: "bseed_cp_org_01",
            sessionId: "sess_cp_org_01",
            path: "/planner",
            draftKey: "drk_alaska_trip_01",
            isNoOpSave: true,
          },
          ...(["trip_save_attempted", "trip_save_failed", "trip_save_attempted", "trip_save_succeeded"] as const).map((eventType, index) => ({
            logicalEventId: `evt_cp_save_action_${index}`,
            eventType,
            occurredAt: isoPlusMin(14),
            site: "cruisepromenade",
            environment: "production",
            browserSeed: "bseed_cp_org_01",
            sessionId: "sess_cp_org_01",
            path: "/planner",
            draftKey: "drk_alaska_trip_01",
            props: { flow: "private_save" },
          })),
        ],
      }),
      headers: prodBrowserHeaders("cruisepromenade.com"),
    });
    assert.equal(cpClientCollect.queuedCount, 10);
    await runAnalyticsWorker({ nowMs: baseTimeMs + 14 * 60_000 });
    const localOnlyReport = await buildNetworkAndTripAnalyticsReport({
      environment: "production",
      windowPreset: "28d",
      endIso: isoPlusMin(14),
      bypassCache: true,
    });
    assert.equal(localOnlyReport.tripLifecycle?.milestones.stage2_draftStarted, 0);
    assert.equal(localOnlyReport.tripLifecycle?.automaticLocalPlannerStarts, 1);
    assert.deepEqual(localOnlyReport.tripLifecycle?.cpSaveActions, {
      attempted: 2, succeeded: 1, failed: 1,
    });

    // Server-side CP persistence linking draftKey -> tripIdentifier (shareCode), invitation shared, before customization
    const cpServerHeaders = prodBrowserHeaders("cruisepromenade.com", {
      "x-dcc-internal-secret": "test-internal-secret-121",
    });

    await collectAnalyticsRawPayload({
      rawBodyText: JSON.stringify({
        deliveryId: "dlv_cp_srv_persist",
        events: [
          {
            logicalEventId: "evt_cp_persisted_1",
            eventType: "trip_persisted",
            occurredAt: isoPlusMin(15),
            site: "cruisepromenade",
            environment: "production",
            browserSeed: "bseed_cp_org_01",
            sessionId: "sess_cp_org_01",
            path: "/planner",
            draftKey: "drk_alaska_trip_01",
            tripIdentifier: rawPrivateShareCode,
            journeyKind: "cruise_sailing",
            physicalSailingId: "norwegian-bliss:2027-07-10",
            partyHeadcountTotal: 4,
          },
          {
            logicalEventId: "evt_cp_invite_shared_1",
            eventType: "invitation_shared",
            occurredAt: isoPlusMin(16),
            site: "cruisepromenade",
            environment: "production",
            tripIdentifier: rawPrivateShareCode,
            subMilestone: "share_link_published",
          },
        ],
      }),
      headers: cpServerHeaders,
    });

    // Run worker mid-journey to verify Stage 4 === 0 (template/no-op ignored) and Stage 6 === 1 while Stage 7 === 0!
    await runAnalyticsWorker({ nowMs: baseTimeMs + 20 * 60_000 });
    const midReport = await buildNetworkAndTripAnalyticsReport({
      environment: "production",
      windowPreset: "28d",
      endIso: isoPlusMin(25),
      bypassCache: true,
    });
    assert.ok(midReport.tripLifecycle);
    assert.equal(midReport.tripLifecycle.totalDistinctTripUnitsInWindow, 1); // Draft + Persisted unified into 1 trip!
    assert.equal(midReport.tripLifecycle.draftToPersistedLinkedCount, 1);
    assert.equal(midReport.tripLifecycle.milestones.stage2_draftStarted, 1);
    assert.equal(midReport.tripLifecycle.milestones.stage3_tripPersisted, 1);
    assert.equal(midReport.tripLifecycle.milestones.stage4_firstMeaningfulCustomization, 0);
    assert.equal(midReport.tripLifecycle.milestones.stage6_invitationShared, 1);
    assert.equal(midReport.tripLifecycle.milestones.stage7_distinctCompanionsCount, 0);

    // 4. Meaningful customization + 4-dimension confirmation staged -> reviewed_edited -> applied + companion participation + duplicate merge + aged return + seller handoff
    await collectAnalyticsRawPayload({
      rawBodyText: JSON.stringify({
        deliveryId: "dlv_cp_srv_lifecycle_2",
        events: [
          {
            logicalEventId: "evt_cp_real_cust_1",
            eventType: "trip_customized",
            occurredAt: isoPlusMin(30),
            site: "cruisepromenade",
            environment: "production",
            tripIdentifier: rawPrivateShareCode,
            isNoOpSave: false,
            subMilestone: "activities_updated",
          },
          {
            logicalEventId: "evt_cp_conf_staged_1",
            eventType: "confirmation_staged",
            occurredAt: isoPlusMin(35),
            site: "cruisepromenade",
            environment: "production",
            tripIdentifier: rawPrivateShareCode,
            productCode: "6251SHOREXICEWALK",
            confirmationProvenance: {
              extraction: {
                channel: "inbound_email",
                category: "shore_excursion",
                lifecycleIntent: "new",
                extractedFieldsMask: ["title", "operator", "date", "time", "quantity"],
                attachmentSafety: "none",
              },
              travelerReview: {
                state: "unreviewed_staged",
                editedFields: [],
                seatAssignmentMode: "none",
              },
              providerVerification: {
                state: "unverified_document",
                verifiedAtIso: null,
                freshnessAgeSeconds: null,
              },
              dccInference: {
                portSlug: "juneau",
                dayMatchMethod: "exact_date_and_port",
                catalogConfidence: "exact_sku",
                windowFit: "fits_2h_buffer",
              },
            },
          },
          {
            logicalEventId: "evt_cp_conf_edited_1",
            eventType: "confirmation_reviewed_edited",
            occurredAt: isoPlusMin(38),
            site: "cruisepromenade",
            environment: "production",
            tripIdentifier: rawPrivateShareCode,
            confirmationProvenance: {
              extraction: {
                channel: "inbound_email",
                category: "shore_excursion",
                lifecycleIntent: "new",
                extractedFieldsMask: ["title", "operator", "date", "time", "quantity"],
                attachmentSafety: "none",
              },
              travelerReview: {
                state: "reviewed_edited",
                editedFields: ["time", "meeting_point"],
                seatAssignmentMode: "named_slots",
              },
              providerVerification: {
                state: "unverified_document",
                verifiedAtIso: null,
                freshnessAgeSeconds: null,
              },
              dccInference: {
                portSlug: "juneau",
                dayMatchMethod: "exact_date_and_port",
                catalogConfidence: "exact_sku",
                windowFit: "fits_2h_buffer",
              },
            },
          },
          {
            logicalEventId: "evt_cp_conf_applied_1",
            eventType: "confirmation_applied",
            occurredAt: isoPlusMin(40),
            site: "cruisepromenade",
            environment: "production",
            tripIdentifier: rawPrivateShareCode,
            confirmationProvenance: {
              extraction: {
                channel: "inbound_email",
                category: "shore_excursion",
                lifecycleIntent: "new",
                extractedFieldsMask: ["title", "operator", "date", "time", "quantity"],
                attachmentSafety: "none",
              },
              travelerReview: {
                state: "reviewed_edited",
                editedFields: ["time", "meeting_point"],
                seatAssignmentMode: "named_slots",
              },
              providerVerification: {
                state: "unverified_document",
                verifiedAtIso: null,
                freshnessAgeSeconds: null,
              },
              dccInference: {
                portSlug: "juneau",
                dayMatchMethod: "exact_date_and_port",
                catalogConfidence: "exact_sku",
                windowFit: "fits_2h_buffer",
              },
            },
          },
          // Companion claims slot in household party of 4 -> partyHeadcountTotal stays 4!
          {
            logicalEventId: "evt_cp_comp_1",
            eventType: "companion_participated",
            occurredAt: isoPlusMin(60),
            site: "cruisepromenade",
            environment: "production",
            tripIdentifier: rawPrivateShareCode,
            participantRole: "companion_claimed_slot",
            participantKey: "mbr_spouse_slot_2",
            partyHeadcountTotal: 4,
            subMilestone: "claimed_household_slot",
          },
          // Companion accidentally opens duplicate slot, then organizer merges it
          {
            logicalEventId: "evt_cp_comp_dup",
            eventType: "companion_participated",
            occurredAt: isoPlusMin(62),
            site: "cruisepromenade",
            environment: "production",
            tripIdentifier: rawPrivateShareCode,
            participantRole: "companion_self_joined",
            participantKey: "mbr_spouse_dup_temp",
            partyHeadcountTotal: 5,
            subMilestone: "self_joined_board",
          },
          {
            logicalEventId: "evt_cp_comp_merge",
            eventType: "participant_merged",
            occurredAt: isoPlusMin(65),
            site: "cruisepromenade",
            environment: "production",
            tripIdentifier: rawPrivateShareCode,
            participantRole: "organizer",
            participantKey: "mbr_spouse_slot_2",
            mergedFromParticipantKey: "mbr_spouse_dup_temp",
            partyHeadcountTotal: 4,
          },
          // Organizer returns 48 hours (2,880 mins) later in a new session -> qualifies for laterSession AND D1+ aged return!
          {
            logicalEventId: "evt_cp_return_d2",
            eventType: "trip_returned_later",
            occurredAt: isoPlusMin(2880),
            site: "cruisepromenade",
            environment: "production",
            browserSeed: "bseed_cp_org_01",
            sessionId: "sess_cp_org_day2_new",
            tripIdentifier: rawPrivateShareCode,
          },
          // Seller handoff initiated (Stage 9)
          {
            logicalEventId: "evt_cp_handoff_1",
            eventType: "seller_handoff_initiated",
            occurredAt: isoPlusMin(2890),
            site: "cruisepromenade",
            environment: "production",
            browserSeed: "bseed_cp_org_01",
            sessionId: "sess_cp_org_day2_new",
            tripIdentifier: rawPrivateShareCode,
            handoffId: "hndf_viator_juneau_01",
            clickId: "clk_viator_juneau_01",
            provider: "viator",
            productCode: "6251SHOREXICEWALK",
          },
        ],
      }),
      headers: cpServerHeaders,
    });

    // 5. Attempt unauthenticated client `booking_outcome_confirmed` -> MUST fail with 403!
    const spoofedClientReq = new NextRequest("https://destinationcommandcenter.com/api/v2/analytics/collect", {
      method: "POST",
      headers: prodBrowserHeaders("cruisepromenade.com", { "content-type": "application/json" }),
      body: JSON.stringify({
        events: [
          {
            logicalEventId: "evt_spoofed_outcome_999",
            eventType: "booking_outcome_confirmed",
            site: "cruisepromenade",
            environment: "production",
            tripIdentifier: rawPrivateShareCode,
            outcomeType: "confirmed_paid",
            grossAmountUsd: 1200,
          },
        ],
      }),
    });
    const spoofRes = await collectPost(spoofedClientReq);
    assert.equal(spoofRes.status, 403);

    await runAnalyticsWorker({ nowMs: baseTimeMs + 3000 * 60_000 });
    const beforeOutcomeReport = await buildNetworkAndTripAnalyticsReport({
      environment: "production",
      windowPreset: "28d",
      endIso: isoPlusMin(3000),
      bypassCache: true,
    });
    assert.ok(beforeOutcomeReport.tripLifecycle);
    // Confirmation import applied === 1, seller handoff === 1, but confirmed outcome MUST still be 0!
    assert.equal(beforeOutcomeReport.tripLifecycle.milestones.stage5_confirmationApplied, 1);
    assert.equal(beforeOutcomeReport.tripLifecycle.milestones.stage9_sellerHandoffInitiated, 1);
    assert.equal(beforeOutcomeReport.tripLifecycle.milestones.stage10_confirmedOutcome, 0);

    // 6. Now emit genuine server-authenticated booking_outcome_confirmed (affiliate commission settled + GoSno direct MoR paid)
    await collectAnalyticsRawPayload({
      rawBodyText: JSON.stringify({
        events: [
          {
            logicalEventId: "evt_cp_verified_outcome_1",
            eventType: "booking_outcome_confirmed",
            occurredAt: isoPlusMin(2950),
            site: "cruisepromenade",
            environment: "production",
            tripIdentifier: rawPrivateShareCode,
            handoffId: "hndf_viator_juneau_01",
            provider: "viator",
            outcomeType: "commission_settled",
            commissionAmountUsd: 68.4,
            confirmationProvenance: {
              providerVerification: {
                state: "verified_marketplace_webhook",
                verifiedAtIso: isoPlusMin(2950),
                freshnessAgeSeconds: 0,
              },
            },
          },
          {
            logicalEventId: "evt_gosno_mor_paid_1",
            eventType: "booking_outcome_confirmed",
            occurredAt: isoPlusMin(2960),
            site: "gosno",
            environment: "production",
            outcomeType: "confirmed_paid",
            grossAmountUsd: 449,
          },
        ],
      }),
      headers: cpServerHeaders,
    });

    await runAnalyticsWorker({ nowMs: baseTimeMs + 3010 * 60_000 });
    const fullReport = await buildNetworkAndTripAnalyticsReport({
      environment: "production",
      windowPreset: "28d",
      endIso: isoPlusMin(3010),
      bypassCache: true,
    });

    // Verify Traffic Totals across JFD + LFSE + CP
    assert.equal(fullReport.dataStatus, "live_verified");
    assert.ok(fullReport.trafficSummary);
    assert.equal(fullReport.trafficSummary.observedBrowsers, 3);
    assert.equal(fullReport.trafficSummary.pageviews, 4); // 1 JFD + 2 LFSE + 1 CP
    assert.equal(fullReport.trafficSummary.singlePageviewBrowserIds, 2);
    assert.equal(fullReport.trafficSummary.multiPageviewBrowserIds, 1);
    assert.equal(fullReport.trafficSummary.singlePageviewCpPlannerIds, 1);
    assert.match(fullReport.trafficSummary.honestyDisclosures[0] || "", /not verified people/);

    // A partial-hour start must exclude the earlier JFD and LFSE pageviews
    // from every Layer 1 number, not only from browser/session IDs.
    const partialWindow = await buildNetworkAndTripAnalyticsReport({
      environment: "production",
      windowPreset: "28d",
      startIso: isoPlusMin(5),
      endIso: isoPlusMin(3010),
      bypassCache: true,
    });
    assert.equal(partialWindow.trafficSummary?.observedBrowsers, 2);
    assert.equal(partialWindow.trafficSummary?.sessions, 2);
    assert.equal(partialWindow.trafficSummary?.pageviews, 2);
    assert.equal(partialWindow.trafficSummary?.singlePageviewBrowserIds, 2);
    assert.equal(partialWindow.trafficSummary?.multiPageviewBrowserIds, 0);
    assert.equal(partialWindow.trafficSummary?.singlePageviewCpPlannerIds, 1);
    assert.equal(fullReport.trafficSummary.crossSiteHandoffClicks, 2);
    assert.equal(fullReport.trafficSummary.crossSiteHandoffArrivals, 2);
    assert.equal(fullReport.trafficSummary.verifiedDccCtxArrivals, 1);
    assert.equal(fullReport.trafficSummary.sellerHandoffsTotal, 1);

    // Verify Trip Lifecycle Milestones, Household Headcount, Duplicate Merge & Aged Return
    const tl = fullReport.tripLifecycle!;
    assert.equal(tl.totalDistinctTripUnitsInWindow, 1);
    assert.equal(tl.draftToPersistedLinkedCount, 1);
    assert.equal(tl.milestones.stage1_planningEntrySelected, 1);
    assert.equal(tl.milestones.stage2_draftStarted, 1);
    assert.equal(tl.milestones.stage3_tripPersisted, 1);
    assert.equal(tl.milestones.stage4_firstMeaningfulCustomization, 1);
    assert.equal(tl.milestones.stage5_confirmationStaged, 1);
    assert.equal(tl.milestones.stage5_confirmationReviewed, 1);
    assert.equal(tl.milestones.stage5_confirmationApplied, 1);
    assert.equal(tl.milestones.stage6_invitationShared, 1);
    // Duplicate companion slot merged cleanly -> distinct companions === 1, duplicate merges === 1!
    assert.equal(tl.milestones.stage7_distinctCompanionsCount, 1);
    assert.equal(tl.milestones.stage7_duplicateMergesReconciled, 1);
    assert.equal(tl.milestones.stage8_returnedLaterSession, 1);
    assert.equal(tl.milestones.stage9_sellerHandoffInitiated, 1);
    assert.equal(tl.milestones.stage10_confirmedOutcome, 1);

    // Verify party headcount remained 4 in trip state
    const db = getAnalyticsSqliteDb();
    const tripRow = db.prepare("SELECT latest_party_headcount FROM dcc_analytics_trip_state LIMIT 1").get();
    assert.equal(Number(tripRow?.latest_party_headcount), 4);

    // Verify aged cohort denominators: trip is ~50h old -> eligible for D1+ (100%), NOT yet aged 7d -> D7+ is "insufficient_aged_cohort"!
    assert.equal(tl.agedRetentionCohorts.d1Plus.eligiblePersistedTrips, 1);
    assert.equal(tl.agedRetentionCohorts.d1Plus.returnedTrips, 1);
    assert.equal(tl.agedRetentionCohorts.d1Plus.retentionRate, 100);
    assert.equal(tl.agedRetentionCohorts.d7Plus.eligiblePersistedTrips, 0);
    assert.equal(tl.agedRetentionCohorts.d7Plus.retentionRate, "insufficient_aged_cohort");

    // Verify 4-dimension confirmation provenance breakdown
    assert.equal(tl.confirmationProvenanceBreakdown.byExtractionChannel.inbound_email, 1);
    assert.equal(tl.confirmationProvenanceBreakdown.byReviewState.reviewed_edited, 1);
    assert.equal(tl.confirmationProvenanceBreakdown.byProviderVerification.unverified_document, 1);
    assert.equal(tl.confirmationProvenanceBreakdown.byDccDayMatchMethod.exact_date_and_port, 1);

    // Verify strict financial separation: Direct MoR Gross Sales ($449) vs Affiliate Commissions ($68.40) never merged!
    assert.ok(fullReport.financialOutcomesSeparation);
    assert.equal(fullReport.financialOutcomesSeparation.directMorPaidGrossSalesUsd, 449);
    assert.equal(fullReport.financialOutcomesSeparation.verifiedAffiliateCommissionsUsd, 68.4);
  });

  test("121b2. CP interaction sessions require a matching in-window pageview and deduplicate actions", async () => {
    resetTestSqliteStore();
    const headers = new Headers({
      host: "cruisepromenade.com",
      origin: "https://cruisepromenade.com",
      "user-agent": "Mozilla/5.0 (Macintosh; Intel Mac OS X) AppleWebKit/537.36 Chrome/131.0 Safari/537.36",
      "accept-language": "en-US,en;q=0.9",
    });
    const at = "2026-11-21T10:00:00.000Z";
    const events = [
      { logicalEventId: "evt_cp_a_page", eventType: "page_viewed", sessionId: "sess_cp_a_2026", browserSeed: "bseed_cp_a_2026", occurredAt: at },
      { logicalEventId: "evt_cp_b_page", eventType: "page_viewed", sessionId: "sess_cp_b_2026", browserSeed: "bseed_cp_b_2026", occurredAt: at },
      { logicalEventId: "evt_cp_b_action_1", eventType: "guide_engaged", subMilestone: "explicit_interaction", sessionId: "sess_cp_b_2026", browserSeed: "bseed_cp_b_2026", occurredAt: at },
      { logicalEventId: "evt_cp_b_action_2", eventType: "guide_engaged", subMilestone: "explicit_interaction", sessionId: "sess_cp_b_2026", browserSeed: "bseed_cp_b_2026", occurredAt: at },
      // An action without a pageview must not be mistaken for an observed visit.
      { logicalEventId: "evt_cp_c_action", eventType: "guide_engaged", subMilestone: "explicit_interaction", sessionId: "sess_cp_c_2026", browserSeed: "bseed_cp_c_2026", occurredAt: at },
    ].map((event) => ({ ...event, site: "cruisepromenade", path: "/hosted-cruises" }));
    const result = await collectAnalyticsRawPayload({
      rawBodyText: JSON.stringify({ deliveryId: "dlv_cp_interaction_test", events }),
      headers,
    });
    assert.equal(result.queuedCount, 5);
    await runAnalyticsWorker({ nowMs: Date.parse("2026-11-21T10:05:00.000Z") });
    const report = await buildNetworkAndTripAnalyticsReport({
      environment: "production",
      windowPreset: "24h",
      startIso: "2026-11-21T09:00:00.000Z",
      endIso: "2026-11-21T10:10:00.000Z",
      bypassCache: true,
    });
    assert.equal(report.trafficSummary?.observedBrowsers, 2);
    assert.equal(report.trafficSummary?.cpInteractionBackedSessions, 1);
    assert.equal(report.trafficSummary?.guideEngagements, 0);
    assert.equal(report.trafficSummary?.cpInteractionMeasurementStartedAt, at);
    const before = await buildNetworkAndTripAnalyticsReport({
      environment: "production",
      windowPreset: "24h",
      startIso: "2026-11-21T08:00:00.000Z",
      endIso: "2026-11-21T09:59:59.000Z",
      bypassCache: true,
    });
    assert.equal(before.trafficSummary?.cpInteractionBackedSessions, 0);
    assert.equal(before.trafficSummary?.cpInteractionMeasurementStartedAt, null);
  });

  test("121c. Retry idempotency vs genuine repeated actions, cold-start closed-window determinism, and late-arriving event rollup healing", async () => {
    resetTestSqliteStore();

    const browserHeaders = new Headers({
      host: "www.lastfrontiershoreexcursions.com",
      origin: "https://www.lastfrontiershoreexcursions.com",
      "accept-language": "en-US,en;q=0.9",
      "user-agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/131.0.0.0",
    });

    const singleRetryPayload = JSON.stringify({
      deliveryId: "dlv_retry_test",
      events: [
        {
          logicalEventId: "evt_idem_fixed_001",
          eventType: "page_viewed",
          occurredAt: "2026-11-18T10:15:00.000Z",
          site: "lastfrontiershoreexcursions",
          environment: "production",
          browserSeed: "bseed_idem_1",
          sessionId: "sess_idem_1",
          path: "/ports/juneau",
        },
      ],
    });

    // Deliver exact same logicalEventId 3 times (simulating client timeout + 2 retries)
    const r1 = await collectAnalyticsRawPayload({ rawBodyText: singleRetryPayload, headers: browserHeaders });
    const r2 = await collectAnalyticsRawPayload({ rawBodyText: singleRetryPayload, headers: browserHeaders });
    const r3 = await collectAnalyticsRawPayload({ rawBodyText: singleRetryPayload, headers: browserHeaders });
    assert.equal(r1.queuedCount, 1);
    assert.equal(r2.queuedCount, 0);
    assert.equal(r2.deduplicatedCount, 1);
    assert.equal(r3.deduplicatedCount, 1);

    // Deliver a genuine second pageview with a distinct logicalEventId
    await collectAnalyticsRawPayload({
      rawBodyText: JSON.stringify({
        events: [
          {
            logicalEventId: "evt_genuine_second_002",
            eventType: "page_viewed",
            occurredAt: "2026-11-18T10:18:00.000Z",
            site: "lastfrontiershoreexcursions",
            environment: "production",
            browserSeed: "bseed_idem_1",
            sessionId: "sess_idem_1",
            path: "/ports/skagway",
          },
        ],
      }),
      headers: browserHeaders,
    });

    await runAnalyticsWorker({ nowMs: Date.parse("2026-11-18T12:00:00.000Z") });

    const warmReport = await buildNetworkAndTripAnalyticsReport({
      environment: "production",
      windowPreset: "24h",
      endIso: "2026-11-18T12:00:00.000Z",
      asOfWatermarkIso: "2026-11-18T12:00:00.000Z",
      bypassCache: true,
    });
    assert.equal(warmReport.trafficSummary?.observedBrowsers, 1);
    assert.equal(warmReport.trafficSummary?.pageviews, 2); // 1 from 3x retried + 1 genuine repeat = 2!

    // Cold-start determinism: close SQLite handle + clear in-memory caches, reopen fresh instance on same watermark
    closeAndResetAnalyticsDbForTests(false);
    clearReportMemorySnapshotsForTests();

    const coldReport = await buildNetworkAndTripAnalyticsReport({
      environment: "production",
      windowPreset: "24h",
      endIso: "2026-11-18T12:00:00.000Z",
      asOfWatermarkIso: "2026-11-18T12:00:00.000Z",
      bypassCache: true,
    });
    assert.deepEqual(coldReport.trafficSummary, warmReport.trafficSummary);
    assert.deepEqual(coldReport.sites, warmReport.sites);

    // Late-arriving event rollup healing: watermark is at 12:00Z, now an offline tab flushes an event from 08:30Z
    await collectAnalyticsRawPayload({
      rawBodyText: JSON.stringify({
        events: [
          {
            logicalEventId: "evt_late_arrival_0830",
            eventType: "page_viewed",
            occurredAt: "2026-11-18T08:30:00.000Z",
            site: "lastfrontiershoreexcursions",
            environment: "production",
            browserSeed: "bseed_late_2",
            sessionId: "sess_late_2",
            path: "/ports/sitka",
          },
        ],
      }),
      headers: browserHeaders,
    });

    const lateRun = await runAnalyticsWorker({ nowMs: Date.parse("2026-11-18T12:05:00.000Z") });
    assert.equal(lateRun.lateEventsReconciledCount, 1);

    const healedReport = await buildNetworkAndTripAnalyticsReport({
      environment: "production",
      windowPreset: "24h",
      endIso: "2026-11-18T12:05:00.000Z",
      bypassCache: true,
    });
    assert.equal(healedReport.trafficSummary?.observedBrowsers, 2);
    assert.equal(healedReport.trafficSummary?.pageviews, 3);
  });

  test("121d. Bot, prefetch, outbound crawler GET, QA, and Preview .vercel.app spoofing isolation + legacy 24,036 click-only fix", async () => {
    resetTestSqliteStore();

    // 1. Known bot (Googlebot)
    await collectAnalyticsRawPayload({
      rawBodyText: JSON.stringify({
        events: [
          {
            logicalEventId: "evt_bot_1",
            eventType: "page_viewed",
            occurredAt: "2026-11-19T01:00:00.000Z",
            site: "juneauflightdeck",
            environment: "production",
            browserSeed: "bseed_googlebot",
            sessionId: "sess_bot",
            path: "/",
          },
        ],
      }),
      headers: new Headers({
        host: "juneauflightdeck.com",
        "user-agent": "Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)",
      }),
    });

    // 2. Next.js router prefetch
    await collectAnalyticsRawPayload({
      rawBodyText: JSON.stringify({
        events: [
          {
            logicalEventId: "evt_prefetch_1",
            eventType: "page_viewed",
            occurredAt: "2026-11-19T01:01:00.000Z",
            site: "cruisepromenade",
            environment: "production",
            browserSeed: "bseed_prefetch",
            sessionId: "sess_prefetch",
            path: "/ports/juneau",
          },
        ],
      }),
      headers: new Headers({
        host: "cruisepromenade.com",
        "user-agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/131.0.0.0",
        "next-router-prefetch": "1",
      }),
    });

    // 3. Preview .vercel.app host attempting to spoof environment: "production"
    await collectAnalyticsRawPayload({
      rawBodyText: JSON.stringify({
        events: [
          {
            logicalEventId: "evt_preview_spoof_1",
            eventType: "page_viewed",
            occurredAt: "2026-11-19T01:02:00.000Z",
            site: "cruisepromenade",
            environment: "production",
            browserSeed: "bseed_preview_dev",
            sessionId: "sess_preview_dev",
            path: "/planner",
          },
        ],
      }),
      headers: new Headers({
        host: "cruisepromenade-git-feat-preview.vercel.app",
        origin: "https://cruisepromenade-git-feat-preview.vercel.app",
        "accept-language": "en-US,en;q=0.9",
        "user-agent": "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) Chrome/131.0.0.0",
      }),
    });

    // 4. QA query param (`?qa=1`) on Production host
    await collectAnalyticsRawPayload({
      rawBodyText: JSON.stringify({
        events: [
          {
            logicalEventId: "evt_qa_param_1",
            eventType: "page_viewed",
            occurredAt: "2026-11-19T01:03:00.000Z",
            site: "lastfrontiershoreexcursions",
            environment: "production",
            browserSeed: "bseed_qa_tester",
            sessionId: "sess_qa_tester",
            path: "/southeast-alaska/fishing-lodges?qa=1",
          },
        ],
      }),
      headers: new Headers({
        host: "www.lastfrontiershoreexcursions.com",
        "accept-language": "en-US,en;q=0.9",
        "user-agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/131.0.0.0",
      }),
    });

    // 5. Outbound /go/out GET crawled without _dcc_aid cookie -> preserves 302 Viator attribution & 0 human visitors!
    const goRes = await goOutGet(
      new Request(
        "https://destinationcommandcenter.com/go/out?u=https%3A%2F%2Fwww.viator.com%2Ftours%2FJuneau%2FWhale%2Fd941-6251SHOREXICEWALK&port=juneau&product=6251SHOREXICEWALK",
        {
          headers: {
            "x-forwarded-host": "destinationcommandcenter.com",
            "user-agent": "Mozilla/5.0 (compatible; AhrefsBot/7.0; +http://ahrefs.com/robot/)",
          },
        },
      ),
    );
    await flushServerlessAfterTasks();
    assert.equal(goRes.status, 302);
    const redirectLoc = goRes.headers.get("location") || "";
    assert.match(redirectLoc, /viator\.com/);
    assert.match(redirectLoc, /pid=/);
    assert.match(redirectLoc, /mcid=/);

    await runAnalyticsWorker({ nowMs: Date.parse("2026-11-19T23:55:00.000Z") });

    const prodReport = await buildNetworkAndTripAnalyticsReport({
      environment: "production",
      windowPreset: "24h",
      endIso: "2026-11-19T23:59:59.000Z",
      bypassCache: true,
    });
    // Zero human visitors or pageviews in Production from bot, prefetch, QA, or Preview-spoofed events!
    assert.equal(prodReport.trafficSummary?.observedBrowsers, 0);
    assert.equal(prodReport.trafficSummary?.pageviews, 0);
    // The /go/out request above is stamped at runtime, outside this historical 24h window.\n    // Only the fixture's dated bot event belongs in this exact time slice.\n    assert.equal(prodReport.trafficHygieneAndExclusions?.knownBotEvents, 1);
    assert.equal(prodReport.trafficHygieneAndExclusions?.suspectedAutomationAndPrefetchEvents, 1);
    assert.equal(prodReport.trafficHygieneAndExclusions?.qaOrSyntheticEvents, 1);

    // Preview report accurately captures the Preview-origin event!
    const previewReport = await buildNetworkAndTripAnalyticsReport({
      environment: "preview",
      windowPreset: "24h",
      endIso: "2026-11-19T23:59:59.000Z",
      bypassCache: true,
    });
    assert.equal(previewReport.trafficSummary?.observedBrowsers, 1);
    assert.equal(previewReport.trafficSummary?.pageviews, 1);

    // Also verify legacy portfolioFunnelReport no longer inflates uniqueVisitors with click-only / recommendation / bot rows
    const mockLedger: DurableLedgerState = {
      schemaVersion: "dcc-durable-transactional-store/1.0",
      txSequence: 1,
      updatedAt: "2026-11-19T01:00:00.000Z",
      funnelVisitorsById: {
        vis_real_1: {
          visitorId: "vis_real_1",
          surface: "destinationcommandcenter.com",
          sourcePage: "/juneau",
          firstSeenAt: "2026-11-18T12:00:00.000Z",
          lastSeenAt: "2026-11-18T12:05:00.000Z",
          visitCount: 2,
          trafficClass: "production",
          isTest: false,
        } as unknown as DurableLedgerState["funnelVisitorsById"][string],
      },
      opaqueClicksById: {
        clk_unclicked_rec: {
          clickId: "clk_unclicked_rec",
          handoffId: "hf_rec_1",
          recordStage: "recommendation",
          originatingSite: "destinationcommandcenter.com",
          provider: "viator",
          productCode: "6251SHOREXICEWALK",
          createdAt: "2026-11-18T12:01:00.000Z",
          trafficClass: "production",
          isTest: false,
        } as unknown as DurableLedgerState["opaqueClicksById"][string],
        clk_bot_crawler: {
          clickId: "clk_bot_crawler",
          handoffId: "hf_bot_1",
          recordStage: "handoff",
          userAgent: "Mozilla/5.0 (compatible; Googlebot/2.1)",
          originatingSite: "destinationcommandcenter.com",
          provider: "viator",
          productCode: "6251SHOREXICEWALK",
          createdAt: "2026-11-18T12:02:00.000Z",
          trafficClass: "production",
          isTest: false,
        } as unknown as DurableLedgerState["opaqueClicksById"][string],
        clk_orphan_no_visitor: {
          clickId: "clk_orphan_no_visitor",
          handoffId: "hf_orphan_1",
          recordStage: "handoff",
          visitorId: null,
          originatingSite: "destinationcommandcenter.com",
          provider: "viator",
          productCode: "6251SHOREXICEWALK",
          createdAt: "2026-11-18T12:03:00.000Z",
          followedAt: "2026-11-18T12:03:01.000Z",
          trafficClass: "production",
          isTest: false,
        } as unknown as DurableLedgerState["opaqueClicksById"][string],
      },
      opaqueClickIdsByHandoffId: {},
      reconciliationByDedupeKey: {},
      placementApprovalsById: {},
      stewardReviewCasesById: {},
      stewardVehiclePatchesById: {},
      stewardPublicTimeline: [],
    };
    const reconciledLegacy = await buildUnifiedPortfolioFunnelReport({
      windowPreset: "7d",
      nowIso: "2026-11-19T02:00:00.000Z",
      ledgerStateOverride: mockLedger,
    });
    assert.equal(reconciledLegacy.totals.outboundClicks.checkoutReferrals, 1); // rec + bot excluded!
    assert.equal(reconciledLegacy.totals.clickOnlyHandoffSessionsCount, 1);
    // Click-only row without visitorId is separated into clickOnlyHandoffSessionsCount, NOT added to uniqueVisitors!
    assert.ok(!reconciledLegacy.reconciliation.visitorsAndPageviews.portfolioUniqueVisitors.toString().includes("clk_vis"));
  });

  test("121e. Zero-leak privacy redaction audit and authenticated trip_deleted tombstone purge", async () => {
    resetTestSqliteStore();

    const secretShareCode = "99f8e7d6c5b4a39281706f5e";
    const sanitizedPath1 = sanitizeAnalyticsPath(
      `/p/${secretShareCode}?share=${secretShareCode}&ctx=dcc_ctx_SECRET999#token=ORG_SECRET_TOKEN`,
    );
    const sanitizedPath2 = sanitizeAnalyticsPath(
      `/organizer/${secretShareCode}/settings#claim=CLAIM_SECRET_123`,
    );
    const hostedPublicPath = sanitizeAnalyticsPath("/organizer/hosted/alaska-pride-2027");

    assert.equal(sanitizedPath1, "/p/[redacted]");
    assert.equal(sanitizedPath2, "/organizer/[redacted]/settings");
    assert.equal(hostedPublicPath, "/organizer/hosted/alaska-pride-2027");

    const safeProps = sanitizeAnalyticsProps({
      shareCode: secretShareCode,
      organizerToken: "org_tok_SECRET123",
      email: "traveler.secret@example.com",
      cabinNumber: "Cabin 9104",
      weightLb: 195,
      travelDate: "2027-08-19",
      freeText: "Contact alice.smith@example.com or (907) 555-0144 for Cabin 9104 Conf #VTR-774411",
      surface: "juneau_guide",
    });
    assert.equal(safeProps.surface, "juneau_guide");
    assert.equal(Object.keys(safeProps).includes("shareCode"), false);
    assert.equal(Object.keys(safeProps).includes("organizerToken"), false);
    assert.equal(Object.keys(safeProps).includes("email"), false);
    assert.equal(Object.keys(safeProps).includes("cabinNumber"), false);
    assert.equal(Object.keys(safeProps).includes("weightLb"), false);
    assert.equal(Object.keys(safeProps).includes("travelDate"), false);

    assert.equal(
      bucketizeTravelDateHint("2027-08-19", "2026-11-19T00:00:00.000Z"),
      "181_365d",
    );

    const srvHeaders = new Headers({
      host: "cruisepromenade-preview.vercel.app",
      "user-agent": "Mozilla/5.0 Chrome/131.0.0.0",
      "x-dcc-internal-secret": "test-internal-secret-121",
    });

    await collectAnalyticsRawPayload({
      rawBodyText: JSON.stringify({
        events: [
          {
            logicalEventId: "evt_priv_persist_1",
            eventType: "trip_persisted",
            occurredAt: "2026-11-19T03:00:00.000Z",
            site: "cruisepromenade",
            path: `/p/${secretShareCode}?share=${secretShareCode}#token=SECRET_ORG_TOK`,
            tripIdentifier: secretShareCode,
            travelDateHint: "2027-08-19",
            props: {
              shareCode: secretShareCode,
              email: "bob@example.com",
              note: "Reservation #ABC-998877 Cabin 4012",
              surface: "planner_save",
            },
          },
        ],
      }),
      headers: srvHeaders,
    });

    await runAnalyticsWorker({ nowMs: Date.parse("2026-11-19T03:05:00.000Z") });

    const db = getAnalyticsSqliteDb();
    const queueDump = JSON.stringify(db.prepare("SELECT * FROM dcc_analytics_ingest_queue").all());
    const eventsDump = JSON.stringify(db.prepare("SELECT * FROM dcc_analytics_events").all());
    const tripDump = JSON.stringify(db.prepare("SELECT * FROM dcc_analytics_trip_state").all());

    for (const forbidden of [
      secretShareCode,
      "SECRET_ORG_TOK",
      "bob@example.com",
      "ABC-998877",
      "4012",
      "2027-08-19",
    ]) {
      assert.equal(queueDump.includes(forbidden), false, `Queue leaked ${forbidden}`);
      assert.equal(eventsDump.includes(forbidden), false, `Events leaked ${forbidden}`);
      assert.equal(tripDump.includes(forbidden), false, `Trip state leaked ${forbidden}`);
    }

    // Verify trip_deleted tombstones and purges per-trip state
    assert.equal(
      Number(db.prepare("SELECT COUNT(*) AS cnt FROM dcc_analytics_trip_state").get()?.cnt),
      1,
    );
    await collectAnalyticsRawPayload({
      rawBodyText: JSON.stringify({
        events: [
          {
            logicalEventId: "evt_priv_delete_1",
            eventType: "trip_deleted",
            occurredAt: "2026-11-19T03:10:00.000Z",
            site: "cruisepromenade",
            tripIdentifier: secretShareCode,
          },
        ],
      }),
      headers: srvHeaders,
    });
    await runAnalyticsWorker({ nowMs: Date.parse("2026-11-19T03:12:00.000Z") });
    assert.equal(
      Number(db.prepare("SELECT COUNT(*) AS cnt FROM dcc_analytics_trip_state").get()?.cnt),
      0,
    );
    assert.equal(
      Number(
        db
          .prepare(
            "SELECT COUNT(*) AS cnt FROM dcc_analytics_tombstones WHERE target_type = 'trip'",
          )
          .get()?.cnt,
      ),
      1,
    );
  });

  test("121f. Backpressure priority shedding, dead-letter isolation, kill switch, outage fallback (never 0s), admin auth gate, and synthetic QA purge", async () => {
    resetTestSqliteStore();
    const db = getAnalyticsSqliteDb();

    // 1. Backpressure: ceiling=2 sheds 3rd ordinary traffic event, but admits high-value trip_lifecycle event (1.2x = ceil/floor -> let's use maxQueueDepth=5 so 1.2x=6!)
    const makeTrafficRec = (id: string) => ({
      logicalEventId: id,
      deliveryId: "dlv_bp",
      schemaVersion: "dcc.analytics.v2",
      eventType: "page_viewed" as const,
      layer: "traffic" as const,
      environment: "preview" as const,
      siteId: "cruisepromenade" as const,
      rawSiteInput: "cruisepromenade",
      trafficClass: "observed_browser" as const,
      classificationReason: "valid_browser",
      occurredAt: "2026-11-19T04:00:00.000Z",
      receivedAt: "2026-11-19T04:00:00.000Z",
      reportingSubjectId: "rsub_v1_abcdef0123456789abcdef0123456789",
      keyVersion: 1,
      sessionKey: "asess_v1_abcdef0123456789abcdef01",
      navigationType: "initial_load",
      canonicalPath: "/ports/juneau",
      landingPath: "/ports/juneau",
      referrerDomain: null,
      utmSource: null,
      utmMedium: null,
      utmCampaign: null,
      contentFamily: "cruise_sailing" as const,
      handoffId: null,
      clickId: null,
      continuityTier: "none" as const,
      targetSiteId: null,
      provider: null,
      productCode: null,
      physicalSailingId: null,
      hostedDepartureId: null,
      journeyKind: null,
      draftKeyHash: null,
      analyticsTripKey: null,
      participantRole: null,
      participantKey: null,
      mergedFromParticipantKey: null,
      partyHeadcountTotal: null,
      subMilestone: null,
      isTemplateOrHydration: false,
      isNoOpSave: false,
      leadTimeBucket: null,
      confirmationProvenance: null,
      outcomeType: null,
      grossAmountUsd: null,
      commissionAmountUsd: null,
      props: {},
    });

    const bpBatch = await enqueueNormalizedAnalyticsBatch({
      maxQueueDepth: 5,
      records: [
        makeTrafficRec("bp_1"),
        makeTrafficRec("bp_2"),
        makeTrafficRec("bp_3"),
        makeTrafficRec("bp_4"),
        makeTrafficRec("bp_5"),
        makeTrafficRec("bp_6_dropped_traffic"),
        {
          ...makeTrafficRec("bp_7_preserved_trip_lifecycle"),
          eventType: "trip_persisted",
          layer: "trip_lifecycle",
          analyticsTripKey: "atk_v1_0123456789abcdef0123456789abcdef",
        },
      ],
    });
    assert.equal(bpBatch.queuedCount, 6); // 5 traffic + 1 prioritized trip_lifecycle!
    assert.equal(bpBatch.droppedBackpressureCount, 1); // ordinary traffic shed cleanly!

    // 2. Inject a corrupt poison-pill queue row and verify 3 retries -> dead_letter without blocking valid rows
    db.prepare(
      `INSERT INTO dcc_analytics_ingest_queue (
         logical_event_id, environment, site_id, event_type, traffic_class,
         occurred_at, received_at, status, attempts, payload_json
       ) VALUES ('poison_pill_row', 'preview', 'cruisepromenade', 'page_viewed', 'observed_browser',
                 '2026-11-19T04:01:00.000Z', '2026-11-19T04:01:00.000Z', 'queued', 0, '{corrupt_json')`,
    ).run();

    await runAnalyticsWorker({ nowMs: Date.parse("2026-11-19T04:05:00.000Z") });
    await runAnalyticsWorker({ nowMs: Date.parse("2026-11-19T04:06:00.000Z") });
    await runAnalyticsWorker({ nowMs: Date.parse("2026-11-19T04:07:00.000Z") });

    const poisonRow = db
      .prepare("SELECT status, attempts FROM dcc_analytics_ingest_queue WHERE logical_event_id = 'poison_pill_row'")
      .get();
    assert.equal(poisonRow?.status, "dead_letter");
    assert.equal(Number(poisonRow?.attempts), 3);

    const exec = await getAnalyticsExecutor();
    const counters = await readAnalyticsHealthCounters(exec);
    assert.equal(counters.deadLetterTotal, 1);
    assert.equal(counters.processedTotal, 6); // All 6 valid events processed cleanly!

    // 3. Kill switch returns 202 immediately without writing to store
    process.env.DCC_ANALYTICS_KILL_SWITCH = "1";
    const ksRes = await collectAnalyticsRawPayload({
      rawBodyText: JSON.stringify({
        events: [
          {
            logicalEventId: "evt_ks_1",
            eventType: "page_viewed",
            site: "cruisepromenade",
          },
        ],
      }),
      headers: new Headers({ "user-agent": "Mozilla/5.0 Chrome/131.0.0.0" }),
    });
    assert.equal(ksRes.status, 202);
    assert.equal(ksRes.queuedCount, 0);
    delete process.env.DCC_ANALYTICS_KILL_SWITCH;

    // 4. Prime last-good snapshot, then simulate store outage -> returns stale_last_good_snapshot, and when cleared returns honest "unavailable" (never 0s!)
    const goodPreview = await buildNetworkAndTripAnalyticsReport({
      environment: "preview",
      windowPreset: "24h",
      endIso: "2026-11-19T04:10:00.000Z",
    });
    assert.equal(goodPreview.dataStatus, "live_verified");
    assert.equal(goodPreview.trafficSummary?.pageviews, 5);

    setSimulateAnalyticsStoreOutageForTests(true);
    const fallbackPreview = await buildNetworkAndTripAnalyticsReport({
      environment: "preview",
      windowPreset: "24h",
      endIso: "2026-11-19T04:10:00.000Z",
    });
    assert.equal(fallbackPreview.dataStatus, "stale_last_good_snapshot");
    assert.equal(fallbackPreview.trafficSummary?.pageviews, 5);

    clearReportMemorySnapshotsForTests();
    const unavailPreview = await buildNetworkAndTripAnalyticsReport({
      environment: "preview",
      windowPreset: "24h",
      endIso: "2026-11-19T04:10:00.000Z",
    });
    assert.equal(unavailPreview.dataStatus, "unavailable");
    assert.equal(unavailPreview.ok, false);
    assert.equal(unavailPreview.trafficSummary, null);
    assert.equal(unavailPreview.tripLifecycle, null);
    setSimulateAnalyticsStoreOutageForTests(false);

    // 5. Admin report API enforces fail-closed 401 on unauthenticated requests and 200 with internal secret
    const unauthAdminRes = await adminReportGet(
      new NextRequest("https://destinationcommandcenter.com/api/admin/analytics/report?env=preview"),
    );
    assert.equal(unauthAdminRes.status, 401);

    const authAdminRes = await adminReportGet(
      new NextRequest("https://destinationcommandcenter.com/api/admin/analytics/report?env=preview&window=24h", {
        headers: { "x-dcc-internal-secret": "test-internal-secret-121" },
      }),
    );
    assert.equal(authAdminRes.status, 200);

    // 6. Synthetic QA labeling & purge leaves genuine records untouched
    await collectAnalyticsRawPayload({
      rawBodyText: JSON.stringify({
        events: [
          {
            logicalEventId: "evt_synth_purge_me",
            eventType: "page_viewed",
            occurredAt: "2026-11-19T04:12:00.000Z",
            site: "cruisepromenade",
            isSyntheticSample: true,
          },
        ],
      }),
      headers: new Headers({
        host: "cruisepromenade-preview.vercel.app",
        "user-agent": "Mozilla/5.0 Chrome/131.0.0.0",
      }),
    });
    await runAnalyticsWorker({ nowMs: Date.parse("2026-11-19T04:15:00.000Z") });

    const purged = await purgeSyntheticOrExpiredAnalyticsRecords({
      environment: "preview",
      onlyQaOrSynthetic: true,
    });
    assert.equal(purged.deletedEventsCount, 1);
    const remainingGenuine = db
      .prepare("SELECT COUNT(*) AS cnt FROM dcc_analytics_events WHERE environment = 'preview' AND traffic_class = 'observed_browser'")
      .get();
    assert.equal(Number(remainingGenuine?.cnt), 6);

    // 7. Per-site runtime disable halts only the targeted site while allowing other sites
    const disabledControls = await setAnalyticsRuntimeControls({
      disabledSites: ["gosno"],
      actor: "suite-121",
    });
    assert.deepEqual(disabledControls.disabledSites, ["gosno"]);

    const gosnoBlocked = await collectAnalyticsRawPayload({
      rawBodyText: JSON.stringify({
        events: [
          {
            logicalEventId: "evt_gosno_blocked_runtime_1",
            eventType: "page_viewed",
            occurredAt: "2026-11-19T04:16:00.000Z",
            site: "gosno.co",
            path: "/ski-shuttle",
          },
        ],
      }),
      headers: new Headers({
        host: "gosno-preview.vercel.app",
        "user-agent": "Mozilla/5.0 Chrome/131.0.0.0",
      }),
    });
    assert.equal(gosnoBlocked.accepted, false);
    assert.equal(gosnoBlocked.reason, "site_disabled_runtime");
    assert.equal(gosnoBlocked.queuedCount, 0);

    const parrAllowed = await collectAnalyticsRawPayload({
      rawBodyText: JSON.stringify({
        events: [
          {
            logicalEventId: "evt_parr_allowed_runtime_1",
            eventType: "page_viewed",
            occurredAt: "2026-11-19T04:16:05.000Z",
            site: "partyatredrocks",
            path: "/book-shuttle",
          },
        ],
      }),
      headers: new Headers({
        host: "partyatredrocks-preview.vercel.app",
        "user-agent": "Mozilla/5.0 Chrome/131.0.0.0",
      }),
    });
    assert.equal(parrAllowed.accepted, true);
    assert.equal(parrAllowed.queuedCount, 1);

    await setAnalyticsRuntimeControls({
      disabledSites: [],
      actor: "suite-121-restore",
    });
  });

  test("121g. Event/sub-milestone breakdown, 4-track downstream separation, sessionless handoff split, and QA/cutoff filtering", async () => {
    resetTestSqliteStore();
    const realUa = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/131.0.0.0";

    // Pre-cutoff event at 15:50Z (should be excluded when startIso=2026-12-01T15:54:08Z)
    await collectAnalyticsRawPayload({
      rawBodyText: JSON.stringify({
        events: [
          {
            logicalEventId: "evt_pre_cutoff_pv",
            eventType: "page_viewed",
            occurredAt: "2026-12-01T15:50:00.000Z",
            site: "cruisepromenade.com",
            browserSeed: "bseed_pre_cutoff_01",
            sessionId: "sess_pre_cutoff_01",
            path: "/sailings",
          },
        ],
      }),
      headers: new Headers({
        host: "cruisepromenade.com",
        origin: "https://cruisepromenade.com",
        "user-agent": realUa,
        "accept-language": "en-US,en;q=0.9",
      }),
    });

    // Session 1 (>= t0=15:54:08Z): hosted sailing visit + claim click + persisted claim + auto-hydration no-op
    await collectAnalyticsRawPayload({
      rawBodyText: JSON.stringify({
        events: [
          {
            logicalEventId: "evt_s1_pv",
            eventType: "page_viewed",
            occurredAt: "2026-12-01T16:30:10.000Z",
            site: "cruisepromenade.com",
            browserSeed: "bseed_real_traveler_01",
            sessionId: "sess_real_traveler_01",
            path: "/hosted-cruises/sixthman/the-rock-boat-2027",
            contentFamily: "hosted_group",
          },
          {
            logicalEventId: "evt_s1_intent_click",
            eventType: "guide_engaged",
            subMilestone: "sailing_intent_claim_clicked",
            occurredAt: "2026-12-01T16:30:18.000Z",
            site: "cruisepromenade.com",
            browserSeed: "bseed_real_traveler_01",
            sessionId: "sess_real_traveler_01",
            path: "/hosted-cruises/sixthman/the-rock-boat-2027",
            contentFamily: "hosted_group",
          },
          {
            logicalEventId: "evt_s1_explicit",
            eventType: "guide_engaged",
            subMilestone: "explicit_interaction",
            occurredAt: "2026-12-01T16:30:18.010Z",
            site: "cruisepromenade.com",
            browserSeed: "bseed_real_traveler_01",
            sessionId: "sess_real_traveler_01",
            path: "/hosted-cruises/sixthman/the-rock-boat-2027",
            contentFamily: "hosted_group",
          },
          {
            logicalEventId: "evt_s1_claim_created",
            eventType: "guide_engaged",
            subMilestone: "sailing_self_claim_created",
            occurredAt: "2026-12-01T16:30:19.000Z",
            site: "cruisepromenade.com",
            browserSeed: "bseed_real_traveler_01",
            sessionId: "sess_real_traveler_01",
            path: "/hosted-cruises/sixthman/the-rock-boat-2027",
            contentFamily: "cruise_sailing",
          },
          {
            logicalEventId: "evt_s1_auto_draft",
            eventType: "trip_customized",
            subMilestone: "local_draft_saved",
            isTemplateOrHydration: true,
            isNoOpSave: true,
            occurredAt: "2026-12-01T16:30:22.000Z",
            site: "cruisepromenade.com",
            browserSeed: "bseed_real_traveler_01",
            sessionId: "sess_real_traveler_01",
            path: "/planner",
            contentFamily: "cruise_sailing",
          },
        ],
      }),
      headers: new Headers({
        host: "cruisepromenade.com",
        origin: "https://cruisepromenade.com",
        "user-agent": realUa,
        "accept-language": "en-US,en;q=0.9",
      }),
    });

    // Session 2 (>= t_tours_r1=20:17:30Z): adds a verified tour idea + clicks Viator checkout
    await collectAnalyticsRawPayload({
      rawBodyText: JSON.stringify({
        events: [
          {
            logicalEventId: "evt_s2_tour_added",
            eventType: "trip_customized",
            subMilestone: "port_tour_idea_added",
            isTemplateOrHydration: false,
            isNoOpSave: false,
            provider: "viator",
            productCode: "14856P7",
            occurredAt: "2026-12-01T20:25:00.000Z",
            site: "cruisepromenade.com",
            browserSeed: "bseed_real_traveler_02",
            sessionId: "sess_real_traveler_02",
            path: "/planner/day/3",
            contentFamily: "cruise_sailing",
          },
          {
            logicalEventId: "evt_s2_tour_checkout",
            eventType: "seller_handoff_initiated",
            subMilestone: "open_port_tour_idea_checkout",
            provider: "viator",
            productCode: "14856P7",
            occurredAt: "2026-12-01T20:25:10.000Z",
            site: "cruisepromenade.com",
            browserSeed: "bseed_real_traveler_02",
            sessionId: "sess_real_traveler_02",
            path: "/planner/day/3",
            contentFamily: "cruise_sailing",
          },
        ],
      }),
      headers: new Headers({
        host: "cruisepromenade.com",
        origin: "https://cruisepromenade.com",
        "user-agent": realUa,
        "accept-language": "en-US,en;q=0.9",
      }),
    });

    // Sessionless server /go/out handoff (no browserSeed -> unclassified_non_pageview) + Authenticated Confirmed Booking + QA probe
    await collectAnalyticsRawPayload({
      rawBodyText: JSON.stringify({
        events: [
          {
            logicalEventId: "evt_sessionless_go_out",
            eventType: "seller_handoff_initiated",
            subMilestone: "port_day_product_click",
            provider: "getyourguide",
            occurredAt: "2026-12-01T18:40:00.000Z",
            site: "cruisepromenade.com",
            path: "/ports/belize",
            contentFamily: "cruise_sailing",
          },
          {
            logicalEventId: "evt_verified_booking_1",
            eventType: "booking_outcome_confirmed",
            subMilestone: "viator_reconciled",
            provider: "viator",
            outcomeType: "confirmed_paid",
            commissionAmountUsd: 14.5,
            occurredAt: "2026-12-01T20:28:00.000Z",
            site: "cruisepromenade.com",
            path: "/planner/day/3",
            contentFamily: "cruise_sailing",
          },
          {
            logicalEventId: "evt_qa_probe_excluded",
            eventType: "trip_customized",
            subMilestone: "port_tour_idea_added",
            isTest: true,
            occurredAt: "2026-12-01T20:26:00.000Z",
            site: "cruisepromenade.com",
            browserSeed: "bseed_qa_probe",
            sessionId: "sess_qa_probe",
            path: "/planner/day/3",
            contentFamily: "cruise_sailing",
          },
        ],
      }),
      headers: new Headers({
        host: "cruisepromenade.com",
        "x-dcc-internal-secret": "test-internal-secret-121",
        "user-agent": "CruisePromenade-Server/2.0",
      }),
    });

    await flushServerlessAfterTasks();
    await runAnalyticsWorker();

    // Query via /api/admin/analytics/report from t0=2026-12-01T15:54:08Z
    const reportReq = new NextRequest(
      "https://www.destinationcommandcenter.com/api/admin/analytics/report?env=production&site=cruisepromenade&startIso=2026-12-01T15:54:08Z&endIso=2026-12-01T21:00:00Z&bypassCache=1",
      {
        headers: { "x-dcc-internal-secret": "test-internal-secret-121" },
      },
    );
    const reportRes = await adminReportGet(reportReq);
    assert.equal(reportRes.status, 200);
    const report = await reportRes.json();

    // Pre-cutoff pageview (15:50Z) and QA probe must be excluded
    assert.equal(report.trafficSummary.pageviews, 1);
    assert.equal(report.trafficHygieneAndExclusions.qaOrSyntheticEvents, 1);

    const tracks = report.downstreamTrackSeparation;
    assert.ok(tracks);

    // Track 1: Clicks & Intent (2 events in Session 1 -> deduplicated to 1 distinct session!)
    assert.equal(tracks.clicksAndIntent.observedEvents, 2);
    assert.equal(tracks.clicksAndIntent.distinctSessions, 1);

    // Track 2: Saved Plan & Claim Changes (sailing_self_claim_created in S1 + port_tour_idea_added in S2 = 2 events, 2 sessions; auto-hydration excluded = 1)
    assert.equal(tracks.savedPlanChanges.observedEvents, 2);
    assert.equal(tracks.savedPlanChanges.distinctSessions, 2);
    assert.equal(tracks.savedPlanChanges.autoHydrationOrNoOpExcludedEvents, 1);
    assert.equal(tracks.savedPlanChanges.autoHydrationOrNoOpExcludedSessions, 1);

    // Track 3: Provider Handoffs (1 session-backed Viator handoff in S2, 1 sessionless GetYourGuide handoff)
    assert.equal(tracks.providerHandoffs.observedEvents, 1);
    assert.equal(tracks.providerHandoffs.distinctSessions, 1);
    assert.equal(tracks.providerHandoffs.sessionlessUnverifiedEvents, 1);
    assert.equal(tracks.providerHandoffs.bySubMilestoneAndProvider.length, 2);

    // Track 4: Confirmed Bookings (1 server-authenticated outcome)
    assert.equal(tracks.confirmedBookings.confirmedEvents, 1);
    assert.equal(tracks.confirmedBookings.cancelledOrRefundedEvents, 0);

    // Query from t_tours_r1=2026-12-01T20:17:30Z isolates only post-Tour-R1 events
    const r1Report = await buildNetworkAndTripAnalyticsReport({
      environment: "production",
      siteId: "cruisepromenade",
      startIso: "2026-12-01T20:17:30Z",
      endIso: "2026-12-01T21:00:00Z",
      bypassCache: true,
    });
    assert.equal(r1Report.downstreamTrackSeparation?.clicksAndIntent.observedEvents, 0);
    assert.equal(r1Report.downstreamTrackSeparation?.savedPlanChanges.observedEvents, 1);
    assert.equal(r1Report.downstreamTrackSeparation?.providerHandoffs.observedEvents, 1);
    assert.equal(r1Report.downstreamTrackSeparation?.providerHandoffs.sessionlessUnverifiedEvents, 0);
    assert.equal(r1Report.downstreamTrackSeparation?.confirmedBookings.confirmedEvents, 1);

    const addedRow = r1Report.eventSubMilestoneBreakdown.find(
      (r) => r.eventType === "trip_customized" && r.subMilestone === "port_tour_idea_added",
    );
    assert.ok(addedRow);
    assert.equal(addedRow.observedEvents, 1);
    assert.equal(addedRow.distinctSessions, 1);
    assert.equal(addedRow.trackKey, "saved_plan_changes");
  });

  test("121j. Resort Promenade collector CORS, event-weekend classification, and dedicated dashboard site row", async () => {
    resetTestSqliteStore();

    // 1. Verify CORS preflight echoes https://resortpromenade.com
    const preflightReq = new NextRequest(
      "https://www.destinationcommandcenter.com/api/v2/analytics/collect",
      {
        method: "OPTIONS",
        headers: {
          Origin: "https://resortpromenade.com",
          "Access-Control-Request-Method": "POST",
        },
      },
    );
    const preflightRes = await collectOptions(preflightReq);
    assert.equal(preflightRes.status, 204);
    assert.equal(
      preflightRes.headers.get("access-control-allow-origin"),
      "https://resortpromenade.com",
    );

    const occurredIso = "2026-12-01T22:00:00.000Z";
    const rpTripKey = deriveAnalyticsTripKey({ rawTripIdentifier: "c4c1bf7cdea4" })!;

    // 2. Ingest browser pageview + server lifecycle & confirmed-attribution FareHarbor handoff
    const browserCollect = await collectAnalyticsRawPayload({
      rawBodyText: JSON.stringify({
        deliveryId: "dlv_rp_browser_1",
        events: [
          {
            logicalEventId: "evt_rp_pv_1",
            eventType: "page_viewed",
            occurredAt: occurredIso,
            site: "resortpromenade",
            environment: "production",
            browserSeed: "bseed_rp_visitor_01",
            sessionId: "sess_rp_01",
            path: "/events/closer-to-the-sun-2027",
            landingPath: "/events/closer-to-the-sun-2027",
          },
        ],
      }),
      headers: new Headers({
        host: "resortpromenade.com",
        origin: "https://resortpromenade.com",
        "accept-language": "en-US,en;q=0.9",
        "user-agent":
          "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
      }),
    });
    assert.equal(browserCollect.accepted, true);
    assert.equal(browserCollect.queuedCount, 1);

    const serverCollect = await collectAnalyticsRawPayload({
      rawBodyText: JSON.stringify({
        deliveryId: "dlv_rp_server_1",
        events: [
          {
            logicalEventId: "evt_rp_persist_1",
            eventType: "trip_persisted",
            occurredAt: "2026-12-01T22:02:00.000Z",
            site: "resortpromenade",
            environment: "production",
            sessionId: "sess_rp_01",
            path: "/planner",
            contentFamily: "hosted_group",
            journeyKind: "resort_event_weekend",
            analyticsTripKey: rpTripKey,
            participantRole: "organizer",
            subMilestone: "created_locked",
            leadTimeBucket: "31_90d",
          },
          {
            logicalEventId: "evt_rp_fh_handoff_1",
            eventType: "seller_handoff_initiated",
            occurredAt: "2026-12-01T22:03:00.000Z",
            site: "resortpromenade",
            environment: "production",
            sessionId: "sess_rp_01",
            path: "/p/[redacted]",
            provider: "fareharbor",
            productCode: "interliv:254393",
            journeyKind: "resort_event_weekend",
            analyticsTripKey: rpTripKey,
            subMilestone: "outbound_redirect",
            props: {
              attribution_status: "confirmed",
            },
          },
        ],
      }),
      headers: new Headers({
        host: "resortpromenade.com",
        "x-dcc-internal-secret": "test-internal-secret-121",
        "user-agent": "ResortPromenade-AnalyticsEmitter/2.0",
      }),
    });
    assert.equal(serverCollect.accepted, true);
    assert.equal(serverCollect.queuedCount, 2);

    await flushServerlessAfterTasks();
    await runAnalyticsWorker();

    // 3. Verify DCC report surfaces Resort Promenade as a registered end-to-end site (not unregistered_or_legacy)
    const rpReport = await buildNetworkAndTripAnalyticsReport({
      environment: "production",
      siteId: "resortpromenade",
      startIso: "2026-12-01T21:00:00Z",
      endIso: "2026-12-01T23:00:00Z",
      bypassCache: true,
    });

    assert.equal(rpReport.trafficSummary?.pageviews, 1);
    assert.equal(
      rpReport.byContentFamily.find((f) => f.contentFamily === "hosted_group")?.pageviews,
      1,
    );
    const rpRow = rpReport.sites.find((s) => s.siteId === "resortpromenade");
    assert.ok(rpRow, "Expected dedicated resortpromenade row in DCC analytics report");
    assert.equal(rpRow.collectionRuntimeState, "collecting_real_traffic");
    assert.equal(rpRow.pageviews, 1);
    assert.equal(rpRow.confirmedBookings, "unavailable");
    assert.equal(rpReport.tripLifecycle?.milestones.stage3_tripPersisted, 1);
    assert.equal(rpReport.tripLifecycle?.milestones.stage9_sellerHandoffInitiated, 1);
  });

  test("121k. Matched prior-window comparison and hosted_port_meetup_checkin_created Track 2 routing", async () => {
    resetTestSqliteStore();

    const cpHeaders = new Headers({
      host: "cruisepromenade.com",
      origin: "https://cruisepromenade.com",
      "accept-language": "en-US,en;q=0.9",
      "user-agent":
        "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/131.0.0.0 Safari/537.36",
    });

    // Prior 24h window: [2026-12-02T10:00:00Z, 2026-12-03T10:00:00Z)
    // Current 24h window: [2026-12-03T10:00:00Z, 2026-12-04T10:00:00Z]
    const collectRes = await collectAnalyticsRawPayload({
      rawBodyText: JSON.stringify({
        deliveryId: "dlv_121k_windows",
        events: [
          // Prior window: 1 single-view browser, 1 explicit_interaction, 1 excursion click, 1 self-claim, 1 handoff
          {
            logicalEventId: "evt_prev_pv_1",
            eventType: "page_viewed",
            occurredAt: "2026-12-02T14:00:00.000Z",
            site: "cruisepromenade",
            environment: "production",
            browserSeed: "bseed_prev_1",
            sessionId: "sess_prev_1",
            path: "/hosted-cruises/sixthman",
            landingPath: "/hosted-cruises/sixthman",
            contentFamily: "hosted_group",
          },
          {
            logicalEventId: "evt_prev_exp_1",
            eventType: "guide_engaged",
            subMilestone: "explicit_interaction",
            occurredAt: "2026-12-02T14:01:00.000Z",
            site: "cruisepromenade",
            environment: "production",
            browserSeed: "bseed_prev_1",
            sessionId: "sess_prev_1",
            path: "/hosted-cruises/sixthman",
            contentFamily: "hosted_group",
          },
          {
            logicalEventId: "evt_prev_exc_1",
            eventType: "guide_engaged",
            subMilestone: "hosted_excursion_click",
            occurredAt: "2026-12-02T14:02:00.000Z",
            site: "cruisepromenade",
            environment: "production",
            browserSeed: "bseed_prev_1",
            sessionId: "sess_prev_1",
            path: "/hosted-cruises/sixthman",
            contentFamily: "hosted_group",
          },
          {
            logicalEventId: "evt_prev_claim_1",
            eventType: "guide_engaged",
            subMilestone: "sailing_self_claim_created",
            occurredAt: "2026-12-02T14:03:00.000Z",
            site: "cruisepromenade",
            environment: "production",
            browserSeed: "bseed_prev_1",
            sessionId: "sess_prev_1",
            path: "/hosted-cruises/sixthman",
            contentFamily: "hosted_group",
          },
          {
            logicalEventId: "evt_prev_handoff_1",
            eventType: "seller_handoff_initiated",
            subMilestone: "hosted_port_day_product_click",
            provider: "viator",
            occurredAt: "2026-12-02T14:04:00.000Z",
            site: "cruisepromenade",
            environment: "production",
            browserSeed: "bseed_prev_1",
            sessionId: "sess_prev_1",
            path: "/hosted-cruises/sixthman",
            contentFamily: "hosted_group",
          },
          // Current window: 1 multi-view browser (2 hosted_group pageviews), 2 explicit_interaction, 1 meetup check-in created, 1 meetup check-in removed
          {
            logicalEventId: "evt_curr_pv_1",
            eventType: "page_viewed",
            occurredAt: "2026-12-03T15:00:00.000Z",
            site: "cruisepromenade",
            environment: "production",
            browserSeed: "bseed_curr_1",
            sessionId: "sess_curr_1",
            path: "/hosted-cruises/templeton-tours",
            landingPath: "/hosted-cruises/templeton-tours",
            contentFamily: "hosted_group",
          },
          {
            logicalEventId: "evt_curr_pv_2",
            eventType: "page_viewed",
            occurredAt: "2026-12-03T15:02:00.000Z",
            site: "cruisepromenade",
            environment: "production",
            browserSeed: "bseed_curr_1",
            sessionId: "sess_curr_1",
            path: "/hosted-cruises/templeton-tours/journeys-of-paul",
            landingPath: "/hosted-cruises/templeton-tours",
            contentFamily: "hosted_group",
          },
          {
            logicalEventId: "evt_curr_exp_1",
            eventType: "guide_engaged",
            subMilestone: "explicit_interaction",
            occurredAt: "2026-12-03T15:03:00.000Z",
            site: "cruisepromenade",
            environment: "production",
            browserSeed: "bseed_curr_1",
            sessionId: "sess_curr_1",
            path: "/hosted-cruises/templeton-tours/journeys-of-paul",
            contentFamily: "hosted_group",
          },
          {
            logicalEventId: "evt_curr_checkin_add",
            eventType: "guide_engaged",
            subMilestone: "hosted_port_meetup_checkin_created",
            occurredAt: "2026-12-03T15:04:00.000Z",
            site: "cruisepromenade",
            environment: "production",
            browserSeed: "bseed_curr_1",
            sessionId: "sess_curr_1",
            path: "/hosted-cruises/templeton-tours/journeys-of-paul",
            contentFamily: "hosted_group",
          },
          {
            logicalEventId: "evt_curr_checkin_undo",
            eventType: "guide_engaged",
            subMilestone: "hosted_port_meetup_checkin_removed",
            occurredAt: "2026-12-03T15:05:00.000Z",
            site: "cruisepromenade",
            environment: "production",
            browserSeed: "bseed_curr_1",
            sessionId: "sess_curr_1",
            path: "/hosted-cruises/templeton-tours/journeys-of-paul",
            contentFamily: "hosted_group",
          },
          // Passive viewport card impressions must land in `card_impressions` and NEVER inflate `clicks_and_intent` or `guideEngagements`
          {
            logicalEventId: "evt_curr_card_view_1",
            eventType: "guide_engaged",
            subMilestone: "hosted_port_tour_card_viewed",
            isTemplateOrHydration: true,
            occurredAt: "2026-12-03T15:05:15.000Z",
            site: "cruisepromenade",
            environment: "production",
            browserSeed: "bseed_curr_1",
            sessionId: "sess_curr_1",
            path: "/hosted-cruises/entertainment-cruise-productions/star-trek-the-cruise-x-2027",
            contentFamily: "hosted_group",
            provider: "fareharbor",
            productCode: "fh:jetskicozumel:518403",
            props: {
              sailingSlug: "star-trek-the-cruise-x-2027",
              portDate: "2027-02-22",
              activityCategory: "reef_snorkeling_catamaran",
              cardPosition: 1,
            },
          },
          {
            logicalEventId: "evt_curr_card_view_2",
            eventType: "guide_engaged",
            subMilestone: "hosted_port_tour_card_viewed",
            isTemplateOrHydration: true,
            occurredAt: "2026-12-03T15:05:16.000Z",
            site: "cruisepromenade",
            environment: "production",
            browserSeed: "bseed_curr_1",
            sessionId: "sess_curr_1",
            path: "/hosted-cruises/entertainment-cruise-productions/star-trek-the-cruise-x-2027",
            contentFamily: "hosted_group",
            provider: "viator",
            productCode: "viator:5553274P1",
            props: {
              sailingSlug: "star-trek-the-cruise-x-2027",
              portDate: "2027-02-22",
              activityCategory: "atv_zipline_adventure",
              cardPosition: 2,
            },
          },
        ],
      }),
      headers: cpHeaders,
    });
    assert.equal(collectRes.queuedCount, 12);
    await runAnalyticsWorker({ nowMs: Date.parse("2026-12-04T10:05:00.000Z") });

    const report = await buildNetworkAndTripAnalyticsReport({
      environment: "production",
      windowPreset: "24h",
      startIso: "2026-12-03T10:00:00.000Z",
      endIso: "2026-12-04T10:00:00.000Z",
      bypassCache: true,
    });

    // Current window: 1 multi-view ID, 2 hosted_group pv, 1 savedPlanChanges (`hosted_port_meetup_checkin_created`),
    // 2 clicksAndIntent (`explicit_interaction` + `hosted_port_meetup_checkin_removed`), AND 2 separated `cardImpressions`!
    assert.equal(report.trafficSummary?.multiPageviewBrowserIds, 1);
    assert.equal(report.downstreamTrackSeparation?.savedPlanChanges.observedEvents, 1);
    assert.equal(report.downstreamTrackSeparation?.clicksAndIntent.observedEvents, 2);
    assert.equal(report.downstreamTrackSeparation?.cardImpressions.observedEvents, 2);
    const cardViewRow = report.eventSubMilestoneBreakdown.find(
      (r) => r.subMilestone === "hosted_port_tour_card_viewed",
    );
    assert.equal(cardViewRow?.trackKey, "card_impressions");
    assert.equal(cardViewRow?.observedEvents, 2);
    const hostedFamilyRow = report.byContentFamily.find((f) => f.contentFamily === "hosted_group");
    assert.equal(hostedFamilyRow?.guideEngagements, 2);

    const safePortProps = sanitizeAnalyticsProps({
      portDate: "2027-02-22",
      travelDate: "2027-02-22",
      cardPosition: 2,
    });
    assert.equal(safePortProps.portDate, "2027-02-22");
    assert.equal(Object.keys(safePortProps).includes("travelDate"), false);

    // Prior window comparison (`[2026-12-02T10:00:00.000Z, 2026-12-03T10:00:00.000Z)`)
    const prev = report.previousWindowComparison!;
    assert.ok(prev, "Expected matched previousWindowComparison in report");
    assert.equal(prev.startIso, "2026-12-02T10:00:00.000Z");
    assert.equal(prev.endIso, "2026-12-03T10:00:00.000Z");
    assert.equal(prev.durationHours, 24);
    assert.equal(prev.observedBrowsers, 1);
    assert.equal(prev.singlePageviewBrowserIds, 1);
    assert.equal(prev.multiPageviewBrowserIds, 0);
    assert.equal(prev.hostedGroupPageviews, 1);
    assert.equal(prev.cpInteractionBackedSessions, 1);
    assert.equal(prev.clicksAndIntentEvents, 2);
    assert.equal(prev.clicksAndIntentExcludingExplicitInteraction, 1);
    assert.equal(prev.savedPlanChangesEvents, 1);
    assert.equal(prev.sessionBackedProviderHandoffs, 1);
  });

  test("121l. Cruise Promenade Viator poller bridges outcomes to analytics v2, settles commissions without double-counting, reconciles cancellations, and separates GYG/FH status", async () => {
    resetTestSqliteStore();
    resetCommercialMemoryStoreForTests();

    const cpServerHeaders = new Headers({
      host: "cruisepromenade.com",
      origin: "https://cruisepromenade.com",
      "x-dcc-internal-secret": "test-internal-secret-121",
      "user-agent":
        "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 Chrome/131.0 Safari/537.36",
      "accept-language": "en-US,en;q=0.9",
    });

    // 1. Emit CP trip + Viator handoff + QA Viator handoff
    await collectAnalyticsRawPayload({
      rawBodyText: JSON.stringify({
        deliveryId: "dlv_121l_cp_handoffs",
        events: [
          {
            logicalEventId: "evt_121l_pv_1",
            eventType: "page_viewed",
            occurredAt: "2026-12-04T11:00:00.000Z",
            site: "cruisepromenade",
            environment: "production",
            browserSeed: "bseed_121l_org",
            sessionId: "sess_121l_org",
            path: "/hosted-cruises/sixthman",
            contentFamily: "hosted_group",
          },
          {
            logicalEventId: "evt_121l_persisted",
            eventType: "trip_persisted",
            occurredAt: "2026-12-04T11:02:00.000Z",
            site: "cruisepromenade",
            environment: "production",
            browserSeed: "bseed_121l_org",
            sessionId: "sess_121l_org",
            tripIdentifier: "CPPLAN121L",
            contentFamily: "hosted_group",
            partyHeadcountTotal: 2,
          },
          {
            logicalEventId: "evt_121l_handoff_prod",
            eventType: "seller_handoff_initiated",
            occurredAt: "2026-12-04T11:05:00.000Z",
            site: "cruisepromenade",
            environment: "production",
            browserSeed: "bseed_121l_org",
            sessionId: "sess_121l_org",
            tripIdentifier: "CPPLAN121L",
            handoffId: "hndf_cp_viator_121l",
            clickId: "clk_cp_viator_121l",
            provider: "viator",
            productCode: "7090P9",
            contentFamily: "hosted_group",
          },
          {
            logicalEventId: "evt_121l_handoff_qa",
            eventType: "seller_handoff_initiated",
            occurredAt: "2026-12-04T11:06:00.000Z",
            site: "cruisepromenade",
            environment: "production",
            handoffId: "hndf_cp_qa_121l",
            provider: "viator",
            productCode: "7090P9",
            isTest: true,
          },
        ],
      }),
      headers: cpServerHeaders,
    });
    await runAnalyticsWorker({ nowMs: Date.parse("2026-12-04T11:10:00.000Z") });

    // 2. First poll: 0 Viator bookings, verifies initialModifiedSince & connected 0-booking state when all handoffs are Viator
    let capturedInitialModifiedSince: string | undefined;
    const emptyPoll = await pollAndBridgeViatorOutcomes({
      customFetchPage: async ({ cursor, modifiedSince }) => {
        assert.equal(cursor, undefined);
        capturedInitialModifiedSince = modifiedSince;
        return { nextCursor: "cursor_121l_p1", bookings: [] };
      },
    });
    assert.equal(emptyPoll.status, "ok");
    assert.equal(capturedInitialModifiedSince, "2025-10-01T00:00:00Z");

    const zeroBookingsReport = await buildNetworkAndTripAnalyticsReport({
      environment: "production",
      siteId: "cruisepromenade",
      startIso: "2026-12-04T10:00:00.000Z",
      endIso: "2026-12-04T13:00:00.000Z",
      bypassCache: true,
    });
    assert.equal(zeroBookingsReport.commercialOutcomeFeeds?.viator.status, "connected");
    assert.equal(zeroBookingsReport.commercialOutcomeFeeds?.viator.verifiedBookingsInWindow, 0);
    assert.equal(
      zeroBookingsReport.commercialOutcomeFeeds?.getyourguide.status,
      "awaiting_first_poll",
    );
    const cpZeroRow = zeroBookingsReport.sites.find((s) => s.siteId === "cruisepromenade");
    assert.equal(cpZeroRow?.confirmedBookings, 0);
    assert.equal(cpZeroRow?.verifiedCommissionsUsd, 0);

    // 3. Add a GetYourGuide click: with an unconnected provider handoff present and 0 bookings,
    // overall site confirmedBookings must stay "unavailable" while Viator feed explicitly reports 0!
    await collectAnalyticsRawPayload({
      rawBodyText: JSON.stringify({
        events: [
          {
            logicalEventId: "evt_121l_handoff_gyg",
            eventType: "seller_handoff_initiated",
            occurredAt: "2026-12-04T11:15:00.000Z",
            site: "cruisepromenade",
            environment: "production",
            browserSeed: "bseed_121l_org",
            sessionId: "sess_121l_org",
            handoffId: "hndf_cp_gyg_121l",
            provider: "getyourguide",
            contentFamily: "hosted_group",
          },
        ],
      }),
      headers: cpServerHeaders,
    });
    await runAnalyticsWorker({ nowMs: Date.parse("2026-12-04T11:20:00.000Z") });

    const mixedZeroReport = await buildNetworkAndTripAnalyticsReport({
      environment: "production",
      siteId: "cruisepromenade",
      startIso: "2026-12-04T10:00:00.000Z",
      endIso: "2026-12-04T13:00:00.000Z",
      bypassCache: true,
    });
    assert.equal(mixedZeroReport.sites[0]?.confirmedBookings, "unavailable");
    assert.equal(mixedZeroReport.commercialOutcomeFeeds?.viator.verifiedBookingsInWindow, 0);

    // 4. Multi-page Viator poll: page 1 has BOOKING_CONFIRMED for prod + QA; page 2 drains cleanly
    let pagesFetched = 0;
    const confirmPoll = await pollAndBridgeViatorOutcomes({
      customFetchPage: async ({ cursor }) => {
        pagesFetched += 1;
        if (cursor === "cursor_121l_p1") {
          return {
            nextCursor: "cursor_121l_p2",
            bookings: [
              {
                bookingRef: "BR-CP-PROD-121L",
                eventType: "BOOKING_CONFIRMED",
                lastUpdated: "2026-12-04T11:30:00.000Z",
                campaign: "cp_port_day_reykjavik_7090P9_TG1__hndf_cp_viator_121l",
                bookedItem: { productCode: "7090P9", travelDate: "2027-02-22" },
                bookingValue: 250,
                estimatedCommission: 20,
                currency: "USD",
              },
              {
                bookingRef: "BR-CP-QA-121L",
                eventType: "BOOKING_CONFIRMED",
                lastUpdated: "2026-12-04T11:31:00.000Z",
                campaign: "cp_qa__hndf_cp_qa_121l",
                bookingValue: 250,
                estimatedCommission: 20,
                currency: "USD",
              },
            ],
          };
        }
        return { bookings: [] };
      },
    });
    assert.equal(confirmPoll.status, "ok");
    assert.equal(pagesFetched, 2);
    assert.equal(confirmPoll.bridgedQueuedCount, 2);
    await runAnalyticsWorker({ nowMs: Date.parse("2026-12-04T11:35:00.000Z") });

    const confirmedReport = await buildNetworkAndTripAnalyticsReport({
      environment: "production",
      siteId: "cruisepromenade",
      startIso: "2026-12-04T10:00:00.000Z",
      endIso: "2026-12-04T13:00:00.000Z",
      bypassCache: true,
    });
    // Prod booking counted (QA excluded!), estimated commission NOT inflated into verified commissions ($0 until settled)
    assert.equal(confirmedReport.sites[0]?.confirmedBookings, 1);
    assert.equal(confirmedReport.sites[0]?.verifiedCommissionsUsd, 0);
    assert.equal(confirmedReport.downstreamTrackSeparation?.confirmedBookings.confirmedEvents, 1);
    assert.equal(confirmedReport.downstreamTrackSeparation?.confirmedBookings.distinctSessions, 1);
    assert.equal(confirmedReport.tripLifecycle?.milestones.stage10_confirmedOutcome, 1);

    // 5. Settlement poll (`COMMISSION_RECONCILED` for same bookingRef): updates commission to $21.50 WITHOUT double-counting confirmedBookings!
    const settlePoll = await pollAndBridgeViatorOutcomes({
      customFetchPage: async () => ({
        bookings: [
          {
            bookingRef: "BR-CP-PROD-121L",
            eventType: "COMMISSION_RECONCILED",
            lastUpdated: "2026-12-04T12:00:00.000Z",
            campaign: "cp_port_day_reykjavik_7090P9_TG1__hndf_cp_viator_121l",
            paidCommission: 21.5,
            currency: "USD",
          },
        ],
      }),
    });
    assert.equal(settlePoll.status, "ok");
    assert.equal(settlePoll.analyticsBridge?.updatedExistingBookingsCount, 1);

    const settledReport = await buildNetworkAndTripAnalyticsReport({
      environment: "production",
      siteId: "cruisepromenade",
      startIso: "2026-12-04T10:00:00.000Z",
      endIso: "2026-12-04T13:00:00.000Z",
      bypassCache: true,
    });
    assert.equal(settledReport.sites[0]?.confirmedBookings, 1);
    assert.equal(settledReport.sites[0]?.verifiedCommissionsUsd, 21.5);
    assert.equal(
      settledReport.financialOutcomesSeparation?.verifiedAffiliateCommissionsUsd,
      21.5,
    );
    assert.equal(
      settledReport.commercialOutcomeFeeds?.viator.verifiedCommissionsUsdInWindow,
      21.5,
    );

    // 6. Supplier cancellation poll: transitions the booking to cancelled, removes commission, and resets Stage 10
    await pollAndBridgeViatorOutcomes({
      customFetchPage: async () => ({
        bookings: [
          {
            bookingRef: "BR-CP-PROD-121L",
            eventType: "CANCELLATION",
            lastUpdated: "2026-12-04T12:30:00.000Z",
            campaign: "cp_port_day_reykjavik_7090P9_TG1__hndf_cp_viator_121l",
          },
        ],
      }),
    });

    const cancelledReport = await buildNetworkAndTripAnalyticsReport({
      environment: "production",
      siteId: "cruisepromenade",
      startIso: "2026-12-04T10:00:00.000Z",
      endIso: "2026-12-04T13:00:00.000Z",
      bypassCache: true,
    });
    assert.equal(
      cancelledReport.downstreamTrackSeparation?.confirmedBookings.confirmedEvents,
      0,
    );
    assert.equal(
      cancelledReport.downstreamTrackSeparation?.confirmedBookings.cancelledOrRefundedEvents,
      1,
    );
    assert.equal(cancelledReport.tripLifecycle?.milestones.stage10_confirmedOutcome, 0);
  });

  test("121m. Multi-provider CP outcome coverage: GYG poller, FareHarbor poller/webhook, CSV reconcile-import, and organizer_direct non-commercial exclusion", async () => {
    resetTestSqliteStore();
    resetCommercialMemoryStoreForTests();

    const cpServerHeaders = new Headers({
      host: "cruisepromenade.com",
      origin: "https://cruisepromenade.com",
      "x-dcc-internal-secret": "test-internal-secret-121",
      "user-agent":
        "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 Chrome/131.0 Safari/537.36",
      "accept-language": "en-US,en;q=0.9",
    });

    // 1. Emit CP trip + Viator, GetYourGuide, FareHarbor, Direct/Rezgo, AND non-commercial organizer_direct clicks
    await collectAnalyticsRawPayload({
      rawBodyText: JSON.stringify({
        deliveryId: "dlv_121m_multi",
        events: [
          {
            logicalEventId: "evt_121m_pv",
            eventType: "page_viewed",
            occurredAt: "2026-12-04T13:00:00.000Z",
            site: "cruisepromenade",
            environment: "production",
            browserSeed: "bseed_121m_org",
            sessionId: "sess_121m_org",
            path: "/hosted-cruises/sixthman",
            contentFamily: "hosted_group",
          },
          {
            logicalEventId: "evt_121m_persisted",
            eventType: "trip_persisted",
            occurredAt: "2026-12-04T13:02:00.000Z",
            site: "cruisepromenade",
            environment: "production",
            browserSeed: "bseed_121m_org",
            sessionId: "sess_121m_org",
            tripIdentifier: "CPPLAN121M",
            contentFamily: "hosted_group",
            partyHeadcountTotal: 4,
          },
          // Non-commercial cruise organizer links must NEVER block verified 0 booking counts!
          {
            logicalEventId: "evt_121m_organizer_click",
            eventType: "seller_handoff_initiated",
            occurredAt: "2026-12-04T13:03:00.000Z",
            site: "cruisepromenade",
            environment: "production",
            browserSeed: "bseed_121m_org",
            sessionId: "sess_121m_org",
            provider: "organizer_direct",
            contentFamily: "hosted_group",
          },
          {
            logicalEventId: "evt_121m_official_click",
            eventType: "seller_handoff_initiated",
            subMilestone: "hosted_official_booking_click",
            occurredAt: "2026-12-04T13:04:00.000Z",
            site: "cruisepromenade",
            environment: "production",
            browserSeed: "bseed_121m_org",
            sessionId: "sess_121m_org",
            provider: "unspecified",
            contentFamily: "hosted_group",
          },
          {
            logicalEventId: "evt_121m_viator_click",
            eventType: "seller_handoff_initiated",
            occurredAt: "2026-12-04T13:05:00.000Z",
            site: "cruisepromenade",
            environment: "production",
            browserSeed: "bseed_121m_org",
            sessionId: "sess_121m_org",
            tripIdentifier: "CPPLAN121M",
            handoffId: "hndf_cp_viator_121m",
            provider: "viator",
            contentFamily: "hosted_group",
          },
        ],
      }),
      headers: cpServerHeaders,
    });
    await runAnalyticsWorker({ nowMs: Date.parse("2026-12-04T13:10:00.000Z") });

    // Viator connected + organizer_direct clicks present -> CP confirmedBookings is verified 0 (NOT "unavailable"!)
    await pollAndBridgeViatorOutcomes({
      customFetchPage: async () => ({ nextCursor: "c_121m_v1", bookings: [] }),
    });
    const afterOrganizerReport = await buildNetworkAndTripAnalyticsReport({
      environment: "production",
      siteId: "cruisepromenade",
      startIso: "2026-12-04T12:50:00.000Z",
      endIso: "2026-12-04T15:00:00.000Z",
      bypassCache: true,
    });
    assert.equal(afterOrganizerReport.sites[0]?.confirmedBookings, 0);

    // 2. Add GetYourGuide + FareHarbor clicks
    await collectAnalyticsRawPayload({
      rawBodyText: JSON.stringify({
        events: [
          {
            logicalEventId: "evt_121m_gyg_click",
            eventType: "seller_handoff_initiated",
            occurredAt: "2026-12-04T13:12:00.000Z",
            site: "cruisepromenade",
            environment: "production",
            browserSeed: "bseed_121m_org",
            sessionId: "sess_121m_org",
            tripIdentifier: "CPPLAN121M",
            handoffId: "hndf_cp_gyg_121m",
            provider: "getyourguide",
            contentFamily: "hosted_group",
          },
          {
            logicalEventId: "evt_121m_fh_click",
            eventType: "seller_handoff_initiated",
            occurredAt: "2026-12-04T13:14:00.000Z",
            site: "cruisepromenade",
            environment: "production",
            browserSeed: "bseed_121m_org",
            sessionId: "sess_121m_org",
            tripIdentifier: "CPPLAN121M",
            handoffId: "hndf_cp_fh_121m",
            provider: "fareharbor",
            contentFamily: "hosted_group",
          },
        ],
      }),
      headers: cpServerHeaders,
    });
    await runAnalyticsWorker({ nowMs: Date.parse("2026-12-04T13:15:00.000Z") });

    // When GYG returns 403 (catalog-only token) and FareHarbor returns 403 (`aktourcenter` not yet enabled),
    // diagnostics surface clearly and overall CP stays "unavailable" until reconciled.
    const gyg403 = await pollAndBridgeGetYourGuideOutcomes({
      customFetchBookings: async () => ({ status: 403, body: { error: "forbidden" } }),
    });
    assert.equal(gyg403.status, "partner_portal_or_webhook_required");
    const fh403 = await pollAndBridgeFareHarborOutcomes({
      customFetchCompaniesAndBookings: async () => ({
        status: 403,
        errorText: "Please contact support@fareharbor.com to enable access for 'aktourcenter'",
      }),
    });
    assert.equal(fh403.status, "partner_portal_or_webhook_required");

    const preConnectReport = await buildNetworkAndTripAnalyticsReport({
      environment: "production",
      siteId: "cruisepromenade",
      startIso: "2026-12-04T12:50:00.000Z",
      endIso: "2026-12-04T15:00:00.000Z",
      bypassCache: true,
    });
    assert.equal(preConnectReport.sites[0]?.confirmedBookings, "unavailable");
    assert.equal(
      preConnectReport.commercialOutcomeFeeds?.getyourguide.status,
      "partner_portal_or_webhook_required",
    );
    assert.match(
      preConnectReport.commercialOutcomeFeeds?.fareharbor.diagnostic || "",
      /aktourcenter/,
    );

    // 3. Reconcile GYG via Partner Portal CSV import (`reconcile_import`) + FareHarbor via External API / webhook:
    //    both GYG and FareHarbor become connected, unlocking CP's overall confirmedBookings & verifiedCommissionsUsd!
    const gygCsvOutcome = await recordCommercialOutcome({
      reporterClientId: "admin:owner-control-center-reconcile-importer",
      reporterProvenance: "authorized_operational_evidence",
      provider: "getyourguide",
      providerAccount: "F2MMUUH",
      providerBookingRef: "GYG-CP-121M-01",
      eventType: "COMMISSION_RECONCILED",
      providerEventTime: "2026-12-04T13:30:00.000Z",
      handoffId: "hndf_cp_gyg_121m",
      bookedProductCode: "t598272",
      bookingValueAmount: 300,
      bookingValueCurrency: "USD",
      paidCommissionAmount: 24,
      paidCommissionCurrency: "USD",
      rawPayload: { shareCode: "CPPLAN121M", importFormat: "csv" },
    });
    await bridgeAndMaterializeCommercialOutcomes([gygCsvOutcome], {
      mode: "reconcile_import",
      actor: "test:121m_csv",
    });

    const fhConnected = await pollAndBridgeFareHarborOutcomes({
      customFetchCompaniesAndBookings: async () => ({
        status: 200,
        bookings: [
          {
            uuid: "fh-uuid-121m-01",
            status: "booked",
            created_at: "2026-12-04T13:40:00.000Z",
            affiliate_company: { shortname: "aktourcenter" },
            voucher_number: "cp_juneau__hndf_cp_fh_121m",
            receipt_total: 40000,
          },
        ],
      }),
    });
    assert.equal(fhConnected.status, "ok");
    await runAnalyticsWorker({ nowMs: Date.parse("2026-12-04T13:45:00.000Z") });

    const allConnectedReport = await buildNetworkAndTripAnalyticsReport({
      environment: "production",
      siteId: "cruisepromenade",
      startIso: "2026-12-04T12:50:00.000Z",
      endIso: "2026-12-04T15:00:00.000Z",
      bypassCache: true,
    });
    assert.equal(allConnectedReport.sites[0]?.confirmedBookings, 2);
    assert.equal(allConnectedReport.sites[0]?.verifiedCommissionsUsd, 24);
    assert.equal(
      allConnectedReport.commercialOutcomeFeeds?.getyourguide.status,
      "webhook_or_reconcile_active",
    );
    assert.equal(
      allConnectedReport.commercialOutcomeFeeds?.getyourguide.verifiedBookingsInWindow,
      1,
    );
    assert.equal(
      allConnectedReport.commercialOutcomeFeeds?.getyourguide.verifiedCommissionsUsdInWindow,
      24,
    );
    assert.equal(allConnectedReport.commercialOutcomeFeeds?.fareharbor.status, "connected");
    assert.equal(
      allConnectedReport.commercialOutcomeFeeds?.fareharbor.verifiedBookingsInWindow,
      1,
    );
    assert.equal(allConnectedReport.tripLifecycle?.milestones.stage10_confirmedOutcome, 1);
  });

  test("121n. Raw unmodified GetYourGuide and FareHarbor Partner Portal CSV exports reconcile end-to-end into Cruise Promenade Analytics v2", async () => {
    resetTestSqliteStore();
    resetCommercialMemoryStoreForTests();
    const prevAdminKey = process.env.ADMIN_ACCESS_KEY;
    process.env.ADMIN_ACCESS_KEY = "admin-reconcile-token-121n";

    try {
      const cpServerHeaders = new Headers({
        host: "cruisepromenade.com",
        origin: "https://cruisepromenade.com",
        "x-dcc-internal-secret": "test-internal-secret-121",
        "user-agent":
          "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 Chrome/131.0 Safari/537.36",
        "accept-language": "en-US,en;q=0.9",
      });

      // 1. Emit CP trip + GetYourGuide & FareHarbor seller handoffs (no `dcc_commercial_handoffs` rows — CP Redis/Analytics v2 only!)
      await collectAnalyticsRawPayload({
        rawBodyText: JSON.stringify({
          deliveryId: "dlv_121n_raw_csv",
          events: [
            {
              logicalEventId: "evt_121n_pv",
              eventType: "page_viewed",
              occurredAt: "2026-12-04T14:00:00.000Z",
              site: "cruisepromenade",
              environment: "production",
              browserSeed: "bseed_121n_org",
              sessionId: "sess_121n_org",
              path: "/hosted-cruises/sixthman",
              contentFamily: "hosted_group",
            },
            {
              logicalEventId: "evt_121n_persisted",
              eventType: "trip_persisted",
              occurredAt: "2026-12-04T14:01:00.000Z",
              site: "cruisepromenade",
              environment: "production",
              browserSeed: "bseed_121n_org",
              sessionId: "sess_121n_org",
              tripIdentifier: "CPPLAN121N",
              contentFamily: "hosted_group",
              partyHeadcountTotal: 2,
            },
            {
              logicalEventId: "evt_121n_gyg_click",
              eventType: "seller_handoff_initiated",
              occurredAt: "2026-12-04T14:05:00.000Z",
              site: "cruisepromenade",
              environment: "production",
              browserSeed: "bseed_121n_org",
              sessionId: "sess_121n_org",
              tripIdentifier: "CPPLAN121N",
              handoffId: "hndf_cp_gyg_121n",
              provider: "getyourguide",
              contentFamily: "hosted_group",
            },
            {
              logicalEventId: "evt_121n_fh_click",
              eventType: "seller_handoff_initiated",
              occurredAt: "2026-12-04T14:07:00.000Z",
              site: "cruisepromenade",
              environment: "production",
              browserSeed: "bseed_121n_org",
              sessionId: "sess_121n_org",
              tripIdentifier: "CPPLAN121N",
              handoffId: "hndf_cp_fh_121n",
              provider: "fareharbor",
              contentFamily: "hosted_group",
            },
          ],
        }),
        headers: cpServerHeaders,
      });
      await runAnalyticsWorker({ nowMs: Date.parse("2026-12-04T14:10:00.000Z") });

      // 2. Upload raw GetYourGuide Partner Portal CSV (using `Booking reference`, `Potential income` only on row 1,
      //    dot-containing `cruisepromenade.com__hndf_cp_gyg_121n` Campaign, plus a non-USD `EUR` settled row 2)
      const rawGygCsv = [
        "Booking reference,Booking date,Date of travel,Tour ID,Number of participants,Retail price,Potential income,Actual income,Currency,Campaign,Status",
        "GYG9988121N,2026-12-04T14:15:00Z,2027-03-10,598272,2,$240.00,$19.20,,USD,cruisepromenade.com__hndf_cp_gyg_121n,Confirmed",
        "GYG9988EUR1,2026-12-04T14:18:00Z,2027-03-12,412000,2,€180.00,€14.40,€14.40,EUR,cp_port_day_dublin,Confirmed",
      ].join("\n");

      const gygImport1 = await reconcileImportPost(
        new Request("https://www.destinationcommandcenter.com/api/admin/commerce/reconcile-import", {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Authorization: "Bearer admin-reconcile-token-121n",
          },
          body: JSON.stringify({
            format: "csv",
            defaultProvider: "getyourguide",
            payload: rawGygCsv,
          }),
        }),
      );
      assert.equal(gygImport1.status, 200);
      const gygJson1 = await gygImport1.json();
      assert.equal(gygJson1.importedCount, 2);
      assert.equal(gygJson1.rejectedCount, 0);

      // Verify Potential income is NOT counted as verified paid USD commission, and EUR commission is NOT added to USD!
      const afterPotentialReport = await buildNetworkAndTripAnalyticsReport({
        environment: "production",
        siteId: "cruisepromenade",
        startIso: "2026-12-04T13:55:00.000Z",
        endIso: "2026-12-04T15:30:00.000Z",
        bypassCache: true,
      });
      assert.equal(afterPotentialReport.sites[0]?.confirmedBookings, 2);
      assert.equal(afterPotentialReport.sites[0]?.verifiedCommissionsUsd, 0);
      assert.equal(afterPotentialReport.tripLifecycle?.milestones.stage10_confirmedOutcome, 1);

      // 3. Re-upload GYG CSV after tour completion when `Actual income` ($19.20 USD) settles:
      //    updates commission in-place to $19.20 WITHOUT double-counting confirmedBookings!
      const settledGygCsv = [
        "Booking reference,Booking date,Date of travel,Tour ID,Number of participants,Retail price,Potential income,Actual income,Currency,Campaign,Status",
        "GYG9988121N,2026-12-04T14:15:00Z,2027-03-10,598272,2,$240.00,$19.20,$19.20,USD,cruisepromenade.com__hndf_cp_gyg_121n,Paid",
      ].join("\n");

      const gygImport2 = await reconcileImportPost(
        new Request("https://www.destinationcommandcenter.com/api/admin/commerce/reconcile-import", {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Authorization: "Bearer admin-reconcile-token-121n",
          },
          body: JSON.stringify({
            format: "csv",
            defaultProvider: "getyourguide",
            payload: settledGygCsv,
          }),
        }),
      );
      assert.equal(gygImport2.status, 200);

      // 4. Upload raw FareHarbor Affiliate CSV with `#98765432` numeric Booking ID, `Voucher`, and `Affiliate payout`
      const rawFhCsv = [
        "Booking ID,Created at,Availability date,Item ID,Affiliate,Voucher,Subtotal,Affiliate payout,Status",
        "#98765432,2026-12-04T14:25:00Z,2027-05-18,104215,aktourcenter,cp_juneau__hndf_cp_fh_121n,$350.00,$35.00,Booked",
      ].join("\n");

      const fhImport = await reconcileImportPost(
        new Request("https://www.destinationcommandcenter.com/api/admin/commerce/reconcile-import", {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Authorization: "Bearer admin-reconcile-token-121n",
          },
          body: JSON.stringify({
            format: "csv",
            defaultProvider: "fareharbor",
            payload: rawFhCsv,
          }),
        }),
      );
      assert.equal(fhImport.status, 200);
      const fhJson = await fhImport.json();
      assert.equal(fhJson.importedCount, 1);
      assert.equal(fhJson.rows[0]?.bookingRef, "98765432");

      const finalReport = await buildNetworkAndTripAnalyticsReport({
        environment: "production",
        siteId: "cruisepromenade",
        startIso: "2026-12-04T13:55:00.000Z",
        endIso: "2026-12-04T15:30:00.000Z",
        bypassCache: true,
      });
      // 2 GYG + 1 FareHarbor = 3 confirmed bookings; $19.20 + $35.00 = $54.20 USD verified commission!
      assert.equal(finalReport.sites[0]?.confirmedBookings, 3);
      assert.equal(finalReport.sites[0]?.verifiedCommissionsUsd, 54.2);
      assert.equal(
        finalReport.financialOutcomesSeparation?.verifiedAffiliateCommissionsUsd,
        54.2,
      );
      assert.equal(
        finalReport.commercialOutcomeFeeds?.getyourguide.status,
        "webhook_or_reconcile_active",
      );
      assert.equal(
        finalReport.commercialOutcomeFeeds?.getyourguide.verifiedBookingsInWindow,
        2,
      );
      assert.equal(
        finalReport.commercialOutcomeFeeds?.getyourguide.verifiedCommissionsUsdInWindow,
        19.2,
      );
      assert.equal(
        finalReport.commercialOutcomeFeeds?.fareharbor.status,
        "webhook_or_reconcile_active",
      );
      assert.equal(
        finalReport.commercialOutcomeFeeds?.fareharbor.verifiedBookingsInWindow,
        1,
      );
      assert.equal(
        finalReport.commercialOutcomeFeeds?.fareharbor.verifiedCommissionsUsdInWindow,
        35,
      );
    } finally {
      if (prevAdminKey === undefined) delete process.env.ADMIN_ACCESS_KEY;
      else process.env.ADMIN_ACCESS_KEY = prevAdminKey;
    }
  });
});
