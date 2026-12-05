import {
  STOREFRONT_PRODUCTS,
  getFareHarborUrl,
  getProductPrimaryBookingHref,
  getProductViatorReselectionNote,
  type NolaFareHarborProduct,
} from "../tours/pageConfig";
import { isHeldProduct } from "../data/truthPolicy";
import {
  FAREHARBOR_SOURCES,
  buildAttributedTourHref,
  getExpectedFareHarborAsn,
  isApprovedProductSlug,
  normalizeFareHarborFallbackHref,
} from "../lib/fareHarborAttribution";

export const FIRST_TIMER_MATCHER_PAGE_SLUG = "first-time-new-orleans-tours" as const;
export const FIRST_TIMER_MATCHER_TITLE =
  "New Orleans Tour Matcher for First-Time Visitors (Pickup & Schedule)" as const;
export const FIRST_TIMER_MATCHER_H1 =
  "New Orleans Tour Matcher for First-Time Visitors" as const;
export const FIRST_TIMER_MATCHER_LEAD =
  "Answer three quick questions about your hotel location, car access, and schedule to match with verified local swamp, jazz, and French Quarter tours." as const;

export type StayArea = "french-quarter" | "cbd" | "cruise-port" | "outside-downtown";
export type RentalCarAccess = "yes" | "no";
export type TimeWindow = "half-day" | "evening" | "full-day";
export type FactVerificationLevel = "verified" | "partial" | "unverified";
export type BookingPartner = "fareharbor" | "viator";
export type TourThemeCategory =
  | "all"
  | "swamp"
  | "jazz"
  | "french-quarter-city"
  | "plantation-full-day";

export interface MatcherOption<T extends string> {
  value: T;
  label: string;
  helper: string;
}

export const STAY_AREA_OPTIONS: readonly MatcherOption<StayArea>[] = [
  {
    value: "french-quarter",
    label: "French Quarter",
    helper: "Walkable to 400 Toulouse St & Royal St hotel shuttle stops",
  },
  {
    value: "cbd",
    label: "CBD",
    helper: "Downtown / Warehouse District hotels near Canal & Poydras",
  },
  {
    value: "cruise-port",
    label: "Cruise Port",
    helper: "Erato St or Julia St Cruise Terminal area",
  },
  {
    value: "outside-downtown",
    label: "Outside Downtown",
    helper: "Uptown, Garden District, Mid-City, Metairie, or airport area",
  },
] as const;

export const RENTAL_CAR_OPTIONS: readonly MatcherOption<RentalCarAccess>[] = [
  {
    value: "yes",
    label: "Yes",
    helper: "Can drive to bayou docks or park near downtown departures",
  },
  {
    value: "no",
    label: "No",
    helper: "Need walkable French Quarter meeting points, hotel pickup, or rideshare",
  },
] as const;

export const TIME_WINDOW_OPTIONS: readonly MatcherOption<TimeWindow>[] = [
  {
    value: "half-day",
    label: "Half-Day",
    helper: "Roughly 2 to 4 hours",
  },
  {
    value: "evening",
    label: "Evening",
    helper: "After-dark riverboat jazz or French Quarter walk",
  },
  {
    value: "full-day",
    label: "Full Day",
    helper: "5.5 to 8 hours (River Road plantations or swamp + plantation)",
  },
] as const;

export interface VerifiedFieldDetail {
  value: string;
  note: string;
  status: FactVerificationLevel;
}

export interface FirstTimerVerifiedTour {
  slug: string;
  id: string;
  tourName: string;
  operatorName: string;
  categoryLabel: string;
  themeCategory: Exclude<TourThemeCategory, "all">;
  summary: string;
  imageUrl: string;
  imageAlt: string;
  partner: BookingPartner;
  partnerDisplayLabel: string;
  productCode: string;
  detailHref: string;
  bookingHref: string;
  bookingCtaLabel: string;
  viatorReselectionNote?: string;
  fareHarbor?: {
    shortname: string;
    itemId?: string;
    flowId?: string;
    asn: string;
    refCode: string;
    fallbackHref: string;
  };
  price: VerifiedFieldDetail;
  pickup: VerifiedFieldDetail;
  schedule: VerifiedFieldDetail;
  duration: VerifiedFieldDetail;
  verifiedFacts: string[];
  unknownOrConfirmItems: string[];
}

export interface MatcherAnswers {
  stayArea: StayArea | null;
  hasRentalCar: RentalCarAccess | null;
  timeWindow: TimeWindow | null;
}

export interface RankedTourMatch {
  tour: FirstTimerVerifiedTour;
  rank: number;
  score: number;
  matchReason: string;
  logisticsCaution: string;
}

export interface MatcherEvaluation {
  isComplete: boolean;
  answeredCount: number;
  topMatches: RankedTourMatch[];
  remainingTours: FirstTimerVerifiedTour[];
  orderedAllTours: FirstTimerVerifiedTour[];
  stayContextNote: string | null;
}

