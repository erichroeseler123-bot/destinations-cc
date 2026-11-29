import test from "node:test";
import assert from "node:assert/strict";
import { NextRequest } from "next/server";
import {
  buildHostedSailingId,
  buildPhysicalSailingId,
  buildPrivateCommunityId,
  buildTravelerPlanReference,
  resolvePhysicalSailingIdStrict,
} from "@/lib/dcc/cruise/canonicalHostedCruiseContract";
import {
  getDccCanonicalHostedCatalogSnapshot,
  resolveDccPhysicalSailingIdentity,
} from "@/lib/dcc/cruise/hostedCatalogRegistry";
import { listDccFactVerificationQueue } from "@/lib/dcc/cruise/canonicalLocationsAndRoutePatterns";
import {
  computeStrongRfc8785Etag,
  getSignedHostedCatalogSnapshotEnvelope,
} from "@/lib/dcc/cruise/hostedProvenanceLedger";
import {
  jwsCompactVerifyEdDsa,
  rfc8785Canonicalize,
} from "@/lib/dcc/machine/v03/rfc8785AndJws";
import { GET as getHostedCatalog } from "@/app/api/v1/cruises/hosted-catalog/route";
import {
  buildPortPageMetadata,
  toScheduledCruisePortCallsOverride,
} from "@/app/ports/[slug]/PortPageShared";
import { resolveContextualCruiseReturnBanner } from "@/app/components/dcc/ContextualCruiseReturnBanner";
import {
  resolveCruisePortExcursionProfile,
  resolveScheduledPortCall,
} from "@/lib/dcc/cruisePortExcursionCatalogEngine";
import {
  buildSafePlannerSearchParamsFromCpContext,
  evaluateUnifiedJuneauTripRecheckSync,
  resolveCruisePromenadeSailingContext,
  resolveCruisePromenadeSailingContextAsync,
} from "@/lib/dcc/sharedTripRecheck";

