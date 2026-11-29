import test from "node:test";
import assert from "node:assert/strict";
import {
  buildDccHandoffPayload,
  buildDccHandoffUrl,
  buildDccWtaHandoffHref,
  decodeDccHandoffPayload,
} from "@/lib/dcc/internal/handoff";
import { resolveContextualCruiseReturnBanner } from "@/app/components/dcc/ContextualCruiseReturnBanner";
import { resolveCruisePromenadeSailingContext } from "@/lib/dcc/sharedTripRecheck";

test("handoff payload includes canonical cruiseShipSlug when alias matches registry", () => {
  const payload = buildDccHandoffPayload({
    sourceSlug: "dcc",
    portSlug: "juneau",
    topicSlug: "whale-watching",
    cruiseShip: "NCL Bliss",
    date: "2026-07-01",
  });

  assert.equal(payload.source, "dcc");
  assert.equal(payload.version, "1");
  assert.equal(payload.destination.portSlug, "juneau");
  assert.equal(payload.traveler.cruiseShip, "Norwegian Bliss");
  assert.equal(payload.traveler.cruiseShipSlug, "norwegian-bliss");
  assert.equal(payload.traveler.cruiseDate, "2026-07-01");
  assert.equal(payload.booking?.date, "2026-07-01");
  assert.equal(payload.booking?.portSlug, "juneau");
  assert.equal(payload.context?.sourceSlug, "dcc");
  assert.equal(payload.context?.authorityTopic, "whale-watching");
});

test("handoff URL includes payload query and decodes to canonical cruiseShipSlug", () => {
  const url = buildDccHandoffUrl({
    sourceSlug: "dcc",
    portSlug: "juneau",
    topicSlug: "whale-watching",
    cruiseShip: "bliss",
    date: "2026-07-01",
  });

  assert.equal(url.startsWith("/handoff/dcc?"), true);

  const parsed = new URL(`https://example.com${url}`);
  const payloadParam = parsed.searchParams.get("payload");
  assert.ok(payloadParam);
  assert.equal(parsed.searchParams.get("sig"), null);

  const decoded = decodeDccHandoffPayload(payloadParam || "");
  assert.equal(decoded.destination.portSlug, "juneau");
  assert.equal(decoded.traveler.cruiseShip, "Norwegian Bliss");
  assert.equal(decoded.traveler.cruiseShipSlug, "norwegian-bliss");
  assert.equal(decoded.booking?.date, "2026-07-01");
  assert.equal(decoded.context?.authorityTopic, "whale-watching");
});

test("handoff URL adds sig when signing secret is provided", () => {
  const url = buildDccHandoffUrl(
    {
      sourceSlug: "dcc",
      portSlug: "juneau",
      cruiseShip: "NCL Bliss",
    },
    "/handoff/dcc",
    { signingSecret: "test-secret" }
  );
  const parsed = new URL(`https://example.com${url}`);
  assert.ok(parsed.searchParams.get("payload"));
  assert.ok(parsed.searchParams.get("sig"));
});

test("buildDccWtaHandoffHref returns absolute URL when router base is set", () => {
  const href = buildDccWtaHandoffHref(
    {
      sourceSlug: "dcc",
      portSlug: "juneau",
      cruiseShip: "NCL Bliss",
    },
    { routerBaseUrl: "https://wta.example.com" }
  );
  assert.equal(href.startsWith("https://wta.example.com/handoff/dcc?payload="), true);
});

test("buildDccWtaHandoffHref defaults to Last Frontier Shore Excursions origin when no router base is set", () => {
  const previous = process.env.DCC_ROUTER_URL;
  delete process.env.DCC_ROUTER_URL;

  const href = buildDccWtaHandoffHref({
    sourceSlug: "dcc",
    portSlug: "juneau",
    cruiseShip: "NCL Bliss",
  });

  assert.equal(href.startsWith("https://www.lastfrontiershoreexcursions.com/handoff/dcc?payload="), true);

  if (previous) process.env.DCC_ROUTER_URL = previous;
  else delete process.env.DCC_ROUTER_URL;
});