type CuratedTourMetadata = {
  slug: string;
  themeCategory: Exclude<TourThemeCategory, "all">;
  categoryLabel: string;
  summary: string;
  price: VerifiedFieldDetail;
  pickup: VerifiedFieldDetail;
  schedule: VerifiedFieldDetail;
  duration: VerifiedFieldDetail;
  verifiedFacts: string[];
  unknownOrConfirmItems: string[];
};

const CURATED_VERIFIED_TOUR_METADATA: readonly CuratedTourMetadata[] = [
  {
    slug: "louisiana-tour-company-swamp-tour-hotel-pickup",
    themeCategory: "swamp",
    categoryLabel: "Swamp Tour · Hotel Pickup",
    summary:
      "Covered Barataria Bayou swamp boat excursion with confirmed round-trip shuttle pickup at Hotel Monteleone (214 Royal St) and 13+ French Quarter and Downtown/CBD hotels.",
    price: {
      value: "$60 / adult ($120.00 total for 2 adults · $0 booking fee)",
      note: "Verified flat adult rate on Viator; child (4–12) and infant (0–3) rates shown in checkout.",
      status: "verified",
    },
    pickup: {
      value: "Round-trip French Quarter & Downtown/CBD hotel shuttle pickup included",
      note: "Verified at Hotel Monteleone (214 Royal St) and 13+ French Quarter/CBD stops. Cruise pier and outside-downtown hotel pickup are unverified.",
      status: "verified",
    },
    schedule: {
      value: "9:40 AM, 12:10 PM, or 2:10 PM tour (hotel pickups 8:00–8:30 AM, 10:20–10:50 AM, 12:30–1:00 PM)",
      note: "Published option codes TG10 (8:00 AM pickup), TG9 (10:20 AM pickup), and TG8 (12:30 PM pickup); confirm live date availability on Viator.",
      status: "verified",
    },
    duration: {
      value: "4 hours door-to-door (~1 hour 45 minutes on the water)",
      note: "Includes round-trip hotel shuttle transfer between downtown New Orleans and Barataria Bayou.",
      status: "verified",
    },
    verifiedFacts: [
      "Shaded, covered bayou tour boat suitable for all ages (Adult, Child 4–12, Infant 0–3).",
      "Confirmed French Quarter & Downtown hotel pickup list including 214 Royal St.",
      "$0 booking fee on the published $60.00/adult ($120.00 for 2 adults) rate.",
    ],
    unknownOrConfirmItems: [
      "Pickup at Port NOLA cruise terminals or hotels outside the French Quarter/Downtown corridor is not verified — select from the operator's hotel list during checkout.",
      "Wheelchair boarding accessibility and current cancellation cutoff are governed by live Viator operator terms.",
    ],
  },
  {
    slug: "covered-tour-boat",
    themeCategory: "swamp",
    categoryLabel: "Swamp Tour · Self-Drive or Shuttle",
    summary:
      "Calm, covered swamp boat ride in Luling, Louisiana with a lower-cost self-drive ticket for visitors with a rental car or an optional New Orleans hotel shuttle upgrade.",
    price: {
      value: "From $35 / person self-drive · $60 / adult with hotel shuttle",
      note: "Verified base rates ($50 child with shuttle; children 5 & under free). Taxes and fees confirmed at checkout.",
      status: "verified",
    },
    pickup: {
      value: "Self-drive launch at 1265 LA-3127, Luling, LA or New Orleans-area hotel shuttle",
      note: "Luling address verified on operator site (arrive 30 min early). Specific FareHarbor item dock assignment and exact hotel shuttle pickup stop are unverified until booking confirmation.",
      status: "partial",
    },
    schedule: {
      value: "Schedule unverified in static catalog — confirm departure time in checkout",
      note: "Standalone covered-boat departure and shuttle pickup windows shift with seasonal water levels and require live FareHarbor checkout confirmation.",
      status: "unverified",
    },
    duration: {
      value: "1.5–2 hours on water (~2.5–3 hours self-drive from downtown)",
      note: "On-water and self-drive times verified; total door-to-door return time when using the hotel shuttle is unverified.",
      status: "partial",
    },
    verifiedFacts: [
      "Covered swamp boat with room for up to 40 guests; all ages welcome (children 5 and under ride free).",
      "48-hour advance cancellation for a full refund; 100% refund or reschedule if captain cancels for severe weather.",
      "26–45 minute drive each way from downtown New Orleans for rental-car travelers.",
    ],
    unknownOrConfirmItems: [
      "Daily departure times and standalone hotel shuttle pickup windows are unverified in static data — check live FareHarbor calendar.",
      "Total door-to-door duration with hotel shuttle and wheelchair boarding assistance require operator confirmation.",
    ],
  },
  {
    slug: "city-tour-of-new-orleans",
    themeCategory: "french-quarter-city",
    categoryLabel: "City Overview · Minibus Pickup",
    summary:
      "Air-conditioned minibus orientation covering the French Quarter, Tremé, Esplanade Avenue, Garden District, Metairie Cemetery, and Warehouse District.",
    price: {
      value: "From $50 / person",
      note: "Storefront starting rate; exact live adult/child tariff and fees require confirmation in FareHarbor checkout.",
      status: "partial",
    },
    pickup: {
      value: "Hotel pickup & drop-off offered (30-minute pickup window)",
      note: "Operator confirms hotel pickup by air-conditioned minibus, but the exact geographic hotel boundary is unverified — confirm your hotel in checkout.",
      status: "partial",
    },
    schedule: {
      value: "Schedule unverified in static catalog — confirm departure window in checkout",
      note: "Exact departure times and your assigned 30-minute hotel pickup window are confirmed during FareHarbor booking.",
      status: "unverified",
    },
    duration: {
      value: "About 3 hours tour duration (door-to-door return unverified)",
      note: "Operator describes a 3-hour city expedition; total door-to-door time with hotel pickup routing and traffic is unverified.",
      status: "partial",
    },
    verifiedFacts: [
      "Air-conditioned minibus sightseeing across six New Orleans neighborhoods and historic districts.",
      "Low-walking format compared with neighborhood walking tours, with outdoor stops along the route.",
    ],
    unknownOrConfirmItems: [
      "Exact eligible hotel pickup zone boundary (including Cruise Port or Outside Downtown addresses) is unverified — verify in checkout.",
      "Exact daily departure schedule, minimum age rules, stair/wheelchair requirements, and cancellation window must be confirmed in checkout.",
    ],
  },
  {
    slug: "city-cemetery-garden-district-tour",
    themeCategory: "french-quarter-city",
    categoryLabel: "French Quarter, Cemetery & Garden District",
    summary:
      "Motorcoach city and cemetery overview paired with a guided stroll among historic mansions in the Garden District, departing from the French Quarter riverfront.",
    price: {
      value: "Flat rate: $55 / adult",
      note: "Published adult rate; youth pricing, taxes, and fees are confirmed in FareHarbor checkout.",
      status: "partial",
    },
    pickup: {
      value: "No hotel pickup — meet at 400 Toulouse Street (French Quarter)",
      note: "Verified fixed Gray Line departure point behind JAX Brewery on the riverfront.",
      status: "verified",
    },
    schedule: {
      value: "Schedule unverified in static catalog — check live departure slots in checkout",
      note: "Arrive 15 minutes before your selected departure time in the FareHarbor reservation calendar.",
      status: "unverified",
    },
    duration: {
      value: "3 hours (plan ~3 hours 15 minutes with check-in)",
      note: "Verified 3-hour tour plus operator-requested 15-minute pre-departure check-in at 400 Toulouse St.",
      status: "verified",
    },
    verifiedFacts: [
      "Combines air-conditioned motorcoach sightseeing with a guided Garden District neighborhood walk.",
      "Operator lists minimum age 6+ and notes a wheelchair-accessible restroom at the City Park Café du Monde stop.",
    ],
    unknownOrConfirmItems: [
      "Exact daily departure times are unverified in static data and must be checked in the live FareHarbor calendar.",
      "Full mobility/wheelchair accommodation for the Garden District sidewalk portion and cancellation terms are confirmed in checkout.",
    ],
  },
  {
    slug: "evening-jazz-cruise",
    themeCategory: "jazz",
    categoryLabel: "Evening Live Jazz Riverboat",
    summary:
      "Classic Mississippi River evening cruise featuring a live jazz quintet, skyline views, indoor/outdoor decks, and optional Creole dinner buffet seatings.",
    price: {
      value: "Flat rate: $58 / adult sightseeing (dinner options $95–$105)",
      note: "Verified adult sightseeing rate; taxes, fees, and optional dinner upgrades confirmed at checkout.",
      status: "verified",
    },
    pickup: {
      value: "No hotel pickup — self-arrive at 400 Toulouse Street (Toulouse Street Wharf)",
      note: "Verified riverboat landing on the Mississippi River levee behind JAX Brewery in the French Quarter.",
      status: "verified",
    },
    schedule: {
      value: "Daily 7:00 PM – 9:00 PM CT cruise · Boarding begins at 6:00 PM",
      note: "Verified year-round evening schedule (early dinner seating 6:00 PM, late dinner seating 7:45 PM; closed Christmas Day).",
      status: "verified",
    },
    duration: {
      value: "2-hour river cruise (allow ~3 hours with 6:00 PM boarding / dinner)",
      note: "Verified 120-minute sailing window plus pre-cruise boarding at Toulouse Street Wharf.",
      status: "verified",
    },
    verifiedFacts: [
      "All ages welcome; sails rain or shine with live jazz narration and indoor/outdoor seating.",
      "Main deck and dining rooms are wheelchair accessible via boarding ramps (top/hurricane deck is stair-access only).",
      "Bookings are non-refundable per published FareHarbor passenger contract terms.",
    ],
    unknownOrConfirmItems: [
      "Specific vessel rotation (Steamboat NATCHEZ vs. Riverboat CITY OF NEW ORLEANS) is assigned operationally and confirmed during booking.",
    ],
  },
  {
    slug: "ghosts-spirits-walking-tour",
    themeCategory: "french-quarter-city",
    categoryLabel: "Evening French Quarter Walk",
    summary:
      "Guided after-dark French Quarter walking tour exploring historic haunted sites, folklore, and architecture at street level.",
    price: {
      value: "From $27 / person",
      note: "Published starting rate; taxes, fees, and child pricing confirmed in FareHarbor checkout.",
      status: "partial",
    },
    pickup: {
      value: "No hotel pickup — walking tour meets at 400 Toulouse Street (French Quarter)",
      note: "Verified French Quarter check-in point; entire tour takes place on foot in the Quarter.",
      status: "verified",
    },
    schedule: {
      value: "Evening departures — exact start times unverified in static catalog",
      note: "Confirm available evening departure slots in live FareHarbor checkout and arrive 15 minutes early.",
      status: "unverified",
    },
    duration: {
      value: "2 hours (plan ~2 hours 15 minutes with check-in)",
      note: "Verified 2-hour walking route plus 15-minute pre-tour check-in at 400 Toulouse St.",
      status: "verified",
    },
    verifiedFacts: [
      "2-hour guided French Quarter evening walk; all ages allowed when accompanied by an adult.",
      "No vehicle transfer needed once in the French Quarter.",
    ],
    unknownOrConfirmItems: [
      "Exact nightly departure times are unverified in static catalog data — check live FareHarbor availability.",
      "Uneven historic French Quarter sidewalks may require alternate wheelchair routing; cancellation policy confirmed in checkout.",
    ],
  },
  {
    slug: "whitney-plantation-tour",
    themeCategory: "plantation-full-day",
    categoryLabel: "River Road History · Round-Trip Coach",
    summary:
      "Transported River Road excursion to Whitney Plantation, the Louisiana museum site dedicated exclusively to the history of slavery and enslaved people.",
    price: {
      value: "Flat rate: $89 / adult ($42 child ages 6–12)",
      note: "Published Gray Line coach + admission rate; taxes and fees confirmed in FareHarbor checkout.",
      status: "partial",
    },
    pickup: {
      value: "No hotel pickup — round-trip coach departs 400 Toulouse Street (French Quarter)",
      note: "Verified fixed meeting point; round-trip highway coach transportation to Whitney Plantation is included.",
      status: "verified",
    },
    schedule: {
      value: "Schedule unverified in static catalog — confirm departure time in checkout",
      note: "Arrive at 400 Toulouse Street 15 minutes prior to the departure time selected in FareHarbor.",
      status: "unverified",
    },
    duration: {
      value: "5 hours 25 minutes round-trip from 400 Toulouse Street",
      note: "Verified total excursion duration including round-trip coach transfer and self-paced audio tour.",
      status: "verified",
    },
    verifiedFacts: [
      "Includes round-trip Gray Line coach transport from 400 Toulouse St and self-paced audio visit at Whitney Plantation.",
      "All ages welcome; museum, gift shop, restrooms, and grounds are wheelchair accessible (uneven gravel paths; slave quarters not wheelchair accessible).",
      "Published Gray Line terms state bookings are non-refundable.",
    ],
    unknownOrConfirmItems: [
      "Exact daily departure times are unverified in static data — check live FareHarbor calendar before planning afternoon connections.",
    ],
  },
  {
    slug: "swamp-boat-oak-alley-combo",
    themeCategory: "plantation-full-day",
    categoryLabel: "Full-Day Combo · Swamp + Oak Alley",
    summary:
      "Full-day transported combination pairing a covered Louisiana swamp boat ride with a guided visit to Oak Alley Plantation in a single coordinated itinerary.",
    price: {
      value: "Flat rate: $131 / adult ($69 child ages 6–12)",
      note: "Published Gray Line combo rate including coach transport; taxes and fees confirmed in FareHarbor checkout.",
      status: "partial",
    },
    pickup: {
      value: "No hotel pickup — round-trip coach departs 400 Toulouse Street (French Quarter)",
      note: "Verified fixed French Quarter departure point; coach transfers between city, swamp, and Oak Alley included.",
      status: "verified",
    },
    schedule: {
      value: "Schedule unverified in static catalog — confirm morning departure in checkout",
      note: "Exact check-in and morning coach departure times are confirmed in the live FareHarbor calendar.",
      status: "unverified",
    },
    duration: {
      value: "7 hours 45 minutes round-trip from 400 Toulouse Street",
      note: "Verified full-day commitment combining River Road and bayou transit in one booking.",
      status: "verified",
    },
    verifiedFacts: [
      "Covers both a covered swamp boat tour and Oak Alley Plantation in 7 hours 45 minutes from 400 Toulouse St.",
      "All ages welcome; swamp boat portion is covered and operates in light rain.",
      "Published Gray Line terms state bookings are non-refundable.",
    ],
    unknownOrConfirmItems: [
      "Exact departure time and sequence of swamp vs. plantation stops are confirmed in live FareHarbor checkout.",
      "Second floor of Oak Alley's Big House is stair-access only; wildlife sightings on the bayou are natural and not guaranteed.",
    ],
  },
] as const;