test("Track 1A DCC 1: 4-step lineCode resolution order & refusal to guess from ship name", () => {
  // Step 1: Verified physical-sailing record's canonical cruise-line field wins first
  const step1 = resolveDccPhysicalSailingIdentity({
    shipSlug: "symphony-of-the-seas",
    sailDate: "2027-01-31",
    verifiedSailingCruiseLine: "rccl",
    cruiseLineInput: "Unknown Label",
    isSyntheticTest: true,
  });
  assert.equal(step1.physicalSailingId, "sailing:rccl:symphony-of-the-seas:2027-01-31");
  assert.equal(step1.resolutionSource, "verified_sailing_record");
  assert.equal(step1.verificationFindingId, null);

  // Step 2: DCC cruise-line alias/canonicalization resolver
  const step2 = resolveDccPhysicalSailingIdentity({
    shipSlug: "custom-charter-vessel",
    sailDate: "2027-03-15",
    verifiedSailingCruiseLine: null,
    cruiseLineInput: "Norwegian Cruise Line",
    datedShipRegistryOverride: [],
    isSyntheticTest: true,
  });
  assert.equal(step2.physicalSailingId, "sailing:ncl:custom-charter-vessel:2027-03-15");
  assert.equal(step2.resolutionSource, "cruise_line_alias_resolver");

  // Step 3: Explicitly sourced dated ship/operator registry ONLY when exactly one assignment is effective on sailDate
  const step3Unambiguous = resolveDccPhysicalSailingIdentity({
    shipSlug: "royal-princess",
    sailDate: "2027-06-10",
    verifiedSailingCruiseLine: null,
    cruiseLineInput: null,
    datedShipRegistryOverride: [
      {
        shipSlug: "royal-princess",
        canonicalLineCode: "pcl",
        sourceUrl: "https://www.princess.com/ships-and-experience/ships/rp-royal-princess",
        verifiedAtIso: "2026-11-17T00:00:00Z",
        effectiveFromIsoDate: "2013-06-16",
        effectiveThroughIsoDate: null,
      },
    ],
    isSyntheticTest: true,
  });
  // Crucial proof: "royal-princess" resolves to "pcl" from sourced dated registry, NEVER "rccl" from "royal-" prefix
  assert.equal(step3Unambiguous.physicalSailingId, "sailing:pcl:royal-princess:2027-06-10");
  assert.equal(step3Unambiguous.resolutionSource, "dated_ship_operator_registry");

  // Step 3 rejects debutYear/unsourced entries and NEVER infers operator history from current brand or debutYear
  const noDebutYearInference = resolveDccPhysicalSailingIdentity({
    shipSlug: "adventure-of-the-seas",
    sailDate: "2028-04-12",
    verifiedSailingCruiseLine: null,
    cruiseLineInput: null,
    isSyntheticTest: true,
  });
  assert.equal(noDebutYearInference.physicalSailingId, null);
  assert.equal(noDebutYearInference.resolutionSource, "unresolved");
  assert.ok(noDebutYearInference.verificationFindingId?.includes("unrecognized_or_missing_line_code"));

  // Step 3 ambiguous multi-operator date window -> falls through to Step 4 null + verification finding
  const step3Ambiguous = resolveDccPhysicalSailingIdentity({
    shipSlug: "transferred-ocean-ship",
    sailDate: "2027-05-01",
    verifiedSailingCruiseLine: null,
    cruiseLineInput: null,
    datedShipRegistryOverride: [
      {
        shipSlug: "transferred-ocean-ship",
        canonicalLineCode: "cel",
        sourceUrl: "https://www.celebritycruises.com/cruise-ships",
        verifiedAtIso: "2026-11-17T00:00:00Z",
        effectiveFromIsoDate: "2020-01-01",
        effectiveThroughIsoDate: "2027-12-31",
      },
      {
        shipSlug: "transferred-ocean-ship",
        canonicalLineCode: "tui",
        sourceUrl: "https://www.meinschiff.com/",
        verifiedAtIso: "2026-11-17T00:00:00Z",
        effectiveFromIsoDate: "2027-01-01",
        effectiveThroughIsoDate: null,
      },
    ],
    isSyntheticTest: true,
  });
  assert.equal(step3Ambiguous.physicalSailingId, null);
  assert.equal(step3Ambiguous.resolutionSource, "unresolved");
  assert.ok(step3Ambiguous.verificationFindingId?.includes("ambiguous_dated_ship_operator"));

  // Step 4: Unresolved vessel whose shipSlug starts with "carnival-" must NOT guess "ccl" from ship name alone!
  const step4Unresolved = resolvePhysicalSailingIdStrict({
    shipSlug: "carnival-named-unverified-yacht",
    sailDate: "2027-08-19",
    verifiedSailingCruiseLine: null,
    cruiseLineInput: "Unverified Private Charter LLC",
    datedShipRegistry: [],
    isSyntheticTest: true,
    onUnresolvedFinding: () => "vf_test_unresolved_1",
  });
  assert.equal(step4Unresolved.physicalSailingId, null);
  assert.equal(step4Unresolved.lineCode, null);
  assert.equal(step4Unresolved.resolutionSource, "unresolved");
  assert.equal(step4Unresolved.verificationFindingId, "vf_test_unresolved_1");

  const findings = listDccFactVerificationQueue({ includeSyntheticTest: true });
  assert.ok(
    findings.some(
      (f) =>
        f.verificationId === step3Ambiguous.verificationFindingId &&
        f.entityType === "physical_sailing" &&
        f.state === "needs_review",
    ),
  );
  // Synthetic findings never pollute the production verification queue
  const prodFindings = listDccFactVerificationQueue({ includeSyntheticTest: false });
  assert.equal(
    prodFindings.some((f) => f.verificationId === step3Ambiguous.verificationFindingId),
    false,
  );
});

