import crypto from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { collectAnalyticsRawPayload } from "@/lib/dcc/analytics/collector";
import { scheduleServerlessAfterTask } from "@/lib/dcc/analytics/serverlessLifecycle";
import {
  buildSuiteHandoffToken,
  decodeSuiteHandoffToken,
  verifySuiteHandoffToken,
} from "@/lib/dcc/network/networkHandoff";
import { FORBIDDEN_URL_PII_FIELDS } from "@/lib/dcc/portfolioNetworkRegistry";
import {
  getYaCorridorByIdOrSlug,
  getYaPlaceByIdOrCode,
  type YaStorefrontId,
} from "@/lib/dcc/transport/yaCanonicalCatalog";

const FORBIDDEN_SET = new Set<string>(FORBIDDEN_URL_PII_FIELDS);

const DEFAULT_STOREFRONT_ORIGINS: Record<YaStorefrontId, string> = {
  shuttleya: "https://shuttleya.com",
  limousineya: "https://limousineya.com",
  partybusya: "https://partybusya.com",
};

const INTENT_IDS: Record<YaStorefrontId, string> = {
  shuttleya: "dcc:intent:point-to-point-shuttle-corridors",
  limousineya: "dcc:intent:chauffeured-limousine-and-sprinter",
  partybusya: "dcc:intent:party-bus-group-charter",
};

const ALLOWED_OUTBOUND_KEYS = [
  "corridor",
  "route",
  "origin",
  "destination",
  "city",
  "state",
  "airport",
  "port",
  "venue_slug",
  "party_size",
  "luggage_count",
  "occasion",
  "vehicle_class",
  "ride_mode",
  "search_path",
  "target_path",
  "dcc_corridor_id",
  "dcc_place_id",
  "dcc_operator_id",
  "dcc_offering_id",
  "event_date",
] as const;