function buildVerifiedTourRecord(meta: CuratedTourMetadata): FirstTimerVerifiedTour | null {
  if (isHeldProduct(meta.slug)) return null;
  const product: NolaFareHarborProduct | undefined = STOREFRONT_PRODUCTS.find(
    (item) => item.slug === meta.slug,
  );
  if (!product) return null;

  const isViatorPrimary = product.fareharborAsnActive !== true && Boolean(product.viatorProductCode);
  const partner: BookingPartner = isViatorPrimary ? "viator" : "fareharbor";
  const detailHref = isApprovedProductSlug(product.slug)
    ? buildAttributedTourHref(product.slug, FAREHARBOR_SOURCES.guide)
    : `/tours/${product.slug}`;

  if (isViatorPrimary) {
    const bookingHref = getProductPrimaryBookingHref(product);
    if (!bookingHref) return null;
    return {
      slug: product.slug,
      id: product.id,
      tourName: product.title,
      operatorName: product.operatorName,
      categoryLabel: meta.categoryLabel,
      themeCategory: meta.themeCategory,
      summary: meta.summary,
      imageUrl: product.imageUrl,
      imageAlt: product.imageAlt || product.title,
      partner,
      partnerDisplayLabel: "Viator affiliate checkout",
      productCode: product.viatorProductCode || product.slug,
      detailHref,
      bookingHref,
      bookingCtaLabel: "Check Dates & Pickup on Viator",
      viatorReselectionNote: getProductViatorReselectionNote(product),
      price: meta.price,
      pickup: meta.pickup,
      schedule: meta.schedule,
      duration: meta.duration,
      verifiedFacts: [...meta.verifiedFacts],
      unknownOrConfirmItems: [...meta.unknownOrConfirmItems],
    };
  }

  const cardItemId = product.bookingVariants?.[0]?.itemId || product.itemId;
  const cardFlowId = product.flowId || product.bookingVariants?.[0]?.flowId;
  const rawFhUrl =
    product.bookingVariants?.[0]?.bookingUrl ||
    getFareHarborUrl(product.companyShortname, cardItemId, cardFlowId, FAREHARBOR_SOURCES.guide);
  const effectiveAsn = getExpectedFareHarborAsn(product.companyShortname, "aktourcenter");
  const normalizedFhUrl = normalizeFareHarborFallbackHref({
    href: rawFhUrl,
    shortname: product.companyShortname,
    requestedAsn: effectiveAsn,
    itemId: cardItemId,
    productSlug: product.slug,
    requestedRef: FAREHARBOR_SOURCES.guide,
  });

  return {
    slug: product.slug,
    id: product.id,
    tourName: product.title,
    operatorName: product.operatorName,
    categoryLabel: meta.categoryLabel,
    themeCategory: meta.themeCategory,
    summary: meta.summary,
    imageUrl: product.imageUrl,
    imageAlt: product.imageAlt || product.title,
    partner,
    partnerDisplayLabel: "FareHarbor partner checkout",
    productCode: cardItemId ? String(cardItemId) : product.slug,
    detailHref,
    bookingHref: normalizedFhUrl,
    bookingCtaLabel:
      product.bookingVariants && product.bookingVariants.length > 1
        ? "Check Options & Prices"
        : "Check Dates & Prices",
    fareHarbor: {
      shortname: product.companyShortname,
      itemId: cardItemId ? String(cardItemId) : undefined,
      flowId: cardFlowId ? String(cardFlowId) : undefined,
      asn: effectiveAsn,
      refCode: FAREHARBOR_SOURCES.guide,
      fallbackHref: normalizedFhUrl,
    },
    price: meta.price,
    pickup: meta.pickup,
    schedule: meta.schedule,
    duration: meta.duration,
    verifiedFacts: [...meta.verifiedFacts],
    unknownOrConfirmItems: [...meta.unknownOrConfirmItems],
  };
}