test("Track 1A DCC 2: Co-hosted departures share physicalSailingId while retaining distinct hostedSailingId & communityId", () => {
  const snap = getDccCanonicalHostedCatalogSnapshot({});
  const symphonyCoSailings = snap.hostedSailings.filter(
    (s) => s.physicalSailingId === "sailing:rccl:symphony-of-the-seas:2027-01-31",
  );
  assert.ok(symphonyCoSailings.length >= 2, "Expected >= 2 co-sailings on Symphony of the Seas 2027-01-31");

  const arno = symphonyCoSailings.find((s) => s.organizerSlug === "arnos-bear-cruises");
  const rgv = symphonyCoSailings.find((s) => s.organizerSlug === "welcome-home-rgv");
  assert.ok(arno);
  assert.ok(rgv);

  assert.equal(arno.physicalSailingId, "sailing:rccl:symphony-of-the-seas:2027-01-31");
  assert.equal(rgv.physicalSailingId, "sailing:rccl:symphony-of-the-seas:2027-01-31");
  assert.notEqual(arno.hostedSailingId, rgv.hostedSailingId);
  assert.equal(
    arno.hostedSailingId,
    buildHostedSailingId("arnos-bear-cruises", "rccl", "symphony-of-the-seas", "2027-01-31"),
  );
  assert.equal(
    rgv.hostedSailingId,
    buildHostedSailingId("welcome-home-rgv", "rccl", "symphony-of-the-seas", "2027-01-31"),
  );
  assert.notEqual(arno.communityId, rgv.communityId);
  assert.equal(
    arno.communityId,
    buildPrivateCommunityId("arnos-bear-cruises", "symphony-of-the-seas", "2027-01-31"),
  );

  const legacyPlanRef = buildTravelerPlanReference({
    lineInput: "rccl",
    shipSlug: "symphony-of-the-seas",
    sailDate: "2027-01-31",
    organizerSlug: "arnos-bear-cruises",
  });
  assert.deepEqual(legacyPlanRef, {
    sailingId: "sailing:rccl:symphony-of-the-seas:2027-01-31",
    hostedSailingId: arno.hostedSailingId,
    communityId: arno.communityId,
  });

  const expandedPlanRef = buildTravelerPlanReference({
    lineInput: "rccl",
    shipSlug: "symphony-of-the-seas",
    sailDate: "2027-01-31",
    organizerSlug: "arnos-bear-cruises",
    includePhysicalSailingId: true,
  });
  assert.equal(
    expandedPlanRef.physicalSailingId,
    buildPhysicalSailingId("rccl", "symphony-of-the-seas", "2027-01-31"),
  );
  assert.equal(expandedPlanRef.sailingId, expandedPlanRef.physicalSailingId);
  assert.equal(expandedPlanRef.hostedSailingId, arno.hostedSailingId);
  assert.equal(expandedPlanRef.communityId, arno.communityId);
});