const CANONICAL_DCC_RETURN_PATHS: Record<string, string> = {
  // Canonical DCC IDs
  "dcc:airport:den": "/airports/denver-international-airport",
  "dcc:airport:las": "/airports/harry-reid-international-airport",
  "dcc:airport:mia": "/airports/miami-international-airport",
  "dcc:airport:fll": "/airports/fort-lauderdale-hollywood-international-airport",
  "dcc:airport:sea": "/airports/seattle-tacoma-international-airport",
  "dcc:airport:mco": "/airports/orlando-international-airport",
  "dcc:airport:iah": "/airports/george-bush-intercontinental-airport",
  "dcc:airport:hou": "/airports/william-p-hobby-airport",
  "dcc:airport:anc": "/airports/ted-stevens-anchorage-international-airport",
  "dcc:port:us-whittier:0001": "/ports/whittier",
  "dcc:port:us-seward:0001": "/ports/seward",
  "dcc:port:us-seattle:0001": "/ports/seattle",
  "dcc:port:us-galveston:0001": "/ports/galveston",
  "dcc:port:us-port-canaveral:0001": "/ports/port-canaveral",
  "dcc:port:us-port-everglades:0001": "/ports/port-everglades",
  "dcc:port:us-portmiami:0001": "/ports/portmiami",
  "dcc:port:pr-san-juan:0001": "/ports/san-juan",
  "dcc:venue:us-co-morrison-red-rocks:0001": "/red-rocks-transportation",
  "dcc:place:us-co-breckenridge-co:0001": "/transportation/colorado",
  "dcc:place:us-co-vail-co:0001": "/transportation/colorado",
  "dcc:place:us-co-denver-co:0001": "/transportation/colorado",
  "dcc:place:us-nv-las-vegas-nv:0001": "/vegas",
  "dcc:place:us-fl-miami-fl:0001": "/miami",
  "dcc:place:us-il-chicago:0001": "/chicago",
  "dcc:place:us-hi-honolulu-hi:0001": "/ports/honolulu",
  "dcc:place:us-ca-napa-ca:0001": "/ports/san-francisco",
  "dcc:place:us-tx-austin-tx:0001": "/austin",
  "dcc:place:us-ca-los-angeles:0001": "/los-angeles",
  "dcc:place:us-tn-nashville-tn:0001": "/nashville",
  "dcc:corridor:denver-airport-to-breckenridge": "/transportation/colorado",
  "dcc:corridor:denver-airport-to-vail": "/transportation/colorado",
  "dcc:corridor:denver-to-red-rocks": "/red-rocks-transportation",
  "dcc:corridor:whittier-to-anchorage": "/ports/whittier",
  "dcc:corridor:anchorage-to-whittier": "/ports/whittier",
  "dcc:corridor:seward-to-anchorage": "/ports/seward",
  "dcc:corridor:anchorage-to-seward": "/ports/seward",
  "dcc:corridor:miami-airport-to-portmiami": "/ports/portmiami",
  "dcc:corridor:portmiami-to-miami-airport": "/ports/portmiami",
  "dcc:corridor:fort-lauderdale-airport-to-portmiami": "/ports/portmiami",
  "dcc:corridor:portmiami-to-fort-lauderdale-airport": "/ports/portmiami",
  "dcc:corridor:fort-lauderdale-airport-to-port-everglades": "/ports/port-everglades",
  "dcc:corridor:seattle-airport-to-cruise-port": "/ports/seattle",
  "dcc:corridor:houston-hobby-to-galveston-port": "/ports/galveston",
  "dcc:corridor:houston-iah-to-galveston-port": "/ports/galveston",
  "dcc:corridor:las-airport-to-las-vegas-strip": "/airports/harry-reid-international-airport",

  // Short keys, IATA codes, ports, states & cities
  vegas: "/vegas",
  "las-vegas": "/vegas",
  nv: "/vegas",
  las: "/airports/harry-reid-international-airport",
  miami: "/miami",
  fl: "/miami",
  mia: "/airports/miami-international-airport",
  fll: "/airports/fort-lauderdale-hollywood-international-airport",
  "port-miami": "/ports/portmiami",
  portmiami: "/ports/portmiami",
  "port-everglades": "/ports/port-everglades",
  "port-canaveral": "/ports/port-canaveral",
  mco: "/airports/orlando-international-airport",
  chicago: "/chicago",
  il: "/chicago",
  honolulu: "/ports/honolulu",
  hi: "/ports/honolulu",
  napa: "/ports/san-francisco",
  "san-francisco": "/ports/san-francisco",
  ca: "/los-angeles",
  "los-angeles": "/los-angeles",
  austin: "/austin",
  tx: "/ports/galveston",
  galveston: "/ports/galveston",
  hou: "/airports/william-p-hobby-airport",
  iah: "/airports/george-bush-intercontinental-airport",
  nashville: "/nashville",
  tn: "/nashville",
  colorado: "/transportation/colorado",
  co: "/transportation/colorado",
  breckenridge: "/transportation/colorado",
  vail: "/transportation/colorado",
  den: "/airports/denver-international-airport",
  "red-rocks": "/red-rocks-transportation",
  "red-rocks-amphitheatre": "/red-rocks-transportation",
  seattle: "/ports/seattle",
  wa: "/ports/seattle",
  sea: "/airports/seattle-tacoma-international-airport",
  whittier: "/ports/whittier",
  seward: "/ports/seward",
  anc: "/airports/ted-stevens-anchorage-international-airport",
  anchorage: "/airports/ted-stevens-anchorage-international-airport",
  ak: "/ports/whittier",
  "new-orleans": "/new-orleans",
  la: "/new-orleans",
  msy: "/airports/louis-armstrong-new-orleans-international-airport",
  airports: "/airports",
  default: "/transportation",
};

function resolveStorefrontOrigin(storefront: YaStorefrontId): string {
  const envKey = `${storefront.toUpperCase()}_ORIGIN`;
  const custom = process.env[envKey]?.trim();
  if (custom && /^https?:\/\//i.test(custom)) {
    return custom.replace(/\/+$/, "");
  }
  return DEFAULT_STOREFRONT_ORIGINS[storefront];
}

function resolveInternalCollectorSecret(): string {
  return (
    process.env.INTERNAL_API_SECRET?.trim() ||
    process.env.DCC_ANALYTICS_COLLECTOR_SECRET?.trim() ||
    process.env.DCC_ANALYTICS_INTERNAL_SECRET?.trim() ||
    "dcc-nonprod-internal-collector-v2"
  );
}

let serverHandoffEventChain: Promise<void> = Promise.resolve();