export const FIRST_TIMER_VERIFIED_TOURS: readonly FirstTimerVerifiedTour[] =
  CURATED_VERIFIED_TOUR_METADATA.map(buildVerifiedTourRecord).filter(
    (item): item is FirstTimerVerifiedTour => item !== null,
  );

const VALID_STAY = new Set<StayArea>([
  "french-quarter",
  "cbd",
  "cruise-port",
  "outside-downtown",
]);
const VALID_CAR = new Set<RentalCarAccess>(["yes", "no"]);
const VALID_TIME = new Set<TimeWindow>(["half-day", "evening", "full-day"]);

function pickSingleParam(val: string | string[] | undefined): string | null {
  if (typeof val === "string") return val.trim().toLowerCase();
  if (Array.isArray(val) && typeof val[0] === "string") return val[0].trim().toLowerCase();
  return null;
}

export function parseMatcherSearchParams(
  raw?: Record<string, string | string[] | undefined>,
): MatcherAnswers {
  if (!raw) {
    return { stayArea: null, hasRentalCar: null, timeWindow: null };
  }
  const stayRaw = pickSingleParam(raw.stay);
  const carRaw = pickSingleParam(raw.car);
  const timeRaw = pickSingleParam(raw.time);

  return {
    stayArea: stayRaw && VALID_STAY.has(stayRaw as StayArea) ? (stayRaw as StayArea) : null,
    hasRentalCar:
      carRaw && VALID_CAR.has(carRaw as RentalCarAccess) ? (carRaw as RentalCarAccess) : null,
    timeWindow:
      timeRaw && VALID_TIME.has(timeRaw as TimeWindow) ? (timeRaw as TimeWindow) : null,
  };
}

