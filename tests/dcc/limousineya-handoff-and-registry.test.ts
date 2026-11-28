import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import test from "node:test";
import { NextRequest } from "next/server";
import { GET as getOutboundLimousineYa } from "../../app/go/dcc-to-limousineya/route";
import { GET as getInboundLimousineYa } from "../../app/handoff/limousineya/route";
import {
  buildSuiteHandoffToken,
  decodeSuiteHandoffToken,
} from "../../lib/dcc/network/networkHandoff";
import { resolveNetworkRecord } from "../../lib/dcc/networkRecordResolver";
import { getDccRegisteredSiteManifestV1 } from "../../lib/dcc/portfolioNetworkRegistry";
import { getDccSiteTruth } from "../../lib/dcc/siteTruth";

const repo = process.cwd();

test("LimousineYa is registered across DCC truth, sites.v1, handoffs.v1, intent-ownership.v1, manifests, and /network/limousineya while preserving PartyBusYa & ShuttleYa", () => {
  const sites = JSON.parse(readFileSync(resolve(repo, "data/network/sites.v1.json"), "utf8"));
  const bySiteId = new Map(sites.sites.map((s: { site_id: string }) => [s.site_id, s]));

  assert.ok(bySiteId.has("dcc:site:shuttleya"), "preserves ShuttleYa");
  assert.ok(bySiteId.has("dcc:site:partybusya"), "preserves PartyBusYa");
  const limoSite: any = bySiteId.get("dcc:site:limousineya");
  assert.ok(limoSite);
  assert.equal(limoSite.domain, "limousineya.com");
  assert.equal(limoSite.promotion_status, "active");
  assert.equal(limoSite.takes_direct_payment, false);
  assert.equal(limoSite.live_driver_checkin_in_catalog, false);

  const handoffs = JSON.parse(readFileSync(resolve(repo, "data/network/handoffs.v1.json"), "utf8"));
  const handoffIds = new Set(handoffs.handoffs.map((h: { handoff_id: string }) => h.handoff_id));
  assert.equal(handoffIds.has("dcc:handoff:dcc-to-limousineya"), true);
  assert.equal(handoffIds.has("dcc:handoff:limousineya-to-dcc"), true);
  assert.equal(handoffIds.has("dcc:handoff:dcc-to-partybusya"), true);
  assert.equal(handoffIds.has("dcc:handoff:dcc-to-shuttleya"), true);

  const intents = JSON.parse(
    readFileSync(resolve(repo, "data/network/intent-ownership.v1.json"), "utf8"),
  );
  const limoIntent = intents.intents.find(
    (i: { intent_id: string }) => i.intent_id === "dcc:intent:chauffeured-limousine-and-sprinter",
  );
  assert.ok(limoIntent);
  assert.equal(limoIntent.primary_owner, "dcc:site:limousineya");

  const truth = getDccSiteTruth("limousineya");
  assert.ok(truth);
  assert.equal(truth.url, "https://limousineya.com");
  assert.equal(truth.booking?.takes_payment, false);
  assert.equal(truth.public_claims?.live_driver_checkin_in_catalog, false);

  const manifest = getDccRegisteredSiteManifestV1("limousineya");
  assert.ok(manifest);
  assert.equal(manifest.site_id, "limousineya");
  assert.ok(manifest.canonical_domains.includes("limousineya.com"));

  const networkRecord = resolveNetworkRecord("limousineya");
  assert.ok(networkRecord);
  assert.equal(networkRecord.dccId, "dcc:site:limousineya");
  assert.equal(networkRecord.domain, "limousineya.com");
  assert.equal(networkRecord.linkBackUrl, "https://limousineya.com/");
});

test("Measured two-way DCC <-> LimousineYa handoffs preserve context and redirect with 307 + noindex", () => {
  const outRes = getOutboundLimousineYa(
    new NextRequest(
      "https://www.destinationcommandcenter.com/go/dcc-to-limousineya?destination=Las+Vegas&state=NV&airport=LAS&dcc_place_id=dcc%3Aplace%3Aus-nv-las-vegas-nv%3A0001&source_page=%2Fvegas",
    ),
  );
  assert.equal(outRes.status, 307);
  assert.equal(outRes.headers.get("x-robots-tag"), "noindex, nofollow");

  const outUrl = new URL(outRes.headers.get("location") || "");
  assert.equal(outUrl.origin, "https://limousineya.com");
  assert.equal(outUrl.pathname, "/handoff/dcc");
  const payload = outUrl.searchParams.get("dcc_handoff");
  assert.ok(payload);

  const decoded = decodeSuiteHandoffToken(payload);
  assert.equal(decoded.registryHandoffId, "dcc:handoff:dcc-to-limousineya");
  assert.equal(decoded.destinationSiteId, "dcc:site:limousineya");
  assert.equal(decoded.context.airport, "LAS");
  assert.equal(decoded.context.dcc_place_id, "dcc:place:us-nv-las-vegas-nv:0001");

  const returnToken = buildSuiteHandoffToken({
    registryHandoffId: "dcc:handoff:limousineya-to-dcc",
    sourceSiteId: "dcc:site:limousineya",
    destinationSiteId: "dcc:site:destination-command-center",
    sourcePage: "/companies/presidential-limousine-las-vegas",
    context: {
      target: "las",
      state: "NV",
    },
  });

  const inRes = getInboundLimousineYa(
    new NextRequest(
      `https://www.destinationcommandcenter.com/handoff/limousineya?src=limousineya&dcc_handoff=${encodeURIComponent(returnToken.payload)}`,
    ),
  );
  assert.equal(inRes.status, 307);
  assert.equal(inRes.headers.get("x-robots-tag"), "noindex, nofollow");
  const inUrl = new URL(inRes.headers.get("location") || "");
  assert.equal(inUrl.pathname, "/airports/harry-reid-international-airport");
  assert.equal(inUrl.searchParams.get("handoff_from"), "limousineya");
  assert.equal(inUrl.searchParams.get("handoff_id"), returnToken.token.handoffId);

  const portMiamiRes = getInboundLimousineYa(
    new NextRequest(
      "https://www.destinationcommandcenter.com/handoff/limousineya?target=port-miami&state=fl",
    ),
  );
  assert.equal(portMiamiRes.status, 307);
  const portMiamiUrl = new URL(portMiamiRes.headers.get("location") || "");
  assert.equal(portMiamiUrl.pathname, "/ports/portmiami");
});