function enqueueServerV2EventNonBlocking(eventPayload: Record<string, unknown>, request: NextRequest) {
  const ua = request.headers.get("user-agent");
  const xff = request.headers.get("x-forwarded-for");
  scheduleServerlessAfterTask(async () => {
    const run = async () => {
      try {
        const headers = new Headers();
        headers.set("content-type", "application/json");
        headers.set("x-dcc-internal-secret", resolveInternalCollectorSecret());
        if (ua) headers.set("user-agent", ua);
        if (xff) headers.set("x-forwarded-for", xff);
        await collectAnalyticsRawPayload({
          rawBodyText: JSON.stringify({ events: [eventPayload] }),
          headers,
        });
      } catch {
        // Never block or fail user redirects if analytics persistence is unavailable
      }
    };
    serverHandoffEventChain = serverHandoffEventChain.then(run, run);
    await serverHandoffEventChain;
  });
}

export function handleOutboundDccToYaHandoff(request: NextRequest, storefront: YaStorefrontId): NextResponse {
  const input = request.nextUrl.searchParams;
  const context: Record<string, string> = {};

  for (const key of ALLOWED_OUTBOUND_KEYS) {
    if (FORBIDDEN_SET.has(key)) continue;
    const value = input.get(key)?.trim();
    if (value) {
      context[key] = value.slice(0, 140);
    }
  }

  // Enrich canonical DCC corridor & place IDs when omitted by caller
  const corridorQuery = context.dcc_corridor_id || context.corridor || context.route || null;
  if (corridorQuery) {
    const matchedCorridor = getYaCorridorByIdOrSlug(corridorQuery);
    if (matchedCorridor) {
      if (!context.corridor) context.corridor = matchedCorridor.slug;
      if (matchedCorridor.dcc_id && !context.dcc_corridor_id) {
        context.dcc_corridor_id = matchedCorridor.dcc_id;
      }
    }
  }

  const placeQuery =
    context.dcc_place_id || context.airport || context.port || context.venue_slug || null;
  if (placeQuery) {
    const matchedPlace = getYaPlaceByIdOrCode(placeQuery);
    if (matchedPlace?.dcc_id && !context.dcc_place_id) {
      context.dcc_place_id = matchedPlace.dcc_id;
    }
  }

  const sourcePage = input.get("source_page")?.trim() || "/transportation";
  const registryHandoffId = `dcc:handoff:dcc-to-${storefront}`;

  const issued = buildSuiteHandoffToken({
    registryHandoffId,
    sourceSiteId: "dcc:site:destination-command-center",
    destinationSiteId: `dcc:site:${storefront}`,
    intentId: INTENT_IDS[storefront],
    sourcePage,
    context,
  });

  console.info(
    JSON.stringify({
      event: `dcc_outbound_${storefront}_handoff_issued`,
      handoff_id: issued.token.handoffId,
      registry_handoff_id: issued.token.registryHandoffId,
      source_page: sourcePage,
      context: issued.token.context,
      created_at: issued.token.createdAt,
    }),
  );

  enqueueServerV2EventNonBlocking(
    {
      schemaVersion: "dcc.analytics.event.v2",
      logicalEventId: `srv_ho_out_${issued.token.handoffId}`,
      eventType: "cross_site_handoff_clicked",
      site: "destinationcommandcenter",
      path: sourcePage,
      navigationType: "server_action",
      handoffId: issued.token.handoffId,
      targetSite: storefront,
      utmSource: "dcc",
      utmMedium: "suite_handoff",
      utmCampaign: `dcc_to_${storefront}`,
      props: {
        pageType: "dcc_handoff_redirect",
        ...(context.dcc_corridor_id ? { dccCorridorId: context.dcc_corridor_id } : {}),
        ...(context.corridor ? { corridorId: context.corridor } : {}),
        ...(context.dcc_place_id ? { dccPlaceId: context.dcc_place_id } : {}),
        ...(context.party_size ? { partySize: Number(context.party_size) || context.party_size } : {}),
      },
    },
    request,
  );

  const origin = resolveStorefrontOrigin(storefront);
  const destination = new URL("/handoff/dcc", origin);
  destination.searchParams.set("src", "dcc");
  destination.searchParams.set("utm_source", "dcc");
  destination.searchParams.set("utm_medium", "suite_handoff");
  destination.searchParams.set("utm_campaign", `dcc_to_${storefront}`);
  destination.searchParams.set("dcc_handoff", issued.payload);
  if (issued.signature) {
    destination.searchParams.set("dcc_sig", issued.signature);
  }

  const response = NextResponse.redirect(destination, 307);
  response.headers.set("X-Robots-Tag", "noindex, nofollow");
  response.headers.set("Cache-Control", "private, no-store");
  return response;
}