export function getStayContextNote(stayArea: StayArea | null, hasRentalCar: RentalCarAccess | null): string | null {
  if (!stayArea) return null;
  if (stayArea === "cruise-port") {
    return "Cruise Port note: Port NOLA lists Carnival at Erato Street Cruise Terminal (1100 Port of New Orleans Place) and Norwegian & Royal Caribbean at Julia Street Cruise Terminal (920 Port of New Orleans Place). Direct cruise-pier tour pickup, luggage storage, and ship/flight transfer buffers are unverified — plan a short taxi/rideshare to 400 Toulouse St or confirm Downtown hotel stops in checkout.";
  }
  if (stayArea === "french-quarter") {
    return hasRentalCar === "yes"
      ? "French Quarter + Rental Car tip: Keep your car parked for French Quarter walks, riverboats, and 400 Toulouse St departures; only drive out for self-drive Luling swamp tickets ($35/person) where launch parking is straightforward."
      : "French Quarter without a car: You can walk to 400 Toulouse St for riverboats, walking tours, and Gray Line coaches, or book verified hotel shuttle pickup right from French Quarter hotels.";
  }
  if (stayArea === "cbd") {
    return hasRentalCar === "yes"
      ? "CBD + Rental Car tip: Driving I-10/US-90 to Luling works well for self-drive swamp boats ($35/person), while minibus pickup or a quick streetcar/walk to 400 Toulouse St avoids re-parking in the French Quarter."
      : "CBD without a car: Prioritize confirmed Downtown/CBD hotel shuttle swamp tours and minibus city tours, or take a short streetcar/walk/rideshare to 400 Toulouse St.";
  }
  return hasRentalCar === "yes"
    ? "Outside Downtown + Rental Car tip: Self-drive bayou launches in Luling ($35/person) skip $40–$60 downtown hotel/garage parking; for French Quarter departures at 400 Toulouse St, factor in riverfront parking and check-in time."
    : "Outside Downtown without a car: Prioritize operators offering area-wide hotel pickup (confirm your exact hotel address in checkout) or use rideshare to fixed 400 Toulouse St departures rather than self-drive swamp docks where rideshare return is unavailable.";
}

