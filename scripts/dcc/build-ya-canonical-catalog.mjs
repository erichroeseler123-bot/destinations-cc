#!/usr/bin/env node
/**
 * Builds DCC's single canonical Ground Transportation Catalog (`transport-catalog.v1`)
 * and 60-second revocation overlay (`transport-catalog-revocations.v1`) consumed by
 * ShuttleYa, LimousineYa, and PartyBusYa.
 *
 * Product-model invariants enforced:
 * - DCC is the canonical system of record for operators, offerings, routes, corridors,
 *   places, source evidence, verification status, check dates, and seasonal validity.
 * - Deterministic source-neutral `plc:*`, `cor:*`, `op:*`, `off:*:*`, `rte:*` IDs paired
 *   with canonical `dcc:*` IDs (`dcc:airport:*`, `dcc:port:*`, `dcc:venue:*`, `dcc:place:*`,
 *   `dcc:corridor:*`, `dcc:operator:*`, `dcc:offering:*:*`, `dcc:route:*`).
 * - Unmatched places keep `dcc_id: null` and `dcc_match_status: "pending"`.
 * - Inferred airport/regional routes keep `verification_status: "pending"`.
 * - Includes relevant non-commission operators (e.g. Epic Mountain Express on DEN <-> Breckenridge/Vail,
 *   ACT Big Bus, Seattle Express, direct-quote operators) alongside partner checkouts.
 * - Never invents reviews, prices, capacities, schedules, or affiliations.
 */

import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DCC_ROOT = path.resolve(__dirname, "../..");
const SCRATCH_ROOT = path.resolve(DCC_ROOT, "..");

const SHUTTLEYA_SNAP_PATH =
  process.env.SHUTTLEYA_SNAPSHOT_SOURCE ||
  path.join(SCRATCH_ROOT, "shuttleya/snapshots/catalog-snapshot-2026-11-28.v1.json");
const LIMOUSINEYA_SNAP_PATH =
  process.env.LIMOUSINEYA_SNAPSHOT_SOURCE ||
  path.join(SCRATCH_ROOT, "limousineya/snapshots/catalog-snapshot-2026-11-28.v1.json");
const PARTYBUSYA_SNAP_PATH =
  process.env.PARTYBUSYA_SNAPSHOT_SOURCE ||
  path.join(SCRATCH_ROOT, "partybusya/snapshots/catalog-snapshot-2026-11-28.v1.json");

const OUTPUT_CATALOG_PATH = path.join(DCC_ROOT, "data/transport/ya-canonical-catalog.v1.json");
const OUTPUT_REVOCATIONS_PATH = path.join(DCC_ROOT, "data/transport/ya-revocations.v1.json");

export function computePayloadSha256(snapshot) {
  const canonicalPayload = Array.isArray(snapshot.corridors)
    ? JSON.stringify({
        places: snapshot.places,
        corridors: snapshot.corridors,
        operators: snapshot.operators,
        offerings: snapshot.offerings,
      })
    : JSON.stringify({
        places: snapshot.places,
        operators: snapshot.operators,
        offerings: snapshot.offerings,
      });
  return crypto.createHash("sha256").update(canonicalPayload, "utf8").digest("hex");
}

/**
 * Verified 1:1 mappings from YA `plc:*` place IDs to real DCC registry / authority pages.
 * Any place without a real DCC authority record remains `dcc_id: null, dcc_match_status: "pending"`.
 * Note: TRU Limousine's 4 NY/NJ places (`plc:us-nj-linden`, `plc:us-nj-ewr`, `plc:us-ny-jfk`,
 * `plc:us-ny-tri-state`) remain `null` / `"pending"` because DCC has no EWR/JFK/Linden authority pages yet.
 */