export function handleInboundYaToDccHandoff(request: NextRequest, storefront: YaStorefrontId): NextResponse {
  const params = request.nextUrl.searchParams;
  const payload = params.get("dcc_handoff");
  const sig = params.get("dcc_sig");
  const signingConfigured = Boolean(process.env.DCC_NETWORK_HANDOFF_SIG_SECRET?.trim());

  let decoded = null;
  let sigVerified = false;
  if (payload) {
    try {
      const candidate = decodeSuiteHandoffToken(payload);
      sigVerified = verifySuiteHandoffToken(payload, sig);
      if (!signingConfigured || sigVerified) {
        decoded = candidate;
      }
    } catch {
      decoded = null;
    }
  }

  const candidates = [
    decoded?.context?.dcc_place_id,
    params.get("dcc_place_id"),
    decoded?.context?.dcc_corridor_id,
    params.get("dcc_corridor_id"),
    decoded?.context?.corridor,
    params.get("corridor"),
    decoded?.context?.target,
    params.get("target"),
    decoded?.context?.venue,
    params.get("venue"),
    decoded?.context?.port,
    params.get("port"),
    decoded?.context?.airport,
    params.get("airport"),
    decoded?.context?.market,
    params.get("market"),
    decoded?.context?.state,
    params.get("state"),
  ]
    .filter((v): v is string => typeof v === "string" && v.trim().length > 0)
    .map((v) => v.trim().toLowerCase());

  let targetPath = CANONICAL_DCC_RETURN_PATHS.default;
  for (const cand of candidates) {
    if (CANONICAL_DCC_RETURN_PATHS[cand]) {
      targetPath = CANONICAL_DCC_RETURN_PATHS[cand];
      break;
    }
    const cor = getYaCorridorByIdOrSlug(cand);
    if (cor?.dcc_id && CANONICAL_DCC_RETURN_PATHS[cor.dcc_id]) {
      targetPath = CANONICAL_DCC_RETURN_PATHS[cor.dcc_id];
      break;
    }
  }

  if (targetPath === "/network/limousineya" || candidates.includes("network")) {
    targetPath = storefront === "limousineya" ? "/network/limousineya" : "/transportation";
  }

  const handoffId = decoded?.handoffId ?? params.get("handoff_id") ?? null;

  console.info(
    JSON.stringify({
      event: `dcc_inbound_${storefront}_handoff_received`,
      handoff_id: handoffId,
      registry_handoff_id: decoded?.registryHandoffId ?? `dcc:handoff:${storefront}-to-dcc`,
      source_site_id: decoded?.sourceSiteId ?? `dcc:site:${storefront}`,
      source_page: decoded?.sourcePage ?? params.get("source_page") ?? null,
      signature_verified: sigVerified,
      target_path: targetPath,
      context: decoded?.context ?? {},
      received_at: new Date().toISOString(),
    }),
  );

  enqueueServerV2EventNonBlocking(
    {
      schemaVersion: "dcc.analytics.event.v2",
      logicalEventId: `srv_ho_in_${handoffId || crypto.randomUUID()}`,
      eventType: "cross_site_handoff_arrived",
      site: "destinationcommandcenter",
      path: targetPath,
      navigationType: "server_action",
      handoffId: handoffId || undefined,
      utmSource: storefront,
      utmMedium: "suite_handoff",
      utmCampaign: `${storefront}_to_dcc`,
      props: {
        sourceSite: storefront,
        pageType: "dcc_handoff_receiver",
      },
    },
    request,
  );

  const dest = new URL(targetPath, request.url);
  dest.searchParams.set("handoff_from", storefront);
  if (handoffId) {
    dest.searchParams.set("handoff_id", handoffId);
  }

  const response = NextResponse.redirect(dest, 307);
  response.headers.set("X-Robots-Tag", "noindex, nofollow");
  response.headers.set("Cache-Control", "private, no-store");
  return response;
}