function scoreTourForAnswers(
  tour: FirstTimerVerifiedTour,
  answers: MatcherAnswers,
): { eligibleForTopMatch: boolean; score: number; reason: string; caution: string } {
  const { stayArea, hasRentalCar, timeWindow } = answers;
  let score = 10;
  let eligibleForTopMatch = true;
  let reason = "Verified New Orleans first-timer experience.";
  let caution = tour.unknownOrConfirmItems[0] || "Confirm live schedule and terms in checkout.";

  // 1. Time window scoring & hard eligibility
  if (timeWindow === "evening") {
    if (tour.slug === "evening-jazz-cruise") {
      score += 60;
      reason =
        "Verified 7:00 PM – 9:00 PM live jazz sailing (6:00 PM boarding) fits an evening schedule without daytime transit.";
      caution =
        stayArea === "french-quarter"
          ? "Self-arrive at 400 Toulouse St Wharf by 6:00 PM; bookings are non-refundable."
          : "No hotel pickup — plan streetcar, taxi/rideshare, or parking near 400 Toulouse St Wharf by 6:00 PM.";
    } else if (tour.slug === "ghosts-spirits-walking-tour") {
      score += 52;
      reason =
        "2-hour after-dark French Quarter walking tour built specifically for evening schedules.";
      caution =
        "Exact nightly start times are unverified in static data — check live FareHarbor times and arrive 15 minutes early at 400 Toulouse St.";
    } else {
      eligibleForTopMatch = false;
      score -= 40;
    }
  } else if (timeWindow === "half-day") {
    if (
      tour.slug === "swamp-boat-oak-alley-combo" ||
      tour.slug === "whitney-plantation-tour" ||
      tour.slug === "evening-jazz-cruise" ||
      tour.slug === "ghosts-spirits-walking-tour"
    ) {
      eligibleForTopMatch = false;
      score -= 30;
    } else {
      score += 30;
    }
  } else if (timeWindow === "full-day") {
    if (tour.slug === "swamp-boat-oak-alley-combo") {
      score += 58;
      reason =
        "Verified 7 hour 45 minute full-day combination covers both a Louisiana swamp boat ride and Oak Alley Plantation with round-trip coach transport.";
      caution =
        "Meets at 400 Toulouse St (no hotel pickup); confirm exact morning check-in time in live FareHarbor checkout.";
    } else if (tour.slug === "whitney-plantation-tour") {
      score += 48;
      reason =
        "5 hour 25 minute River Road excursion gives full-day visitors dedicated historical depth at Whitney Plantation with round-trip coach transport.";
      caution =
        "Meets at 400 Toulouse St (arrive 15 minutes early); exact departure slot confirmed in live FareHarbor checkout.";
    } else if (tour.slug === "evening-jazz-cruise" || tour.slug === "ghosts-spirits-walking-tour") {
      eligibleForTopMatch = false;
      score -= 20;
    } else {
      score += 18;
    }
  }

  // 2. Stay location + Rental car tailoring (especially differentiates Half-Day & #3 Full-Day)
  if (timeWindow !== "evening") {
    if (tour.slug === "louisiana-tour-company-swamp-tour-hotel-pickup") {
      if (hasRentalCar === "no" && (stayArea === "french-quarter" || stayArea === "cbd")) {
        score += 36;
        reason =
          stayArea === "french-quarter"
            ? "Confirmed French Quarter hotel shuttle pickup (including 214 Royal St) and 4-hour door-to-door timing eliminate car and rideshare logistics."
            : "Confirmed Downtown/CBD & French Quarter hotel shuttle pickup with 3 daily pickup windows (8:00 AM, 10:20 AM, 12:30 PM) — no car needed.";
        caution =
          "Reselect your date, party size, and pickup option (TG10 / TG9 / TG8) on Viator checkout.";
      } else if (hasRentalCar === "yes" && (stayArea === "french-quarter" || stayArea === "cbd")) {
        score += 18;
        reason =
          "4-hour door-to-door covered swamp tour with hotel shuttle pickup lets you leave your rental car parked at your downtown hotel.";
        caution =
          "Reselect your preferred pickup window (TG10 / TG9 / TG8) and hotel stop on Viator.";
      } else if (stayArea === "cruise-port") {
        score += hasRentalCar === "no" ? 16 : 10;
        reason =
          "4-hour covered bayou tour with nearby Downtown/French Quarter hotel pickup stops (8:00 AM, 10:20 AM, or 12:30 PM).";
        caution =
          "Direct Port NOLA cruise terminal pickup and luggage storage are unverified — select a nearby Downtown hotel stop and verify ship/flight cutoffs.";
      } else {
        score += 8;
        caution =
          "Outside-downtown hotel pickup is not verified on this shuttle route — check the operator's eligible hotel list on Viator before booking.";
      }
      if (timeWindow === "full-day") {
        reason =
          "4-hour door-to-door swamp tour with French Quarter/CBD hotel pickup leaves your afternoon and evening free to pair a second New Orleans experience.";
      }
    }

    if (tour.slug === "covered-tour-boat") {
      if (hasRentalCar === "yes") {
        score += stayArea === "outside-downtown" || stayArea === "cbd" || stayArea === "cruise-port" ? 38 : 26;
        reason =
          stayArea === "outside-downtown"
            ? "Best match with a rental car outside downtown: drive directly to 1265 LA-3127 in Luling ($35/person self-drive) and skip downtown garage fees."
            : "Rental car unlocks the verified $35/person self-drive rate at 1265 LA-3127 in Luling (~2.5–3 hours round-trip from downtown).";
        caution =
          "Daily departure times vary seasonally and are confirmed in FareHarbor checkout; arrive 30 minutes early at the Luling launch.";
        if (timeWindow === "full-day") {
          reason =
            "Self-driving to Luling ($35/person, ~2.5–3h total) anchors the morning of a full day while keeping your car flexible for afternoon stops.";
        }
      } else if (stayArea === "outside-downtown") {
        score += 30;
        reason =
          "Offers a $60/adult New Orleans-area hotel shuttle option alongside covered-boat comfort and 48-hour refund flexibility.";
        caution =
          "Exact hotel pickup eligibility outside downtown, pickup time, and total shuttle return duration are unverified — confirm in FareHarbor checkout.";
      } else {
        score += 8;
      }
    }

    if (tour.slug === "city-cemetery-garden-district-tour") {
      if (stayArea === "french-quarter") {
        score += hasRentalCar === "yes" ? 34 : 30;
        reason =
          hasRentalCar === "yes"
            ? "Walk straight to 400 Toulouse St from your French Quarter stay — covers cemeteries and the Garden District in 3 hours without moving your parked car."
            : "Walkable 400 Toulouse St departure in the French Quarter covers cemeteries and a guided Garden District stroll in 3 hours.";
        caution =
          "Ages 6+ only; check live departure times in FareHarbor and arrive 15 minutes early.";
      } else if (stayArea === "cruise-port") {
        score += hasRentalCar === "no" ? 32 : 24;
        reason =
          "Fixed 3-hour motorcoach + Garden District itinerary from central 400 Toulouse St (short taxi/rideshare from Erato or Julia cruise terminals).";
        caution =
          "No pier pickup or confirmed luggage storage at 400 Toulouse St; check departure times in checkout and allow buffer for ship/flight cutoffs.";
      } else if (stayArea === "cbd") {
        score += 20;
        reason =
          "3-hour motorcoach and Garden District tour departing from nearby 400 Toulouse St — ideal first-day neighborhood orientation.";
        caution = "No hotel pickup (meet at 400 Toulouse St); ages 6+; confirm live start times in checkout.";
      } else {
        score += 18;
        reason =
          "Fixed 400 Toulouse St meeting point avoids hotel-pickup zone restrictions if you drive or rideshare into the French Quarter.";
        caution = "Allow extra time for French Quarter parking or rideshare to 400 Toulouse St plus 15-minute check-in.";
      }
    }

    if (tour.slug === "city-tour-of-new-orleans") {
      if (hasRentalCar === "no" && (stayArea === "cbd" || stayArea === "outside-downtown" || stayArea === "cruise-port")) {
        score += 28;
        reason =
          "3-hour air-conditioned minibus overview across 6 neighborhoods with operator hotel pickup offered — avoids walking long distances in heat.";
        caution =
          "Exact hotel pickup boundary (and Cruise Port / Outside Downtown eligibility) plus return timing are unverified — confirm your address in checkout.";
      } else {
        score += 22;
        reason =
          "3-hour air-conditioned minibus orientation covering the French Quarter, Tremé, Garden District, and Metairie Cemetery.";
        caution =
          "Exact departure schedule, pickup zone boundary, and total door-to-door return time are confirmed during FareHarbor booking.";
      }
      if (timeWindow === "full-day") {
        reason =
          "3-hour minibus city orientation pairs cleanly with an afternoon or 7:00 PM Evening Jazz Cruise to fill a full day without an 8-hour highway ride.";
      }
    }
  } else {
    // Evening location nuances
    if (stayArea === "french-quarter") {
      score += 6;
    }
  }

  return { eligibleForTopMatch, score, reason, caution };
}

