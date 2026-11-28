export type DccServiceState = "active" | "prelaunch" | "seasonal" | "retired" | "unknown";

export type DccTruthProvenance = {
  kind: "declared_by_site" | "dcc_curated" | "operator_supplied" | "public_source";
  last_verified: string;
  note?: string;
};

export type DccPortfolioTruthRecord = {
  dcc_id: `dcc:site:${string}`;
  id: string;
  name: string;
  url: string;
  type: string;
  role: string;
  authority: readonly string[];
  route_feed?: string;
  status: {
    state: DccServiceState;
    effective_from?: string;
    effective_until?: string;
    note?: string;
  };
  provenance: DccTruthProvenance;
  booking?: {
    authority: "site" | "operator" | "provider" | "driver" | "none";
    takes_payment?: boolean;
    finality?: string;
  };
  public_claims?: Record<string, string | number | boolean | readonly string[]>;
};

const VERIFIED = "2026-08-24";

/**
 * Canonical public portfolio facts.
 *
 * Rules:
 * - Keep only facts the property itself declares or DCC can safely verify.
 * - Do not infer ownership, live availability, pricing, guarantees, or operating status.
 * - Time-sensitive facts must carry an explicit status/effective date or live authority boundary.
 */
export const DCC_SITE_TRUTH: readonly DccPortfolioTruthRecord[] = [
  {
    dcc_id: "dcc:site:destination-command-center",
    id: "destination-command-center",
    name: "Destination Command Center",
    url: "https://www.destinationcommandcenter.com",
    type: "location_intelligence_graph",
    role: "canonical portfolio directory and coordinate-native public context layer",
    authority: ["coordinate_identity", "public_location_context", "portfolio_relationships"],
    status: { state: "active" },
    provenance: { kind: "dcc_curated", last_verified: VERIFIED },
    booking: { authority: "none", takes_payment: false },
    public_claims: {
      mighty_argo_scheduled_transportation: "retired_not_operating",
      mighty_argo_direct_checkout: false,
    },
  },
  {
    dcc_id: "dcc:site:cruise-promenade",
    id: "cruise-promenade",
    name: "Cruise Promenade",
    url: "https://cruisepromenade.com",
    type: "cruise_group_planner",
    role: "commission-neutral shared cruise itinerary and group-coordination application within the DCC network",
    authority: ["cruise_planning", "ship_and_sailing_context", "shared_private_plans"],
    route_feed: "https://cruisepromenade.com/api/v2/feeds/ports",
    status: { state: "active" },
    provenance: {
      kind: "declared_by_site",
      last_verified: "2026-11-13",
      note: "Separates 57 port-by-port verified complete itineraries from 14,346 summary-level confirmed ship departure dates (zero fabricated port calls); do not infer unestablished cruise-booking seller-of-record partnerships.",
    },
    booking: {
      authority: "provider",
      takes_payment: false,
      finality: "Cruise Promenade is commission-neutral and refers optional excursion checkouts to Viator, GetYourGuide, FareHarbor, or direct local operators; bookings and payments are finalized directly with the provider.",
    },
    public_claims: {
      default_recommendation_return_buffer_minutes: 120,
      verified_complete_port_itineraries_count: 57,
      catalog_confirmed_ship_sail_dates_count: 14346,
      hosted_group_rollcall_activation: "immediate_upon_organizer_board_creation",
      ship_wide_onboard_rollcall_window: "24h_before_embarkation_to_24h_after_disembarkation",
    },
  },
  {
    dcc_id: "dcc:site:vibe-around-town",
    id: "vibe-around-town",
    name: "Vibe Around Town",
    url: "https://vibearoundtown.com",
    type: "private_local_driver_marketplace",
    role: "local-driver request, acceptance and reservation marketplace",
    authority: ["driver_profiles", "vehicle_profiles", "request_and_accept_booking_state"],
    status: { state: "active" },
    provenance: { kind: "declared_by_site", last_verified: VERIFIED },
    booking: {
      authority: "driver",
      takes_payment: true,
      finality: "A reservation request is not final until the driver accepts; the site may collect the published reservation fee.",
    },
  },
  {
    dcc_id: "dcc:site:wno-tours",
    id: "wno-tours",
    name: "Welcome to New Orleans Tours",
    url: "https://www.welcometoneworleanstours.com",
    type: "tour_recommendation_service",
    role: "New Orleans tour recommendation and operator-handoff property",
    authority: ["tour_recommendations", "tour_decision_guides", "participating_operator_handoffs"],
    status: { state: "active" },
    provenance: { kind: "declared_by_site", last_verified: VERIFIED },
    booking: { authority: "provider" },
  },
  {
    dcc_id: "dcc:site:gosno",
    id: "gosno",
    name: "GoSno",
    url: "https://gosno.co",
    route_feed: "https://gosno.co/api/public/route-feed",
    type: "private_mountain_transportation",
    role: "Colorado private airport-to-mountain transportation operator",
    authority: ["service_routes", "published_transfer_pricing", "vehicle_service_options"],
    status: { state: "active" },
    provenance: { kind: "operator_supplied", last_verified: VERIFIED },
    booking: { authority: "site", takes_payment: true },
  },
  {
    dcc_id: "dcc:site:bigsky-gosno",
    id: "bigsky-gosno",
    name: "Big Sky GoSno",
    url: "https://bigsky.gosno.co",
    type: "private_mountain_transportation",
    role: "announced BZN to Big Sky private transportation service",
    authority: ["big_sky_service_information", "published_transfer_pricing", "site_booking_state"],
    status: {
      state: "prelaunch",
      effective_from: "2026-11-15",
      note: "Opening is announced; do not infer live availability from the announcement alone.",
    },
    provenance: { kind: "operator_supplied", last_verified: VERIFIED },
    booking: { authority: "site" },
    public_claims: {
      one_way_usd: 299,
      round_trip_usd: 548,
      first_service_date: "2026-11-15",
      vehicle: "private full-size Chevrolet Suburban",
    },
  },
  {
    dcc_id: "dcc:site:party-at-red-rocks",
    id: "party-at-red-rocks",
    name: "Party at Red Rocks",
    url: "https://www.partyatredrocks.com",
    type: "private_red_rocks_transportation",
    role: "private Red Rocks concert transportation operator",
    authority: ["red_rocks_private_transportation", "published_vehicle_pricing", "site_booking_state"],
    status: { state: "active" },
    provenance: { kind: "operator_supplied", last_verified: VERIFIED },
    booking: { authority: "site", takes_payment: true },
    public_claims: {
      shared_seat_service: false,
      season: "2027",
      suburban_usd: 499,
      van_usd: 699,
      pricing_type: "flat round-trip vehicle price",
      included:
        "Round-trip service, Denver-area pickup, coordinated arrival, Upper North Lot tailgating setup (chairs, cooler, ice, speaker), driver and vehicle waiting throughout the show, and return ride home.",
      exclusions: "Concert admission, optional purchases, gratuity, and additional unplanned stops.",
    },
  },
  {
    dcc_id: "dcc:site:save-on-the-strip",
    id: "save-on-the-strip",
    name: "Save On The Strip",
    url: "https://saveonthestrip.com",
    type: "las_vegas_travel_planning",
    role: "Las Vegas planning and decision-support property",
    authority: ["las_vegas_destination_content"],
    status: { state: "active" },
    provenance: { kind: "declared_by_site", last_verified: VERIFIED },
  },
  {
    dcc_id: "dcc:site:welcome-to-the-swamp",
    id: "welcome-to-the-swamp",
    name: "Welcome to the Swamp",
    url: "https://welcometotheswamp.com",
    type: "swamp_tour_discovery",
    role: "New Orleans swamp-tour discovery and decision-support property",
    authority: ["swamp_tour_discovery", "new_orleans_swamp_experience_context"],
    status: { state: "active" },
    provenance: {
      kind: "declared_by_site",
      last_verified: VERIFIED,
      note: "French Quarter orientation is a separate property and must not be represented as the current Swamp product.",
    },
    booking: { authority: "provider" },
  },
  {
    dcc_id: "dcc:site:juneau-flight-deck",
    id: "juneau-flight-deck",
    name: "Juneau Flight Deck",
    url: "https://juneauflightdeck.com",
    type: "juneau_excursion_discovery",
    role: "specialist Juneau flightseeing decision surface",
    authority: ["juneau_excursion_context"],
    status: { state: "active" },
    provenance: { kind: "declared_by_site", last_verified: VERIFIED },
    booking: { authority: "provider" },
  },
  {
    dcc_id: "dcc:site:last-frontier-shore-excursions",
    id: "last-frontier-shore-excursions",
    name: "Last Frontier Shore Excursions",
    url: "https://www.lastfrontiershoreexcursions.com",
    type: "alaska_shore_excursion_discovery",
    role: "Alaska cruise-port excursion decision and provider-handoff property",
    authority: ["alaska_shore_excursion_content", "excursion_catalog", "cruise_port_routing"],
    status: { state: "active" },
    provenance: { kind: "declared_by_site", last_verified: VERIFIED },
    booking: { authority: "provider" },
  },
  {
    dcc_id: "dcc:site:welcome-to-the-dells",
    id: "welcome-to-the-dells",
    name: "Welcome to the Dells",
    url: "https://welcometothedells.com",
    type: "wisconsin_dells_destination_planning",
    role: "Wisconsin Dells consumer planning and decision-support property",
    authority: ["wisconsin_dells_destination_content"],
    status: { state: "active" },
    provenance: { kind: "declared_by_site", last_verified: VERIFIED },
    booking: { authority: "provider" },
  },
  {
    dcc_id: "dcc:site:french-quarter-orientation",
    id: "french-quarter-orientation",
    name: "French Quarter Orientation",
    url: "https://frenchquarterorientation.com",
    type: "new_orleans_orientation",
    role: "French Quarter orientation property",
    authority: ["french_quarter_orientation_content"],
    status: { state: "active" },
    provenance: {
      kind: "declared_by_site",
      last_verified: VERIFIED,
      note: "The current orientation is 30 minutes. Do not revive the older 45-minute/$5 identity from stale pages or search cache.",
    },
    public_claims: {
      orientation_duration_minutes: 30,
      legacy_45_minute_5_dollar_identity: "retired",
    },
  },
  {
    dcc_id: "dcc:site:shuttleya",
    id: "shuttleya",
    name: "ShuttleYa",
    url: "https://shuttleya.com",
    type: "transportation_discovery",
    role: "transportation discovery and operator-routing property; not a carrier",
    authority: ["transportation_discovery_content"],
    status: { state: "active" },
    provenance: { kind: "declared_by_site", last_verified: VERIFIED },
    booking: {
      authority: "operator",
      takes_payment: false,
      finality: "The listed transportation provider controls live service, price, availability, pickup instructions, payment, restrictions and cancellation terms.",
    },
    public_claims: {
      operates_vehicles: false,
      direct_transportation_checkout: false,
      denver_to_mighty_argo_scheduled_shuttle: "retired_not_operating",
    },
  },
  {
    dcc_id: "dcc:site:420-friendly-airport-pickup",
    id: "420-friendly-airport-pickup",
    name: "420 Friendly Airport Pickup",
    url: "https://420friendlyairportpickup.com",
    type: "private_airport_transportation_discovery",
    role: "airport-transfer discovery property with dispensary-stop trip context",
    authority: ["airport_transfer_content", "dispensary_stop_trip_context"],
    status: { state: "active" },
    provenance: { kind: "declared_by_site", last_verified: VERIFIED },
    booking: { authority: "operator" },
  },
  {
    dcc_id: "dcc:site:somerset-amphitheater-shuttle",
    id: "somerset-amphitheater-shuttle",
    name: "Somerset Amphitheater Shuttle",
    url: "https://www.shuttletosomersetamphitheater.com",
    type: "private_concert_transportation",
    role: "private Twin Cities to Somerset Amphitheater concert transportation operator",
    authority: [
      "somerset_concert_transportation",
      "published_vehicle_pricing",
      "door_to_door_twin_cities_coverage",
      "venue_parking_and_logistics_guidance",
    ],
    status: { state: "active" },
    provenance: { kind: "operator_supplied", last_verified: "2026-09-12" },
    booking: {
      authority: "site",
      takes_payment: false,
      finality: "All rides are prearranged private group charters finalized through flat quote confirmation.",
    },
    public_claims: {
      operates_shared_shuttle: false,
      apple_river_tubing_shuttle: "not_operated_refer_to_local_campgrounds",
      van_round_trip_usd: 500,
      suv_round_trip_usd: 400,
    },
  },
  {
    dcc_id: "dcc:site:blue-hills-outpost",
    id: "blue-hills-outpost",
    name: "Blue Hills Outpost",
    url: "https://bluehillsoutpost.com",
    type: "regional_destination_guide",
    role: "Chetek Chain of Lakes and Blue Hills outdoor field-test destination guide",
    authority: [
      "chetek_chain_lakes_guide",
      "blue_hills_trail_guide",
      "local_events_and_dining",
      "cabin_and_lake_planning",
    ],
    status: { state: "active" },
    provenance: { kind: "operator_supplied", last_verified: "2026-09-12" },
    booking: {
      authority: "none",
      takes_payment: false,
      finality: "Editorial and visitor guide; activities, rentals, and lodging are provided by independent local businesses.",
    },
  },
  {
    dcc_id: "dcc:site:feastly-spread",
    id: "feastly-spread",
    name: "FeastlySpread",
    url: "https://feastlyspread.com",
    type: "vacation_rental_catering_platform",
    role: "vacation-rental group catering spread platform with 2 active markets and 16 coverage-request markets",
    authority: [
      "vacation_rental_catering_packages",
      "active_market_package_ordering",
      "coverage_request_market_intake",
    ],
    status: {
      state: "active",
      note: "Active package ordering is available only in Wisconsin Dells, WI and Door County, WI; 16 additional markets accept coverage requests only.",
    },
    provenance: { kind: "operator_supplied", last_verified: "2026-10-27" },
    booking: {
      authority: "site",
      takes_payment: true,
      finality:
        "Live package checkout applies only to active markets (Wisconsin Dells, Door County); coverage-request markets record demand only and never confirm fulfillment.",
    },
    public_claims: {
      active_markets_count: 2,
      coverage_request_markets_count: 16,
    },
  },
  {
    dcc_id: "dcc:site:brinkberry",
    id: "brinkberry",
    name: "Brinkberry",
    url: "https://brinkberry.com",
    type: "regional_event_and_stay_feeder",
    role: "regional event, concert, and group-stay discovery feeder surface",
    authority: [
      "regional_event_discovery",
      "concert_shuttle_context_handoffs",
      "group_stay_catering_handoffs",
    ],
    status: { state: "active" },
    provenance: { kind: "declared_by_site", last_verified: "2026-10-27" },
    booking: {
      authority: "operator",
      takes_payment: false,
      finality: "Brinkberry routes travelers to operator surfaces (such as Party at Red Rocks or FeastlySpread) where reservations are finalized.",
    },
  },
  {
    dcc_id: "dcc:site:partybusya",
    id: "partybusya",
    name: "PartyBusYa",
    url: "https://partybusya.com",
    type: "party_bus_transportation_discovery_and_operator_routing",
    role: "source-checked party bus and private group bus charter comparison finder with direct operator booking handoffs",
    authority: [
      "party_bus_operator_comparison",
      "group_charter_policy_comparison",
      "fareharbor_operator_booking_handoff",
    ],
    status: { state: "active" },
    provenance: {
      kind: "declared_by_site",
      last_verified: "2026-11-28",
      note: "Frozen transport-catalog.v1 snapshot stays strictly separate from live day-of driver dispatch and check-in.",
    },
    booking: {
      authority: "operator",
      takes_payment: false,
      finality:
        "PartyBusYa compares verified party bus operators and routes checkout directly to the operator via FareHarbor; operators set live pricing, open calendar availability, and day-of driver check-in.",
    },
    public_claims: {
      operates_vehicles: false,
      claims_live_prices_or_availability: false,
      live_driver_checkin_in_catalog: false,
    },
  },
  {
    dcc_id: "dcc:site:limousineya",
    id: "limousineya",
    name: "LimousineYa",
    url: "https://limousineya.com",
    type: "chauffeured_transportation_discovery_and_operator_routing",
    role: "source-checked chauffeured limousine, executive black-car, and Mercedes-Benz Sprinter comparison finder with verified operator handoffs",
    authority: [
      "chauffeured_limousine_comparison",
      "executive_vs_limo_sprinter_specifications",
      "verified_operator_booking_handoff",
    ],
    status: { state: "active" },
    provenance: {
      kind: "declared_by_site",
      last_verified: "2026-11-28",
      note: "Frozen transport-catalog.v1 snapshot stays strictly separate from expiring driver check-ins and trip inquiries (driver-network.v1).",
    },
    booking: {
      authority: "operator",
      takes_payment: false,
      finality:
        "LimousineYa compares verified chauffeured operators and routes checkout or quote requests directly to the licensed operator; operators control live pricing, availability, payment, and expiring driver check-ins.",
    },
    public_claims: {
      operates_vehicles: false,
      claims_live_prices_or_availability: false,
      live_driver_checkin_in_catalog: false,
    },
  },
] as const;

export function getDccSiteTruth(idOrDccId: string) {
  const normalized = idOrDccId.trim().toLowerCase().replace(/^https?:\/\//, "").replace(/^www\./, "").split("/")[0];
  return DCC_SITE_TRUTH.find(
    (record) =>
      record.id === idOrDccId ||
      record.dcc_id === idOrDccId ||
      record.url.toLowerCase().replace(/^https?:\/\//, "").replace(/^www\./, "").split("/")[0] === normalized
  );
}