const VERIFIED_DCC_PLACE_MATCHES = new Map([
  // Cruise ports
  ["plc:us-ak-whittier-port", "dcc:port:us-whittier:0001"],
  ["plc:us-ak-seward-port", "dcc:port:us-seward:0001"],
  ["plc:us-wa-seattle-port", "dcc:port:us-seattle:0001"],
  ["plc:us-tx-galveston-port", "dcc:port:us-galveston:0001"],
  ["plc:us-fl-port-canaveral", "dcc:port:us-port-canaveral:0001"],
  ["plc:us-fl-port-everglades", "dcc:port:us-port-everglades:0001"],
  ["plc:us-fl-portmiami", "dcc:port:us-portmiami:0001"],
  ["plc:pr-san-juan-piers", "dcc:port:pr-san-juan:0001"],

  // US Airports backed by DCC `src/data/us-airports.ts` (`/airports/[slug]`)
  ["plc:us-co-den", "dcc:airport:den"],
  ["plc:us-nv-las", "dcc:airport:las"],
  ["plc:us-fl-mia", "dcc:airport:mia"],
  ["plc:us-fl-fll", "dcc:airport:fll"],
  ["plc:us-wa-sea", "dcc:airport:sea"],
  ["plc:us-fl-mco", "dcc:airport:mco"],
  ["plc:us-tx-iah", "dcc:airport:iah"],
  ["plc:us-tx-hou", "dcc:airport:hou"],
  ["plc:us-ak-anc", "dcc:airport:anc"],

  // Venues
  ["plc:us-co-red-rocks", "dcc:venue:us-co-morrison-red-rocks:0001"],

  // Cities & ski resorts backed by DCC `data/index/by-id.json`
  ["plc:us-co-breckenridge", "dcc:place:us-co-breckenridge-co:0001"],
  ["plc:us-co-vail", "dcc:place:us-co-vail-co:0001"],
  ["plc:us-co-denver-metro", "dcc:place:us-co-denver-co:0001"],
  ["plc:us-co-denver-red-rocks", "dcc:place:us-co-denver-co:0001"],
  ["plc:us-hi-honolulu", "dcc:place:us-hi-honolulu-hi:0001"],
  ["plc:us-ca-napa", "dcc:place:us-ca-napa-ca:0001"],
  ["plc:us-il-chicago", "dcc:place:us-il-chicago:0001"],
  ["plc:us-nv-las-vegas", "dcc:place:us-nv-las-vegas-nv:0001"],
  ["plc:us-fl-miami", "dcc:place:us-fl-miami-fl:0001"],
  ["plc:us-tx-austin", "dcc:place:us-tx-austin-tx:0001"],
  ["plc:us-ca-los-angeles", "dcc:place:us-ca-los-angeles:0001"],
  ["plc:us-tn-nashville", "dcc:place:us-tn-nashville-tn:0001"],
  ["plc:us-fl-destin", "dcc:place:us-fl-destin-fl:0001"],
  ["plc:us-ca-temecula", "dcc:place:us-ca-temecula-ca:0001"],
]);

const ADDITIONAL_CHAUFFEURED_CORRIDORS = [
  {
    corridor_id: "cor:las-to-strip",
    dcc_id: "dcc:corridor:las-airport-to-las-vegas-strip",
    slug: "las-airport-to-las-vegas-strip",
    origin_place_id: "plc:us-nv-las",
    destination_place_id: "plc:us-nv-las-vegas",
    bidirectional: true,
    category_href: "/airports",
    headline: "Harry Reid Airport (LAS) ↔ Las Vegas Strip Chauffeured Transfers",
    summary:
      "Compare verified chauffeured stretch sedans, stretch SUVs, executive SUVs, and Mercedes-Benz Sprinter Limousines serving Harry Reid International Airport (LAS) Terminal 1 & Terminal 3 arrivals.",
    claims: [
      {
        claim_id: "clm:cor:las-strip:context",
        predicate: "corridor_guidance",
        value:
          "LAS Terminal 1 and Terminal 3 zero-level limousine staging and flight-tracked chauffeur meet-and-greet rules vary by operator; check domestic vs. international waiting grace windows before booking.",
        display_text:
          "Compare flat-rate and checkout-priced LAS ↔ Strip chauffeured vehicles side by side by vehicle mode.",
        status: "cleared",
        as_of: "2026-11-29T00:00:00Z",
        expires_at: "2027-06-01T00:00:00Z",
        reviewer: "dcc_transport_registry",
        evidence: [
          {
            source_type: "operator_dcc_manifest",
            label: "DCC LAS Airport Authority Config (harry-reid-international-airport)",
            url: "https://www.destinationcommandcenter.com/airports/harry-reid-international-airport",
            checked_at: "2026-11-29T00:00:00Z",
          },
        ],
      },
    ],
  },
  {
    corridor_id: "cor:hnl-to-waikiki",
    dcc_id: "dcc:corridor:hnl-airport-to-waikiki",
    slug: "hnl-airport-to-waikiki",
    origin_place_id: "plc:us-hi-hnl",
    destination_place_id: "plc:us-hi-honolulu",
    bidirectional: true,
    category_href: "/sprinters",
    headline: "Honolulu Airport (HNL) ↔ Waikiki & Ko Olina Chauffeured Sprinter Transfers",
    summary:
      "Verified private Mercedes-Benz Executive Sprinter airport transfers between Daniel K. Inouye International Airport (HNL) and Waikiki / Honolulu hotels with dedicated luggage bay capacity.",
    claims: [],
  },
  {
    corridor_id: "cor:sfo-to-napa",
    dcc_id: "dcc:corridor:sfo-to-napa-valley",
    slug: "sfo-to-napa-valley",
    origin_place_id: "plc:us-ca-sfo",
    destination_place_id: "plc:us-ca-napa",
    bidirectional: true,
    category_href: "/sprinters",
    headline: "San Francisco Airport (SFO) ↔ Napa Valley Chauffeured Sprinter Transfers",
    summary:
      "Source-checked private Mercedes-Benz Sprinter Limousine transfers between SFO / Bay Area airports and Napa Valley wine-country resorts.",
    claims: [],
  },
  {
    corridor_id: "cor:chicago-loop-to-ord",
    dcc_id: "dcc:corridor:chicago-loop-to-ohare-ord",
    slug: "chicago-loop-to-ohare-ord",
    origin_place_id: "plc:us-il-chicago",
    destination_place_id: "plc:us-il-ord",
    bidirectional: true,
    category_href: "/sprinters",
    headline: "Chicago Loop ↔ O'Hare International Airport (ORD) Executive Sprinter Transfers",
    summary:
      "Published flat-rate 14-passenger Executive Mercedes-Benz Sprinter transfers between Downtown Chicago / Loop hotels and O'Hare (ORD).",
    claims: [],
  },
  {
    corridor_id: "cor:chicago-loop-to-mdw",
    dcc_id: "dcc:corridor:chicago-loop-to-midway-mdw",
    slug: "chicago-loop-to-midway-mdw",
    origin_place_id: "plc:us-il-chicago",
    destination_place_id: "plc:us-il-mdw",
    bidirectional: true,
    category_href: "/sprinters",
    headline: "Chicago Loop ↔ Midway International Airport (MDW) Executive Sprinter Transfers",
    summary:
      "Published flat-rate 14-passenger Executive Mercedes-Benz Sprinter transfers between Downtown Chicago / Loop hotels and Midway (MDW).",
    claims: [],
  },
  {
    corridor_id: "cor:ord-to-chicago",
    dcc_id: "dcc:corridor:ord-airport-to-chicago-suv",
    slug: "ord-airport-to-chicago-suv",
    origin_place_id: "plc:us-il-ord",
    destination_place_id: "plc:us-il-chicago",
    bidirectional: true,
    category_href: "/airports",
    headline: "O'Hare International Airport (ORD) ↔ Downtown Chicago Executive SUV Transfers",
    summary:
      "Published flat-rate Cadillac Escalade ESV executive SUV transfers between O'Hare (ORD) and Downtown Chicago.",
    claims: [],
  },
];