test("Track 1A DCC 3: Signed payload & strong RFC 8785 ETag compatibility on /api/v1/cruises/hosted-catalog", async () => {
  // Legacy object projection without optional fields remains byte-for-byte canonical-equivalent
  const legacyObj = {
    hostedSailingId: "hosted-sailing:arnos-bear-cruises:rccl:symphony-of-the-seas:2027-01-31",
    physicalSailingId: "sailing:rccl:symphony-of-the-seas:2027-01-31",
    sailingSlug: "symphony-of-the-seas-2027-01-31",
  };
  const omittedOptionalObj = {
    hostedSailingId: "hosted-sailing:arnos-bear-cruises:rccl:symphony-of-the-seas:2027-01-31",
    physicalSailingId: "sailing:rccl:symphony-of-the-seas:2027-01-31",
    sailingSlug: "symphony-of-the-seas-2027-01-31",
    ...(undefined ? { communityId: "unused" } : {}),
  };
  assert.equal(rfc8785Canonicalize(legacyObj), rfc8785Canonicalize(omittedOptionalObj));

  // Expanded representation produces a distinct ETag and returns 304 ONLY for the matching ETag
  const expandedObj = {
    ...legacyObj,
    communityId: "community:arnos-bear-cruises:symphony-of-the-seas:2027-01-31",
  };
  const legacyEtag = computeStrongRfc8785Etag(legacyObj).etag;
  const expandedEtag = computeStrongRfc8785Etag(expandedObj).etag;
  assert.notEqual(legacyEtag, expandedEtag);

  const req1 = new NextRequest(
    "https://www.destinationcommandcenter.com/api/v1/cruises/hosted-catalog?organizer=arnos-bear-cruises",
  );
  const res1 = await getHostedCatalog(req1);
  assert.equal(res1.status, 200);
  const etag1 = res1.headers.get("etag");
  assert.ok(etag1);
  const body1 = await res1.json();
  assert.equal(body1.snapshot.contractVersion, "2026-11-15.v1");
  assert.equal(
    body1.snapshot.hostedSailings[0].physicalSailingId,
    "sailing:rccl:symphony-of-the-seas:2027-01-31",
  );
  assert.equal(
    body1.snapshot.hostedSailings[0].communityId,
    "community:arnos-bear-cruises:symphony-of-the-seas:2027-01-31",
  );

  // Matching ETag -> 304 Not Modified
  const reqMatch = new NextRequest(
    "https://www.destinationcommandcenter.com/api/v1/cruises/hosted-catalog?organizer=arnos-bear-cruises",
    { headers: { "If-None-Match": etag1 } },
  );
  const resMatch = await getHostedCatalog(reqMatch);
  assert.equal(resMatch.status, 304);

  // Stale/different ETag -> 200 OK with fresh ETag (never reuses stale ETag)
  const reqStale = new NextRequest(
    "https://www.destinationcommandcenter.com/api/v1/cruises/hosted-catalog?organizer=arnos-bear-cruises",
    { headers: { "If-None-Match": legacyEtag } },
  );
  const resStale = await getHostedCatalog(reqStale);
  assert.equal(resStale.status, 200);
  assert.equal(resStale.headers.get("etag"), etag1);

  // Signed JWS envelope verifies cleanly for expanded snapshot
  const snap = getDccCanonicalHostedCatalogSnapshot({ organizerSlug: "arnos-bear-cruises" });
  const signedEnv = await getSignedHostedCatalogSnapshotEnvelope(snap);
  assert.ok(signedEnv.jwsCompact);
  if (signedEnv.alg === "EdDSA" && signedEnv.publicKeyJwk) {
    const verified = jwsCompactVerifyEdDsa(signedEnv.jwsCompact, signedEnv.publicKeyJwk);
    assert.equal(verified.valid, true);
  }
});