test("ContextualCruiseReturnBanner separates embarkation sailing_date from port_date and handles duplicate/invalid stops", () => {
  const koningsdamCalls = [
    {
      sailingId: "koningsdam-2027-04-24",
      sailingAliases: ["sailing:hal:koningsdam:2027-04-24"],
      stopId: "stop:juneau:2027-04-26",
      shipName: "Koningsdam",
      shipSlug: "koningsdam",
      portSlug: "juneau",
      callDate: "2027-04-26",
      arrivalTime: "13:30",
      departureTime: "22:00",
      timeBasis: "local_port_time" as const,
      publishedAllAboardTime: null,
      publishedAllAboardSource: null,
      modeledAllAboardTime: "21:30",
      modelRule: "departure_minus_30" as const,
      returnPoint: null,
      scheduleSource: {
        url: "https://cruisepromenade.com/api/verified-sailings/koningsdam/2027-04-24",
        kind: "shared_sailing_record" as const,
        checkedAt: "2026-11-24",
      },
      status: "partial" as const,
    },
  ];

  const activeParams = new URLSearchParams({
    source: "cruisepromenade",
    sailing: "sailing:hal:koningsdam:2027-04-24",
    ship: "Koningsdam",
    sailing_date: "2027-04-24",
    port: "juneau",
    port_date: "2027-04-26",
    stop_id: "stop:juneau:2027-04-26",
    shipArrival: "13:30",
    shipDeparture: "22:00",
    allAboard: "21:30",
    allAboardSource: "modeled",
    partySize: "2",
  });
  const preResolved = resolveCruisePromenadeSailingContext(activeParams, {
    pagePortSlug: "juneau",
    scheduledPortCallsOverride: koningsdamCalls,
  });
  const banner = resolveContextualCruiseReturnBanner(activeParams, {
    fallbackPortSlug: "juneau",
    currentPathname: "/ports/juneau",
    preResolvedCpContext: preResolved,
  });

  assert.ok(banner);
  assert.equal(banner.contextStatus, "active");
  assert.equal(banner.embarkationDate, "2027-04-24");
  assert.equal(banner.portDate, "2027-04-26");
  assert.match(banner.sublabel, /Embarkation: 2027-04-24/);
  assert.match(banner.sublabel, /Port call: 2027-04-26/);
  assert.match(banner.sublabel, /Departure: 22:00/);
  assert.match(banner.sublabel, /All-aboard: 21:30 \(modeled\)/);

  const returnUrl = new URL(banner.href);
  assert.equal(returnUrl.searchParams.get("sailDate"), "2027-04-24");
  assert.equal(returnUrl.searchParams.get("sailing_date"), "2027-04-24");
  assert.equal(returnUrl.searchParams.get("port_date"), "2027-04-26");
  assert.equal(returnUrl.searchParams.get("stop_id"), "stop:juneau:2027-04-26");
  assert.notEqual(returnUrl.searchParams.get("sailDate"), "2027-04-26");

  // Duplicate stop without stop_id -> honest ambiguous_stop state with distinct stop choices
  const duplicateParams = new URLSearchParams({
    source: "cruisepromenade",
    sailing: "sailing:rccl:independence-of-the-seas:2027-01-24",
    port: "portmiami",
  });
  const duplicateBanner = resolveContextualCruiseReturnBanner(duplicateParams, {
    fallbackPortSlug: "portmiami",
    currentPathname: "/ports/portmiami",
  });
  assert.ok(duplicateBanner);
  assert.equal(duplicateBanner.contextStatus, "ambiguous_stop");
  assert.equal(duplicateBanner.stopChoices?.length, 2);
  assert.equal(duplicateBanner.stopChoices?.[0]?.stopId, "stop:miami:2027-01-24");
  assert.equal(duplicateBanner.stopChoices?.[1]?.stopId, "stop:miami:2027-01-31");

  // Missing sailing ID on port-day handoff -> unavailable notice, never treats port_date as sailDate
  const missingSailingBanner = resolveContextualCruiseReturnBanner(
    new URLSearchParams({
      source: "cruisepromenade",
      port: "juneau",
      port_date: "2027-04-26",
      ship: "Unverified Vessel",
      shipArrival: "13:30",
    }),
    { fallbackPortSlug: "juneau", currentPathname: "/ports/juneau" },
  );
  assert.ok(missingSailingBanner);
  assert.equal(missingSailingBanner.contextStatus, "unavailable");
  assert.equal(missingSailingBanner.contextReason, "missing_sailing_id");
  const fallbackReturnUrl = new URL(missingSailingBanner.href);
  assert.equal(fallbackReturnUrl.searchParams.get("sailDate"), null);
});