const ROUTE_TO_CORRIDOR_MAP = new Map([
  ["mia-airport-to-portmiami", "cor:mia-to-portmiami"],
  ["miami-airport-to-portmiami", "cor:mia-to-portmiami"],
  ["las-airport-to-las-vegas-strip", "cor:las-to-strip"],
  ["hnl-airport-to-waikiki", "cor:hnl-to-waikiki"],
  ["sfo-to-napa-valley", "cor:sfo-to-napa"],
  ["chicago-loop-to-ohare-ord", "cor:chicago-loop-to-ord"],
  ["chicago-loop-to-midway-mdw", "cor:chicago-loop-to-mdw"],
  ["ord-airport-to-chicago-suv", "cor:ord-to-chicago"],
]);

function buildEpicMountainExpressRecords() {
  const checkedAt = "2026-11-29T05:00:00Z";
  const expiresAt = "2027-02-15T00:00:00Z";
  const staticExpiresAt = "2027-04-30T23:59:59Z";
  const ratesEvidence = {
    source_type: "operator_website",
    label: "Epic Mountain Express — Shuttle Service Rates (through April 30, 2027)",
    url: "https://www.epicmountainexpress.com/shuttle-rates",
    checked_at: checkedAt,
  };
  const faqEvidence = {
    source_type: "operator_website",
    label: "Epic Mountain Express — Official FAQs (DEN Door 502, Baggage, 24h Cancellation)",
    url: "https://www.epicmountainexpress.com/faqs",
    checked_at: checkedAt,
  };

  const operator = {
    operator_id: "op:epic-mountain-express",
    dcc_id: "dcc:operator:epic-mountain-express",
    existing_site_dcc_id: null,
    slug: "epic-mountain-express",
    name: "Epic Mountain Express",
    legal_name: "Epic Mountain Express (Vail Resorts)",
    tagline:
      "Scheduled per-seat shared airport shuttles between Denver International Airport (DEN) and Summit County / Vail Valley resorts.",
    summary:
      "Scheduled I-70 shared mountain shuttle carrier operating out of Denver International Airport Level 5 (West Side near Carousel #18 / Door 502) to Breckenridge, Keystone, Frisco, Silverthorne, Copper Mountain, Vail, Avon, and Beaver Creek. Listed on ShuttleYa and DCC as a verified non-commission comparison option.",
    hq_place_id: "plc:us-co-den",
    contact: {
      website_url: "https://www.epicmountainexpress.com",
      quote_url: "https://www.epicmountainexpress.com/shuttle-rates",
      phone: "+1-970-754-7433",
    },
    source_refs: [
      {
        system: "direct",
        external_id: "epicmountainexpress-i70-shared",
      },
    ],
    claims: [
      {
        claim_id: "clm:eme:identity",
        predicate: "operator_identity",
        value: "Epic Mountain Express scheduled I-70 shared shuttle operator (non-commission direct listing)",
        display_text:
          "Verified scheduled shared-shuttle operator serving DEN ↔ Summit County and Vail Valley (no referral commission paid).",
        status: "cleared",
        as_of: checkedAt,
        expires_at: staticExpiresAt,
        reviewer: "dcc_transport_registry",
        evidence: [ratesEvidence, faqEvidence],
      },
    ],
  };

  function makeEpicSharedOffering({
    itemSlug,
    offeringSlug,
    title,
    corridorId,
    routeSlug,
    destPlaceId,
    destLabel,
    priceSummary,
    rateDetail,
  }) {
    const offeringId = `off:epic-mountain-express:${itemSlug}`;
    return {
      offering_id: offeringId,
      dcc_id: `dcc:offering:epic-mountain-express:${itemSlug}`,
      operator_id: "op:epic-mountain-express",
      slug: offeringSlug,
      title,
      subtitle: `Scheduled per-seat shared van shuttle between DEN Level 5 Door 502 and ${destLabel} (transfer center or door-to-door)`,
      supported_paths: ["scheduled_corridor", "airport_p2p"],
      vehicle_meta: {
        make_model: "10–12 Passenger Shared Mountain Shuttle Van",
        cabin_type: "enclosed",
        seating_layout: "forward_executive",
        has_dedicated_luggage_bay: true,
      },
      source_refs: [
        {
          system: "direct",
          external_id: `epic-${itemSlug}`,
        },
      ],
      service_coverage: {
        pattern: "fixed_stops",
        primary_region_label: `DEN Airport ↔ ${destLabel} (I-70 Mountain Corridor)`,
        place_ids: ["plc:us-co-den", destPlaceId],
        states: ["CO"],
        boundary_note:
          "Serves Summit County (Breckenridge, Keystone, Frisco, Silverthorne, Copper) and Vail Valley (Vail, Beaver Creek, Avon); does not serve Winter Park, Steamboat, or Aspen.",
      },
      routes: [
        {
          route_id: `rte:eme:${itemSlug}`,
          corridor_id: corridorId,
          dcc_id: `dcc:route:${routeSlug}`,
          slug: routeSlug,
          headline: `Denver International Airport (DEN) ↔ ${destLabel} Shared Per-Seat Shuttle`,
          summary: rateDetail,
          category_href: "/ski-shuttles",
          origin_place_id: "plc:us-co-den",
          destination_place_id: destPlaceId,
          bidirectional: true,
          service_pattern: "fixed_stops",
          origin_basis: "published_pair",
          verification_status: "cleared",
        },
      ],
      booking_options: [
        {
          option_id: `bopt:eme:${itemSlug}:direct`,
          method: "operator_direct_book",
          merchant_authority: "operator",
          provider_name: "Epic Mountain Express",
          status: "active",
          priority: 1,
          url: "https://www.epicmountainexpress.com/shuttle-rates",
          handoff_tested: true,
          attribution_verified: false,
          preservation_mode: "standard",
          phone_fallback: "+1-970-754-7433",
          label: "View Rates & Book Direct at EpicMountainExpress.com",
          disclosure:
            "Non-commission direct link: ShuttleYa and DCC receive $0 commission on Epic Mountain Express bookings. Rates, schedules, and reservations are controlled directly by Epic Mountain Express.",
          verified_at: checkedAt,
          expires_at: expiresAt,
        },
      ],
      claims: [
        {
          claim_id: `clm:eme:${itemSlug}:vertical`,
          predicate: "service_vertical",
          value: "shuttle",
          status: "cleared",
          as_of: checkedAt,
          expires_at: staticExpiresAt,
          reviewer: "dcc_transport_registry",
          evidence: [ratesEvidence],
        },
        {
          claim_id: `clm:eme:${itemSlug}:format`,
          predicate: "service_format",
          value: {
            mode: "per_seat_shared",
            label: "Shared per-seat scheduled shuttle (transfer center or door-to-door)",
          },
          display_text: "Per-seat shared 10–12 passenger mountain shuttle",
          status: "cleared",
          as_of: checkedAt,
          expires_at: staticExpiresAt,
          reviewer: "dcc_transport_registry",
          evidence: [ratesEvidence, faqEvidence],
        },
        {
          claim_id: `clm:eme:${itemSlug}:pricing-unit`,
          predicate: "pricing_unit",
          value: {
            unit: "per_seat",
            label: priceSummary,
          },
          display_text: priceSummary,
          scope_note:
            "Dated tariff snapshot published through April 30, 2027; exact fare depends on travel date, transfer-center vs. door-to-door stop, $5/seat same-day booking fee, and 20% Epic Mountain Rewards eligibility.",
          status: "cleared",
          as_of: checkedAt,
          expires_at: expiresAt,
          reviewer: "dcc_transport_registry",
          evidence: [ratesEvidence],
        },
        {
          claim_id: `clm:eme:${itemSlug}:stops`,
          predicate: "stops_policy",
          value: {
            mode: "scheduled_stops",
            label:
              "30–60 min scheduled terminal staging at DEN Level 5 (West Side near Carousel #18 / Door 502) plus shared resort drop-offs",
          },
          display_text: "DEN Level 5 Door 502 check-in + shared resort stops",
          status: "cleared",
          as_of: checkedAt,
          expires_at: staticExpiresAt,
          reviewer: "dcc_transport_registry",
          evidence: [faqEvidence],
        },
        {
          claim_id: `clm:eme:${itemSlug}:route-pair`,
          predicate: "route_pair",
          value: `Denver International Airport (DEN) ↔ ${destLabel}`,
          display_text: `Published bidirectional I-70 corridor: DEN Airport ↔ ${destLabel}`,
          status: "cleared",
          as_of: checkedAt,
          expires_at: staticExpiresAt,
          reviewer: "dcc_transport_registry",
          evidence: [ratesEvidence],
        },
        {
          claim_id: `clm:eme:${itemSlug}:pickup`,
          predicate: "pickup_method",
          value:
            "Check in at the Epic Mountain Express counter on DEN Jeppesen Terminal Level 5 (Baggage Claim), West Side near Carousel #18, and exit through Door 502 to commercial shuttle staging.",
          display_text:
            "DEN Level 5 West Side counter near Carousel #18 → exit Door 502 commercial staging.",
          status: "cleared",
          as_of: checkedAt,
          expires_at: staticExpiresAt,
          reviewer: "dcc_transport_registry",
          evidence: [faqEvidence],
        },
        {
          claim_id: `clm:eme:${itemSlug}:dropoff`,
          predicate: "dropoff_scope",
          value: `${destLabel} Transfer Center or door-to-door lodging address in ${destLabel}`,
          display_text: `${destLabel} Transfer Center ($10/seat lower rate) or door-to-door hotel/condo drop-off`,
          status: "cleared",
          as_of: checkedAt,
          expires_at: staticExpiresAt,
          reviewer: "dcc_transport_registry",
          evidence: [ratesEvidence, faqEvidence],
        },
        {
          claim_id: `clm:eme:${itemSlug}:schedule`,
          predicate: "departure_schedule",
          value: "Scheduled daily departures timed to DEN flight banks (tariff published through April 30, 2027)",
          display_text: "Scheduled daily departures through April 30, 2027 (30–60 min terminal staging window)",
          status: "cleared",
          as_of: checkedAt,
          expires_at: expiresAt,
          reviewer: "dcc_transport_registry",
          evidence: [ratesEvidence, faqEvidence],
        },
        {
          claim_id: `clm:eme:${itemSlug}:luggage`,
          predicate: "luggage_capacity",
          value:
            "2 standard bags (ski/snowboard bags count toward the 2-bag allowance) plus 1 small personal item per ticketed guest; extra or oversized bags $10/item with advance notice.",
          display_text: "2 bags (skis/snowboards included) + 1 small personal item per guest ($10 extra bag).",
          status: "cleared",
          as_of: checkedAt,
          expires_at: staticExpiresAt,
          reviewer: "dcc_transport_registry",
          evidence: [faqEvidence],
        },
        {
          claim_id: `clm:eme:${itemSlug}:capacity`,
          predicate: "passenger_capacity",
          value: 12,
          display_text: "Shared 10–12 passenger mountain shuttle van (booked per seat)",
          status: "cleared",
          as_of: checkedAt,
          expires_at: staticExpiresAt,
          reviewer: "dcc_transport_registry",
          evidence: [faqEvidence],
        },
        {
          claim_id: `clm:eme:${itemSlug}:cancellation`,
          predicate: "cancellation_policy",
          value:
            "Cancellations made more than 24 hours prior to scheduled travel are refundable minus a $10 per-seat cancellation fee; non-refundable within 24 hours of scheduled pickup.",
          display_text:
            "Refundable >24 hours before pickup minus $10/seat fee; non-refundable within 24 hours.",
          status: "cleared",
          as_of: checkedAt,
          expires_at: expiresAt,
          reviewer: "dcc_transport_registry",
          evidence: [faqEvidence],
        },
        {
          claim_id: `clm:eme:${itemSlug}:season`,
          predicate: "operating_season",
          value: "Published tariff window through April 30, 2027 (winter peak + shoulder schedules vary by date)",
          display_text: "Published tariff window active through April 30, 2027",
          status: "cleared",
          as_of: checkedAt,
          expires_at: staticExpiresAt,
          reviewer: "dcc_transport_registry",
          evidence: [ratesEvidence],
        },
      ],
    };
  }

  const breckOffering = makeEpicSharedOffering({
    itemSlug: "den-breckenridge-shared-shuttle",
    offeringSlug: "epic-mountain-express-den-to-breckenridge-shared-shuttle",
    title: "Epic Mountain Express — DEN ↔ Breckenridge Shared Per-Seat Shuttle",
    corridorId: "cor:den-to-breckenridge",
    routeSlug: "denver-airport-to-breckenridge",
    destPlaceId: "plc:us-co-breckenridge",
    destLabel: "Breckenridge",
    priceSummary: "$49–$119/seat (Transfer Center) · $59–$129/seat (Door-to-Door) one-way",
    rateDetail:
      "Published per-seat shared shuttle tariff through April 30, 2027: $49–$119/guest to Breckenridge Station Transfer Center or $59–$129/guest door-to-door (+$5/seat same-day booking fee).",
  });

  const vailOffering = makeEpicSharedOffering({
    itemSlug: "den-vail-shared-shuttle",
    offeringSlug: "epic-mountain-express-den-to-vail-shared-shuttle",
    title: "Epic Mountain Express — DEN ↔ Vail Shared Per-Seat Shuttle",
    corridorId: "cor:den-to-vail",
    routeSlug: "denver-airport-to-vail",
    destPlaceId: "plc:us-co-vail",
    destLabel: "Vail",
    priceSummary: "$59–$129/seat (Vail Transportation Center) · $69–$139/seat (Door-to-Door) one-way",
    rateDetail:
      "Published per-seat shared shuttle tariff through April 30, 2027: $59–$129/guest to Vail Transportation Center or $69–$139/guest door-to-door (+$5/seat same-day booking fee).",
  });

  return { operator, offerings: [breckOffering, vailOffering] };
}