export function evaluateFirstTimerMatcher(
  answers: MatcherAnswers,
  tours: readonly FirstTimerVerifiedTour[] = FIRST_TIMER_VERIFIED_TOURS,
): MatcherEvaluation {
  const answeredCount = [answers.stayArea, answers.hasRentalCar, answers.timeWindow].filter(
    Boolean,
  ).length;
  const isComplete = Boolean(
    answers.stayArea && answers.hasRentalCar && answers.timeWindow,
  );
  const stayContextNote = getStayContextNote(answers.stayArea, answers.hasRentalCar);

  if (!isComplete) {
    // Partial preview ordering when 1-2 answers are selected while keeping full list primary
    if (answeredCount > 0 && answers.timeWindow) {
      const scoredPartial = tours.map((tour, idx) => ({
        tour,
        idx,
        ...scoreTourForAnswers(tour, answers),
      }));
      scoredPartial.sort((a, b) => b.score - a.score || a.idx - b.idx);
      return {
        isComplete: false,
        answeredCount,
        topMatches: [],
        remainingTours: scoredPartial.map((s) => s.tour),
        orderedAllTours: scoredPartial.map((s) => s.tour),
        stayContextNote,
      };
    }

    return {
      isComplete: false,
      answeredCount,
      topMatches: [],
      remainingTours: [...tours],
      orderedAllTours: [...tours],
      stayContextNote,
    };
  }

  const scored = tours.map((tour, idx) => ({
    tour,
    idx,
    ...scoreTourForAnswers(tour, answers),
  }));

  scored.sort((a, b) => b.score - a.score || a.idx - b.idx);

  const maxHighlights = answers.timeWindow === "evening" ? 2 : 3;
  const eligible = scored.filter((item) => item.eligibleForTopMatch).slice(0, maxHighlights);

  const topMatches: RankedTourMatch[] = eligible.map((item, i) => ({
    tour: item.tour,
    rank: i + 1,
    score: item.score,
    matchReason: item.reason,
    logisticsCaution: item.caution,
  }));

  const topSlugSet = new Set(topMatches.map((m) => m.tour.slug));
  const remainingTours = scored
    .filter((item) => !topSlugSet.has(item.tour.slug))
    .map((item) => item.tour);

  return {
    isComplete: true,
    answeredCount,
    topMatches,
    remainingTours,
    orderedAllTours: scored.map((item) => item.tour),
    stayContextNote,
  };
}
