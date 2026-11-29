import { after, before, describe, it } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { NextRequest } from "next/server";
import {
  assertValidYaCatalogSnapshot,
  getCanonicalYaCatalogSnapshot,
  getCanonicalYaRevocationOverlay,
  projectYaCatalogForStorefront,
} from "@/lib/dcc/transport/yaCanonicalCatalog";
import { GET as getCatalogFeed } from "@/app/api/v2/feeds/transport-catalog/route";
import { GET as getRevocationsFeed } from "@/app/api/v2/feeds/transport-revocations/route";
import { GET as getWellKnownSite } from "@/app/.well-known/dcc-site/route";
import { GET as goToShuttleYa } from "@/app/go/dcc-to-shuttleya/route";
import { GET as goToLimousineYa } from "@/app/go/dcc-to-limousineya/route";
import { GET as goToPartyBusYa } from "@/app/go/dcc-to-partybusya/route";
import { GET as inboundShuttleYa } from "@/app/handoff/shuttleya/route";
import { GET as inboundLimousineYa } from "@/app/handoff/limousineya/route";
import { GET as inboundPartyBusYa } from "@/app/handoff/partybusya/route";
import { buildSuiteHandoffToken, decodeSuiteHandoffToken } from "@/lib/dcc/network/networkHandoff";
import { collectAnalyticsRawPayload, resetCollectorVelocityBucketsForTests } from "@/lib/dcc/analytics/collector";
import { flushServerlessAfterTasks } from "@/lib/dcc/analytics/serverlessLifecycle";
import { closeAndResetAnalyticsDbForTests, getAnalyticsSqliteDb } from "@/lib/dcc/analytics/store";
import { resolveCanonicalAnalyticsSite } from "@/lib/dcc/analytics/contract";
import { getAirportBySlug } from "@/lib/dcc/airports";

const TEST_SQLITE_DIR = path.join(os.tmpdir(), "dcc-analytics-suite-92");
const TEST_SQLITE_PATH = path.join(TEST_SQLITE_DIR, `suite-92-${process.pid}-${Date.now()}.sqlite`);