function enrichOfferingSeasonalAndComfortClaims(offering) {
  const existingPredicates = new Set((offering.claims || []).map((c) => c.predicate));

  // Extract documented comfortable capacity when explicitly stated in passenger_capacity display_text
  if (!existingPredicates.has("comfortable_capacity")) {
    const capClaim = (offering.claims || []).find(
      (c) => c.predicate === "passenger_capacity" && c.status === "cleared"
    );
    const text = `${capClaim?.display_text || ""} ${capClaim?.scope_note || ""} ${offering.subtitle || ""}`;
    const rangeMatch =
      /(\d+\s*[–-]\s*\d+)\s*(?:guests?\s*)?comfortable/i.exec(text) ||
      /comfortable\s*(?:for|fit|:)?\s*(\d+(?:\s*[–-]\s*\d+)?)/i.exec(text) ||
      /recommended\s*(\d+(?:\s*[–-]\s*\d+)?)\s*comfortable/i.exec(text) ||
      /\((\d+)\s*comfortable\)/i.exec(text);
    if (rangeMatch && capClaim) {
      offering.claims.push({
        claim_id: `${capClaim.claim_id}:comfort`,
        predicate: "comfortable_capacity",
        value: rangeMatch[1].replace(/\s+/g, ""),
        display_text: `${rangeMatch[1]} comfortable (${capClaim.value} max legal/rated)`,
        status: "cleared",
        as_of: capClaim.as_of,
        expires_at: capClaim.expires_at,
        reviewer: capClaim.reviewer || "dcc_transport_registry",
        evidence: capClaim.evidence,
      });
    }
  }

  // Extract explicit operating_season claim when seasonal window is documented on departure_schedule
  if (!existingPredicates.has("operating_season")) {
    const schedClaim = (offering.claims || []).find((c) => c.predicate === "departure_schedule");
    const text = `${schedClaim?.display_text || ""} ${schedClaim?.scope_note || ""}`;
    if (/cruise season|may|september|october|seasonal|2026|2027/i.test(text) && schedClaim) {
      offering.claims.push({
        claim_id: `${schedClaim.claim_id}:season`,
        predicate: "operating_season",
        value: schedClaim.display_text || String(schedClaim.value),
        display_text: schedClaim.display_text || String(schedClaim.value),
        status: schedClaim.status,
        as_of: schedClaim.as_of,
        expires_at: schedClaim.expires_at,
        reviewer: schedClaim.reviewer || "dcc_transport_registry",
        evidence: schedClaim.evidence,
      });
    }
  }
}