test("Track 1A DCC 4: Cruise Promenade -> DCC Juneau Koningsdam handoff unifies all port modules without Royal Princess / 08:00 fallback", async () => {
  const mockFetch: typeof fetch = async (input) => {
    const url = String(input);
    if (url.endsWith("/api/verified-sailings/koningsdam/2027-04-24")) {
      return new Response(
        JSON.stringify({
          verified: true,
          sailing: {
            sailingId: "koningsdam-2027-04-24",
            physicalSailingId: "sailing:hal:koningsdam:2027-04-24",
            shipSlug: "koningsdam",
            shipName: "Koningsdam",
            sailDate: "2027-04-24",
            itineraryDays: [
              {
                dayNumber: 1,
                dayType: "embark",
                portName: "Vancouver, BC",
                portSlug: "vancouver",
                departureTime: "16:00",
              },
              { dayNumber: 2, dayType: "sea", portName: "Inside Passage" },
              {
                dayNumber: 3,
                dayType: "port",
                portName: "Juneau, Alaska",
                portSlug: "juneau",
                arrivalTime: "13:30",
                departureTime: "22:00",
                allAboardTime: "21:30",
                allAboardSource: "modeled",
              },
            ],
            provenance: {
              sourceUrl: "https://www.hollandamerica.com/en/us/find-a-cruise",
              recordId: "hal-koningsdam-2027-04-24",
              lastVerified: "2026-11-24",
            },
          },
        }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      );
    }
    return new Response(JSON.stringify({ verified: false }), { status: 404 });
  };

  const query = {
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
  };

  const { resolution, verifiedPortCallsOverride } =
    await resolveCruisePromenadeSailingContextAsync(query, {
      pagePortSlug: "juneau",
      fetchImpl: mockFetch,
    });

  assert.equal(resolution.status, "active");
  assert.equal(resolution.context.shipName, "Koningsdam");
  assert.equal(resolution.context.embarkationDate, "2027-04-24");
  assert.equal(resolution.context.portDate, "2027-04-26");
  assert.equal(resolution.context.stopId, "stop:juneau:2027-04-26");
  assert.equal(resolution.context.shipArrivalTime, "13:30");
  assert.equal(resolution.context.shipDepartureTime, "22:00");
  assert.equal(resolution.context.allAboardTime, "21:30");
  assert.equal(resolution.context.allAboardSource, "modeled_planning_unverified");

  // 1. Banner uses exact validated context and distinct embarkation vs port-call dates
  const banner = resolveContextualCruiseReturnBanner(query, {
    fallbackPortSlug: "juneau",
    currentPathname: "/ports/juneau",
    preResolvedCpContext: resolution,
  });
  assert.ok(banner);
  assert.equal(banner.shipName, "Koningsdam");
  assert.equal(banner.embarkationDate, "2027-04-24");
  assert.equal(banner.portDate, "2027-04-26");

  // 2. Excursion catalog schedule resolver receives the same Koningsdam context
  const juneauProfile = resolveCruisePortExcursionProfile("juneau")!;
  const catalogWindow = resolveScheduledPortCall({
    portSlug: "juneau",
    sailingDate: resolution.context.portDate,
    embarkationDate: resolution.context.embarkationDate,
    stopId: resolution.context.stopId,
    shipSlug: resolution.context.shipSlug,
    sailingId: resolution.context.canonicalSailingId,
    shipArrivalTime: resolution.context.shipArrivalTime,
    shipAllAboardTime: resolution.context.allAboardTime,
    shipDepartureTime: resolution.context.shipDepartureTime,
    profile: juneauProfile,
    scheduledPortCallsOverride: toScheduledCruisePortCallsOverride(
      verifiedPortCallsOverride,
    ),
  });
  assert.equal(catalogWindow.shipName, "Koningsdam");
  assert.equal(catalogWindow.shipArrivalTime, "13:30");
  assert.equal(catalogWindow.shipDepartureTime, "22:00");
  assert.equal(catalogWindow.shipAllAboardTime, "21:30");
  assert.equal(catalogWindow.sailingDate, "2027-04-26");
  assert.equal(catalogWindow.embarkationDate, "2027-04-24");

  // 3. Juneau planner + SharedTripRecheckCard receive safe validated params with zero Royal Princess / 08:00 fallback
  const safePlannerParams = buildSafePlannerSearchParamsFromCpContext(
    resolution,
    query,
  );
  assert.equal(safePlannerParams.cp_validated, "1");
  assert.equal(safePlannerParams.ship, "Koningsdam");
  assert.equal(safePlannerParams.shipArrival, "13:30");
  assert.equal(safePlannerParams.arrive, "13:30");
  assert.equal(safePlannerParams.shipDeparture, "22:00");
  assert.equal(safePlannerParams.allAboard, "21:30");
  assert.equal(safePlannerParams.port_date, "2027-04-26");
  assert.equal(safePlannerParams.sailing_date, "2027-04-24");

  const recheck = evaluateUnifiedJuneauTripRecheckSync({
    ship: String(safePlannerParams.ship),
    sailingId: String(safePlannerParams.sailing),
    stopId: String(safePlannerParams.stop_id),
    embarkationDate: String(safePlannerParams.sailing_date),
    date: String(safePlannerParams.port_date),
    arrivalTime: String(safePlannerParams.shipArrival),
    departureTime: String(safePlannerParams.shipDeparture),
    allAboardTime: String(safePlannerParams.allAboard),
    allAboardSource: "modeled_planning_unverified",
  });
  assert.equal(recheck.input.ship, "Koningsdam");
  assert.notEqual(recheck.input.ship, "Royal Princess");
  assert.equal(recheck.input.arrivalTime, "13:30");
  assert.notEqual(recheck.input.arrivalTime, "08:00");
  assert.equal(recheck.input.departureTime, "22:00");
  assert.equal(recheck.recheckCard.sailingSummary?.shipName, "Koningsdam");
  assert.equal(recheck.recheckCard.sailingSummary?.embarkationDate, "2027-04-24");
  assert.equal(recheck.recheckCard.sailingSummary?.portDate, "2027-04-26");
  assert.equal(recheck.recheckCard.sailingSummary?.departureTime, "22:00");
  assert.match(recheck.recheckCard.whatChanged, /Koningsdam/);
  assert.doesNotMatch(recheck.recheckCard.whatChanged, /Royal Princess/);
});

test("Track 1A DCC 5: Duplicate-stop stop_id disambiguation, invalid/missing sailing fallback, and clean canonical metadata", async () => {
  const mock404Fetch: typeof fetch = async () =>
    new Response(JSON.stringify({ verified: false }), { status: 404 });

  // Duplicate stop on INDY-2027-01-24 (Miami 2027-01-24 embark + 2027-01-31 debark)
  const ambig = resolveCruisePromenadeSailingContext(
    {
      source: "cruisepromenade",
      sailing: "sailing:rccl:independence-of-the-seas:2027-01-24",
      port: "portmiami",
    },
    { pagePortSlug: "portmiami" },
  );
  assert.equal(ambig.status, "ambiguous_stop");
  assert.equal(ambig.candidateStops.length, 2);
  assert.deepEqual(
    buildSafePlannerSearchParamsFromCpContext(ambig, { ship: "Spoofed" }),
    { cp_context_blocked: "1" },
  );

  const resolvedStop2 = resolveCruisePromenadeSailingContext(
    {
      source: "cruisepromenade",
      sailing: "sailing:rccl:independence-of-the-seas:2027-01-24",
      port: "portmiami",
      stop_id: "stop:miami:2027-01-31",
    },
    { pagePortSlug: "portmiami" },
  );
  assert.equal(resolvedStop2.status, "active");
  assert.equal(resolvedStop2.context.portDate, "2027-01-31");
  assert.equal(resolvedStop2.context.embarkationDate, "2027-01-24");
  assert.equal(resolvedStop2.context.shipArrivalTime, "06:00");
  assert.equal(resolvedStop2.context.shipDepartureTime, null);

  // Invalid / unresolvable sailing reference -> unavailable + blocked planner params
  const invalidRes = await resolveCruisePromenadeSailingContextAsync(
    {
      source: "cruisepromenade",
      sailing: "sailing:hal:koningsdam:2099-01-01",
      ship: "Fake Ship",
      port: "juneau",
      port_date: "2099-01-03",
      shipArrival: "13:30",
      shipDeparture: "22:00",
      allAboard: "21:30",
    },
    { pagePortSlug: "juneau", fetchImpl: mock404Fetch },
  );
  assert.equal(invalidRes.resolution.status, "unavailable");
  assert.equal(invalidRes.resolution.reason, "sailing_not_found");
  assert.deepEqual(
    buildSafePlannerSearchParamsFromCpContext(invalidRes.resolution, {
      ship: "Fake Ship",
      shipArrival: "13:30",
    }),
    { cp_context_blocked: "1" },
  );

  // Clean canonical URL for /ports/juneau remains independent of query params
  const metadata = buildPortPageMetadata("juneau", false);
  assert.equal(
    metadata.alternates?.canonical,
    "https://destinationcommandcenter.com/ports/juneau",
  );
});