describe("92 — DCC + ShuttleYa + LimousineYa + PartyBusYa Canonical Transport System", () => {
  before(() => {
    closeAndResetAnalyticsDbForTests(true);
    fs.mkdirSync(TEST_SQLITE_DIR, { recursive: true });
    process.env.DCC_ANALYTICS_SQLITE_PATH = TEST_SQLITE_PATH;
    process.env.DCC_ANALYTICS_INTERNAL_SECRET = "dcc-nonprod-internal-collector-v2";
  });

  after(() => {
    closeAndResetAnalyticsDbForTests(true);
  });
  it("builds a single canonical transport-catalog.v1 registry with stable dcc:* IDs, Epic Mountain Express non-commission shuttles, and shared corridors", () => {
    const master = getCanonicalYaCatalogSnapshot();
    assertValidYaCatalogSnapshot(master);

    assert.equal(master.schema_version, "transport-catalog.v1");
    assert.equal(master.schema_status, "v1");
    assert.equal(master.places.length, 51);
    assert.equal(master.corridors?.length, 27);
    assert.equal(master.operators.length, 43);
    assert.equal(master.offerings.length, 88);

    // Every corridor, operator, offering, and route in DCC's canonical registry carries a stable dcc:* ID
    for (const cor of master.corridors ?? []) {
      assert.match(cor.dcc_id ?? "", /^dcc:corridor:/);
    }
    for (const op of master.operators) {
      assert.match(op.dcc_id ?? "", /^dcc:operator:/);
    }
    for (const off of master.offerings) {
      assert.match(off.dcc_id ?? "", /^dcc:offering:/);
      for (const r of off.routes) {
        assert.match(r.dcc_id ?? "", /^dcc:route:/);
      }
    }

    // ANC airport authority exists in DCC and matches plc:us-ak-anc -> dcc:airport:anc
    const ancAirport = getAirportBySlug("ted-stevens-anchorage-international-airport");
    assert.ok(ancAirport);
    assert.equal(ancAirport.iata, "ANC");
    const ancPlace = master.places.find((p) => p.place_id === "plc:us-ak-anc");
    assert.equal(ancPlace?.dcc_id, "dcc:airport:anc");
    assert.equal(ancPlace?.dcc_match_status, "matched");

    // Pilot corridor DEN <-> Breckenridge compares non-commission Epic Mountain Express (per_seat_shared) + GoSno (per_vehicle_private)
    const denBreck = projectYaCatalogForStorefront({ corridor: "cor:den-to-breckenridge" });
    const denBreckOpIds = new Set(denBreck.offerings.map((o) => o.operator_id));
    assert.equal(denBreckOpIds.has("op:epic-mountain-express"), true);
    assert.equal(denBreckOpIds.has("op:gosno"), true);

    // Shared PortMiami corridor spans both ShuttleYa and LimousineYa offerings
    const portMiamiAll = projectYaCatalogForStorefront({ corridor: "cor:mia-to-portmiami" });
    const verticals = new Set(
      portMiamiAll.offerings.map(
        (o) => o.claims.find((c) => c.predicate === "service_vertical")?.value,
      ),
    );
    assert.equal(verticals.has("shuttle"), true);
    assert.equal(verticals.has("limousine"), true);
  });

  it("serves projected /api/v2/feeds/transport-catalog with ETag 304 support and 60s /api/v2/feeds/transport-revocations", async () => {
    const syRes = getCatalogFeed(
      new NextRequest("https://www.destinationcommandcenter.com/api/v2/feeds/transport-catalog?storefront=shuttleya"),
    );
    assert.equal(syRes.status, 200);
    const etag = syRes.headers.get("ETag");
    assert.ok(etag);
    const syJson = await syRes.json();
    assertValidYaCatalogSnapshot(syJson);

    const cachedRes = getCatalogFeed(
      new NextRequest(
        "https://www.destinationcommandcenter.com/api/v2/feeds/transport-catalog?storefront=shuttleya",
        { headers: { "if-none-match": etag } },
      ),
    );
    assert.equal(cachedRes.status, 304);

    const badRes = getCatalogFeed(
      new NextRequest("https://www.destinationcommandcenter.com/api/v2/feeds/transport-catalog?storefront=invalid"),
    );
    assert.equal(badRes.status, 400);

    const revRes = getRevocationsFeed();
    assert.equal(revRes.status, 200);
    const revJson = await revRes.json();
    assert.equal(revJson.schema_version, "transport-catalog-revocations.v1");
    assert.equal(revJson.ttl_seconds, 60);
    assert.ok(getCanonicalYaRevocationOverlay("2026-11-29T06:00:00Z").stale_after);
  });

  it("serves /.well-known/dcc-site manifests for ShuttleYa, LimousineYa, and PartyBusYa", async () => {
    for (const [domain, expectedId] of [
      ["shuttleya.com", "shuttleya"],
      ["limousineya.com", "limousineya"],
      ["partybusya.com", "partybusya"],
    ] as const) {
      const res = await getWellKnownSite(
        new Request(`https://www.destinationcommandcenter.com/.well-known/dcc-site?site=${domain}`),
      );
      assert.equal(res.status, 200);
      const json = await res.json();
      assert.equal(json.schema, "dcc.site-manifest.v1");
      assert.equal(json.site_id, expectedId);
      assert.equal(json.privacy_and_security.exposes_commission_terms, false);
    }
  });

  it("issues and verifies signed bidirectional handoffs for ShuttleYa, LimousineYa, and PartyBusYa without leaking PII", async () => {
    const prevSecret = process.env.DCC_NETWORK_HANDOFF_SIG_SECRET;
    process.env.DCC_NETWORK_HANDOFF_SIG_SECRET = "test-ya-suite-secret-2026";
    try {
      const outSy = goToShuttleYa(
        new NextRequest(
          "https://www.destinationcommandcenter.com/go/dcc-to-shuttleya?corridor=denver-airport-to-breckenridge&airport=DEN&email=leak@example.com&source_page=%2Ftransportation%2Fcolorado",
        ),
      );
      assert.equal(outSy.status, 307);
      const syLoc = new URL(outSy.headers.get("location")!);
      assert.equal(syLoc.origin, "https://shuttleya.com");
      assert.equal(syLoc.pathname, "/handoff/dcc");
      assert.equal(syLoc.searchParams.has("email"), false);
      const syToken = decodeSuiteHandoffToken(syLoc.searchParams.get("dcc_handoff")!);
      assert.equal(syToken.context.corridor, "denver-airport-to-breckenridge");
      assert.equal(syToken.context.dcc_corridor_id, "dcc:corridor:denver-airport-to-breckenridge");
      assert.equal(syToken.context.dcc_place_id, "dcc:airport:den");
      assert.equal("email" in syToken.context, false);

      const outLy = goToLimousineYa(
        new NextRequest(
          "https://www.destinationcommandcenter.com/go/dcc-to-limousineya?port=portmiami&source_page=%2Fports%2Fportmiami",
        ),
      );
      assert.equal(outLy.status, 307);
      assert.match(outLy.headers.get("location")!, /^https:\/\/limousineya\.com\/handoff\/dcc\?/);

      const outPby = goToPartyBusYa(
        new NextRequest(
          "https://www.destinationcommandcenter.com/go/dcc-to-partybusya?venue_slug=red-rocks-amphitheatre&party_size=18&source_page=%2Fred-rocks-transportation",
        ),
      );
      assert.equal(outPby.status, 307);
      assert.match(outPby.headers.get("location")!, /^https:\/\/partybusya\.com\/handoff\/dcc\?/);

      // Inbound valid signed token from ShuttleYa -> /transportation/colorado
      const validBack = buildSuiteHandoffToken({
        registryHandoffId: "dcc:handoff:shuttleya-to-dcc",
        sourceSiteId: "dcc:site:shuttleya",
        destinationSiteId: "dcc:site:destinationcommandcenter",
        context: { dcc_corridor_id: "dcc:corridor:denver-airport-to-breckenridge" },
      });
      const inSy = inboundShuttleYa(
        new NextRequest(
          `https://www.destinationcommandcenter.com/handoff/shuttleya?dcc_handoff=${encodeURIComponent(validBack.payload)}&dcc_sig=${encodeURIComponent(validBack.signature!)}`,
        ),
      );
      assert.equal(inSy.status, 307);
      const inSyLoc = new URL(inSy.headers.get("location")!);
      assert.equal(inSyLoc.pathname, "/transportation/colorado");
      assert.equal(inSyLoc.searchParams.get("handoff_from"), "shuttleya");

      // Tampered signature is ignored when signing secret is active
      const tamperedIn = inboundPartyBusYa(
        new NextRequest(
          `https://www.destinationcommandcenter.com/handoff/partybusya?dcc_handoff=${encodeURIComponent(validBack.payload)}&dcc_sig=tampered_sig`,
        ),
      );
      assert.equal(new URL(tamperedIn.headers.get("location")!).pathname, "/transportation");

      // Inbound LimousineYa airport code -> canonical DCC airport page
      const inLy = inboundLimousineYa(
        new NextRequest("https://www.destinationcommandcenter.com/handoff/limousineya?airport=LAS"),
      );
      assert.equal(new URL(inLy.headers.get("location")!).pathname, "/airports/harry-reid-international-airport");
      await flushServerlessAfterTasks();
    } finally {
      if (prevSecret === undefined) {
        delete process.env.DCC_NETWORK_HANDOFF_SIG_SECRET;
      } else {
        process.env.DCC_NETWORK_HANDOFF_SIG_SECRET = prevSecret;
      }
    }
  });

  it("collects zero-PII YA funnel events on /api/v2/analytics/collect and rejects unauthenticated booking_outcome_confirmed with 403", async () => {
    resetCollectorVelocityBucketsForTests();

    assert.equal(
      resolveCanonicalAnalyticsSite("shuttleya-git-feat-dcc-erichroeseler123-bots-projects.vercel.app").siteId,
      "shuttleya",
    );
    assert.equal(
      resolveCanonicalAnalyticsSite("limousineya-git-feat-dcc-erichroeseler123-bots-projects.vercel.app").siteId,
      "limousineya",
    );
    assert.equal(
      resolveCanonicalAnalyticsSite("partybusya-git-feat-dcc-erichroeseler123-bots-projects.vercel.app").siteId,
      "partybusya",
    );

    // 1. Browser funnel events (page_viewed, comparison_visible, comparison_used, option_selected, seller_handoff_initiated)
    const browserHeaders = new Headers({
      "content-type": "application/json",
      origin: "https://shuttleya.com",
      "user-agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36",
    });

    const funnelBatch = {
      events: [
        {
          logicalEventId: "ya_test_pv_001",
          eventType: "page_viewed",
          site: "shuttleya",
          path: "/routes/denver-airport-to-breckenridge",
          browserSeed: "ya_seed_test_123456",
          sessionId: "ya_sess_test_123456",
          props: {
            pageType: "corridor_comparison",
            corridorId: "cor:den-to-breckenridge",
            dccCorridorId: "dcc:corridor:denver-airport-to-breckenridge",
            email: "strip-me@example.com",
          },
        },
        {
          logicalEventId: "ya_test_cmp_vis_001",
          eventType: "guide_engaged",
          subMilestone: "comparison_visible",
          site: "shuttleya",
          path: "/routes/denver-airport-to-breckenridge",
          browserSeed: "ya_seed_test_123456",
          sessionId: "ya_sess_test_123456",
          props: {
            pageType: "corridor_comparison",
            corridorId: "cor:den-to-breckenridge",
          },
        },
        {
          logicalEventId: "ya_test_cmp_used_001",
          eventType: "guide_engaged",
          subMilestone: "comparison_used",
          site: "limousineya",
          path: "/routes/las-airport-to-las-vegas-strip",
          browserSeed: "ya_seed_test_123456",
          sessionId: "ya_sess_test_123456",
          props: {
            pageType: "corridor_comparison",
            filterField: "ride_mode",
            rideMode: "limo_sprinter",
          },
        },
        {
          logicalEventId: "ya_test_opt_sel_001",
          eventType: "planning_entry_selected",
          subMilestone: "option_selected",
          site: "partybusya",
          path: "/markets/colorado-party-buses",
          browserSeed: "ya_seed_test_123456",
          sessionId: "ya_sess_test_123456",
          props: {
            pageType: "market_comparison",
            operatorId: "op:sunset-limos-denver",
            offeringId: "off:sunset-limos-denver:party-bus-20",
          },
        },
        {
          logicalEventId: "ya_test_seller_click_001",
          eventType: "seller_handoff_initiated",
          site: "shuttleya",
          path: "/routes/denver-airport-to-breckenridge",
          provider: "epicmountainexpress",
          clickId: "sy_clk_test_001",
          props: {
            pageType: "corridor_comparison",
            operatorId: "op:epic-mountain-express",
            offeringId: "off:epic-mountain-express:den-breckenridge-shared-shuttle",
            corridorId: "cor:den-to-breckenridge",
            bookingMethod: "operator_direct_book",
          },
        },
      ],
    };

    const funnelRes = await collectAnalyticsRawPayload({
      rawBodyText: JSON.stringify(funnelBatch),
      headers: browserHeaders,
    });
    assert.equal(funnelRes.status, 202, `Expected 202, got ${funnelRes.status}: ${funnelRes.reason}`);
    assert.equal(funnelRes.accepted, true);
    assert.equal(funnelRes.queuedCount, 5);

    // 2. Unauthenticated browser attempt to claim booking_outcome_confirmed MUST be rejected with 403
    const unauthOutcome = await collectAnalyticsRawPayload({
      rawBodyText: JSON.stringify({
        events: [
          {
            logicalEventId: "ya_unauth_booking_001",
            eventType: "booking_outcome_confirmed",
            site: "shuttleya",
            outcomeType: "confirmed_paid",
          },
        ],
      }),
      headers: browserHeaders,
    });
    assert.equal(unauthOutcome.status, 403);
    assert.equal(unauthOutcome.rejectedUnauthorizedOutcomeCount, 1);

    // 3. Server-authenticated provider/marketplace confirmation succeeds with 202
    const serverHeaders = new Headers({
      "content-type": "application/json",
      "x-dcc-internal-secret": "dcc-nonprod-internal-collector-v2",
    });
    const authOutcome = await collectAnalyticsRawPayload({
      rawBodyText: JSON.stringify({
        events: [
          {
            logicalEventId: "ya_srv_inquiry_001",
            eventType: "booking_outcome_confirmed",
            site: "partybusya",
            provider: "fareharbor",
            clickId: "pby_clk_test_001",
            outcomeType: "inquiry_confirmed",
            props: {
              operatorId: "op:sunset-limos-denver",
              offeringId: "off:sunset-limos-denver:party-bus-20",
            },
          },
        ],
      }),
      headers: serverHeaders,
    });
    assert.equal(authOutcome.status, 202);
    assert.equal(authOutcome.accepted, true);

    // Verify PII ("email") was stripped before persisting to the outbox queue
    const db = getAnalyticsSqliteDb();
    const row = db
      .prepare("SELECT payload_json FROM dcc_analytics_ingest_queue WHERE logical_event_id = ?")
      .get("ya_test_pv_001") as { payload_json: string } | undefined;
    assert.ok(row);
    assert.equal(row.payload_json.includes("strip-me@example.com"), false);
    const parsedRow = JSON.parse(row.payload_json);
    assert.equal(parsedRow.props.pageType, "corridor_comparison");
    assert.equal(parsedRow.props.corridorId, "cor:den-to-breckenridge");
  });
});