export function buildCanonicalYaCatalog() {
  const sy = JSON.parse(fs.readFileSync(SHUTTLEYA_SNAP_PATH, "utf8"));
  const ly = JSON.parse(fs.readFileSync(LIMOUSINEYA_SNAP_PATH, "utf8"));
  const pby = JSON.parse(fs.readFileSync(PARTYBUSYA_SNAP_PATH, "utf8"));

  // 1. Merge places deterministically and attach verified DCC place/airport/port/venue IDs
  const placeMap = new Map();
  for (const snap of [sy, ly, pby]) {
    for (const rawPlace of snap.places) {
      if (!placeMap.has(rawPlace.place_id)) {
        const p = structuredClone(rawPlace);
        const matchedDccId = VERIFIED_DCC_PLACE_MATCHES.get(p.place_id) ?? p.dcc_id ?? null;
        p.dcc_id = matchedDccId;
        p.dcc_match_status = matchedDccId ? "matched" : "pending";
        placeMap.set(p.place_id, p);
      }
    }
  }

  // 2. Merge corridors deterministically and assign canonical `dcc:corridor:<slug>` IDs
  const corridorMap = new Map();
  for (const rawCor of [...(sy.corridors || []), ...ADDITIONAL_CHAUFFEURED_CORRIDORS]) {
    const cor = structuredClone(rawCor);
    cor.dcc_id = cor.dcc_id || `dcc:corridor:${cor.slug}`;
    corridorMap.set(cor.corridor_id, cor);
  }

  // 3. Merge operators deterministically and assign canonical `dcc:operator:<slug>` IDs
  const operatorMap = new Map();
  for (const snap of [sy, ly, pby]) {
    for (const rawOp of snap.operators) {
      if (!operatorMap.has(rawOp.operator_id)) {
        const op = structuredClone(rawOp);
        op.dcc_id = op.dcc_id || `dcc:operator:${op.slug}`;
        operatorMap.set(op.operator_id, op);
      }
    }
  }

  // Add verified non-commission Epic Mountain Express operator + DEN <-> Breckenridge / Vail shared shuttles
  const epic = buildEpicMountainExpressRecords();
  operatorMap.set(epic.operator.operator_id, epic.operator);

  // 4. Merge offerings deterministically from each vertical's authoritative storefront snapshot
  // (`ly` owns limousine/Sprinter enrichments, `pby` owns party_bus enrichments, `sy` owns shuttle enrichments),
  // assign `dcc:offering:<op>:<item>` & `dcc:route:<slug>`, and link shared corridors.
  const offeringMap = new Map();
  const authoritativeOrder = [
    ["limousine", ly],
    ["party_bus", pby],
    ["shuttle", sy],
  ];
  for (const [vertical, snap] of authoritativeOrder) {
    for (const rawOff of snap.offerings) {
      const offVert = (rawOff.claims || []).find((c) => c.predicate === "service_vertical")?.value;
      if (offVert !== vertical) continue;
      if (!offeringMap.has(rawOff.offering_id)) {
        const off = structuredClone(rawOff);
        const suffix = off.offering_id.replace(/^off:/, "");
        off.dcc_id = off.dcc_id || `dcc:offering:${suffix}`;
        off.routes = (off.routes || []).map((rawRoute) => {
          const r = structuredClone(rawRoute);
          const mappedCor = r.corridor_id || ROUTE_TO_CORRIDOR_MAP.get(r.slug);
          if (mappedCor && corridorMap.has(mappedCor)) {
            r.corridor_id = mappedCor;
          }
          r.dcc_id = r.dcc_id || `dcc:route:${r.slug}`;
          return r;
        });
        enrichOfferingSeasonalAndComfortClaims(off);
        offeringMap.set(off.offering_id, off);
      }
    }
  }
  // Catch any remaining held/cross-vertical candidate offerings not yet added
  for (const snap of [ly, pby, sy]) {
    for (const rawOff of snap.offerings) {
      if (!offeringMap.has(rawOff.offering_id)) {
        const off = structuredClone(rawOff);
        const suffix = off.offering_id.replace(/^off:/, "");
        off.dcc_id = off.dcc_id || `dcc:offering:${suffix}`;
        off.routes = (off.routes || []).map((rawRoute) => {
          const r = structuredClone(rawRoute);
          const mappedCor = r.corridor_id || ROUTE_TO_CORRIDOR_MAP.get(r.slug);
          if (mappedCor && corridorMap.has(mappedCor)) {
            r.corridor_id = mappedCor;
          }
          r.dcc_id = r.dcc_id || `dcc:route:${r.slug}`;
          return r;
        });
        enrichOfferingSeasonalAndComfortClaims(off);
        offeringMap.set(off.offering_id, off);
      }
    }
  }
  for (const epicOff of epic.offerings) {
    offeringMap.set(epicOff.offering_id, epicOff);
  }

  const places = Array.from(placeMap.values());
  const corridors = Array.from(corridorMap.values());
  const operators = Array.from(operatorMap.values());
  const offerings = Array.from(offeringMap.values());

  const contentSha256 = computePayloadSha256({ places, corridors, operators, offerings });
  const publishedAt = "2026-11-28T13:00:00Z";
  const freshUntil = "2026-11-30T00:00:00Z";
  const hardMaxAgeAt = "2026-12-05T13:00:00Z";
  const snapshotId = `snap_20261128T130000Z_${contentSha256.slice(0, 12)}`;

  const masterSnapshot = {
    schema_version: "transport-catalog.v1",
    schema_status: "v1",
    snapshot_id: snapshotId,
    published_at: publishedAt,
    fresh_until: freshUntil,
    hard_max_age_at: hardMaxAgeAt,
    request_time_network_calls: false,
    content_sha256: contentSha256,
    places,
    corridors,
    operators,
    offerings,
  };

  const revocationOverlay = {
    schema_version: "transport-catalog-revocations.v1",
    schema_status: "v1",
    overlay_id: "rev_dcc_canonical_20261129T000000Z",
    issued_at: "2026-11-28T14:00:00Z",
    ttl_seconds: 60,
    stale_after: "2027-12-31T23:59:59Z",
    revocations: [],
  };

  return { masterSnapshot, revocationOverlay };
}

/**
 * Projects DCC's single canonical transport catalog into a storefront-scoped immutable snapshot
 * while preserving exact entity IDs (`plc:*`, `cor:*`, `op:*`, `off:*:*`, `dcc:*`) and recomputing
 * the deterministic `content_sha256`.
 */
export function projectMasterCatalogForStorefront(master, storefront) {
  const targetVertical =
    storefront === "shuttleya"
      ? "shuttle"
      : storefront === "limousineya"
        ? "limousine"
        : "party_bus";

  // Keep all TRU Limousine offerings together in each storefront snapshot so cross-site TRU partition
  // and vehicle-match safeguards remain verifiable against the live snapshot as well as the fixture.
  const offerings = master.offerings
    .filter((off) => {
      if (off.operator_id === "op:tru-limousine") return true;
      const vert = (off.claims || []).find((c) => c.predicate === "service_vertical");
      return vert?.value === targetVertical;
    })
    .map((o) => structuredClone(o));

  const usedOperatorIds = new Set(offerings.map((o) => o.operator_id));
  const operators = master.operators
    .filter((op) => usedOperatorIds.has(op.operator_id))
    .map((op) => structuredClone(op));

  const usedCorridorIds = new Set();
  for (const off of offerings) {
    for (const r of off.routes || []) {
      if (r.corridor_id) usedCorridorIds.add(r.corridor_id);
    }
  }
  // On ShuttleYa, include all shuttle/transfer corridors (including held MCO/SJU corridors)
  const chauffeuredOnlyIds = new Set(ADDITIONAL_CHAUFFEURED_CORRIDORS.map((c) => c.corridor_id));
  const corridors = (master.corridors || [])
    .filter((c) => {
      if (storefront === "shuttleya") {
        return !chauffeuredOnlyIds.has(c.corridor_id) || usedCorridorIds.has(c.corridor_id);
      }
      return usedCorridorIds.has(c.corridor_id);
    })
    .map((c) => structuredClone(c));

  const usedPlaceIds = new Set();
  for (const op of operators) {
    if (op.hq_place_id) usedPlaceIds.add(op.hq_place_id);
  }
  for (const cor of corridors) {
    usedPlaceIds.add(cor.origin_place_id);
    usedPlaceIds.add(cor.destination_place_id);
  }
  for (const off of offerings) {
    for (const pid of off.service_coverage?.place_ids || []) usedPlaceIds.add(pid);
    for (const r of off.routes || []) {
      usedPlaceIds.add(r.origin_place_id);
      usedPlaceIds.add(r.destination_place_id);
    }
  }
  // Always keep TRU Limousine's 4 places when TRU Limousine is included
  if (usedOperatorIds.has("op:tru-limousine")) {
    for (const pid of ["plc:us-nj-linden", "plc:us-nj-ewr", "plc:us-ny-jfk", "plc:us-ny-tri-state"]) {
      usedPlaceIds.add(pid);
    }
  }

  const places = master.places
    .filter((p) => usedPlaceIds.has(p.place_id))
    .map((p) => structuredClone(p));

  const payloadObj =
    corridors.length > 0
      ? { places, corridors, operators, offerings }
      : { places, operators, offerings };
  const contentSha256 = computePayloadSha256(payloadObj);

  return {
    schema_version: "transport-catalog.v1",
    schema_status: "v1",
    snapshot_id: `snap_20261128T140000Z_${contentSha256.slice(0, 12)}`,
    published_at: master.published_at,
    fresh_until: master.fresh_until,
    hard_max_age_at: master.hard_max_age_at,
    request_time_network_calls: false,
    content_sha256: contentSha256,
    ...payloadObj,
  };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const { masterSnapshot, revocationOverlay } = buildCanonicalYaCatalog();
  fs.mkdirSync(path.dirname(OUTPUT_CATALOG_PATH), { recursive: true });
  fs.writeFileSync(OUTPUT_CATALOG_PATH, `${JSON.stringify(masterSnapshot, null, 2)}\n`, "utf8");
  fs.writeFileSync(OUTPUT_REVOCATIONS_PATH, `${JSON.stringify(revocationOverlay, null, 2)}\n`, "utf8");

  console.log(
    `[DCC YA Canonical Catalog] Wrote ${OUTPUT_CATALOG_PATH}\n` +
      `  snapshot_id=${masterSnapshot.snapshot_id}\n` +
      `  places=${masterSnapshot.places.length} (matched=${masterSnapshot.places.filter((p) => p.dcc_id !== null).length})\n` +
      `  corridors=${masterSnapshot.corridors.length}\n` +
      `  operators=${masterSnapshot.operators.length}\n` +
      `  offerings=${masterSnapshot.offerings.length}`
  );
}
