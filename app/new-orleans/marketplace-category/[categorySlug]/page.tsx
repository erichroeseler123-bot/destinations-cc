import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";

import { getSeoPageBySlug } from "../../data/pageMap";
import { getProductById, type LiveProductAdapter } from "../../data/index";
import ExperienceDecisionBlock from "../../components/ExperienceDecisionBlock";
import WnoBreadcrumbs from "../../components/WnoBreadcrumbs";
import VisualEditorialCard from "../../components/VisualEditorialCard";
import { buildSeoMetadata } from "../../lib/buildSeoMetadata";
import GeoDirectAnswerCard from "../../components/GeoDirectAnswerCard";
import { getNolaGeoFact } from "../../data/nolaGeoFacts";
import PortfolioAssuranceBanner from "@/app/components/dcc/PortfolioAssuranceBanner";
import DccConciergeWidget from "@/app/components/dcc/DccConciergeWidget";
import { evaluatePortfolioAssuranceSummary } from "@/lib/dcc/commerce/portfolio";

import {
  STOREFRONT_PRODUCTS,
  getProductPrimaryBookingHref,
  getProductViatorReselectionNote,
} from "../../tours/pageConfig";
import DailyBriefSignup from "../../components/DailyBriefSignup";
import { resolveProductImage } from "../../lib/imageResolver";
import { optimizedHeroImageUrl } from "../../lib/optimizedProductImage";

const CATEGORY_HERO_IMAGES: Record<string, { src: string; alt: string }> = {
  "swamp-tours": {
    src: "/images/portfolio/nola-covered-swamp-boat.webp",
    alt: "Covered swamp tour boat cruising past moss-draped cypress trees on a Louisiana bayou",
  },
  "covered-swamp-boat-tours": {
    src: "/images/portfolio/nola-covered-swamp-boat.webp",
    alt: "Shaded covered pontoon boat gliding across calm Louisiana bayou waters",
  },
  "airboat-tours": {
    src: "/images/portfolio/louisiana-airboat-marsh.webp",
    alt: "Open-air swamp airboat riding through coastal Louisiana marsh channels",
  },
  "plantation-tours": {
    src: "/images/wikimedia/originals/oak-alley-front.jpg",
    alt: "Historic Oak Alley Plantation manor framed by 300-year-old southern live oaks on River Road",
  },
  "riverboat-cruises": {
    src: "/images/travel-markets/new-orleans/steamboat-natchez.jpg",
    alt: "Steamboat Natchez paddlewheeler cruising on the Mississippi River in New Orleans",
  },
  "jazz-music-tours": {
    src: "/images/travel-markets/new-orleans/new-orleans-live-music.jpg",
    alt: "Live New Orleans brass band and jazz musicians performing in New Orleans",
  },
  "food-tours": {
    src: "/images/portfolio/classic-cocktails-nola.webp",
    alt: "Classic French Quarter craft cocktails and culinary pairings in New Orleans",
  },
  "cooking-classes": {
    src: "/images/wikimedia/originals/gumbo-dish.jpg",
    alt: "Traditional New Orleans Creole gumbo prepared in a Louisiana kitchen",
  },
  "ghost-tours": {
    src: "/images/wikimedia/originals/french-quarter-night.jpg",
    alt: "Historic French Quarter street architecture illuminated after dark in New Orleans",
  },
  "cemetery-tours": {
    src: "/images/wikimedia/originals/st-louis-cemetery-1-gates.jpg",
    alt: "Historic above-ground tombs and entrance gates at St. Louis Cemetery No. 1 in New Orleans",
  },
  "night-tours": {
    src: "/images/wikimedia/originals/french-quarter-night.jpg",
    alt: "Evening lights along a historic French Quarter street in New Orleans",
  },
  "garden-district-tours": {
    src: "/images/portfolio/garden-district-mansion.webp",
    alt: "Historic Greek Revival mansion and live oaks along Coliseum Street in the New Orleans Garden District",
  },
  "city-tours": {
    src: "/images/portfolio/royal-street-balconies.webp",
    alt: "Sunlit wrought-iron balconies along Royal Street in the New Orleans French Quarter",
  },
  "city-sightseeing-tours": {
    src: "/images/portfolio/royal-street-balconies.webp",
    alt: "Sunlit wrought-iron balconies along Royal Street in the New Orleans French Quarter",
  },
  "french-quarter-tours": {
    src: "/images/portfolio/royal-street-balconies.webp",
    alt: "Sunlit wrought-iron balconies along Royal Street in the New Orleans French Quarter",
  },
  "walking-tours": {
    src: "/images/portfolio/royal-street-balconies.webp",
    alt: "Sunlit wrought-iron balconies and pedestrian streetscape in the New Orleans French Quarter",
  },
  "walking-city-tours": {
    src: "/images/portfolio/royal-street-balconies.webp",
    alt: "Sunlit wrought-iron balconies and pedestrian streetscape in the New Orleans French Quarter",
  },
  "architecture-tours": {
    src: "/images/portfolio/garden-district-mansion.webp",
    alt: "Historic Greek Revival architecture in the New Orleans Garden District",
  },
};

const CARD_EYEBROWS = [
  "Our first pick",
  "A strong alternative",
  "Worth comparing",
  "Another good fit",
  "Also consider",
];

type CategoryLayout = "scenic" | "nightlife" | "adventure" | "editorial" | "standard";

function categoryLayout(categorySlug: string): CategoryLayout {
  if (categorySlug === "riverboat-cruises") return "scenic";
  if (categorySlug === "jazz-music-tours") return "nightlife";
  if (["swamp-tours", "airboat-tours", "covered-swamp-boat-tours"].includes(categorySlug)) return "adventure";
  if (categorySlug === "garden-district-tours") return "editorial";
  return "standard";
}

function categoryCopy(layout: CategoryLayout) {
  if (layout === "scenic") {
    return {
      optionsEyebrow: "On the Mississippi",
      optionsTitle: "Choose your river moment",
      optionsIntro: "Start with the mood you want on the water: daytime sightseeing, an evening with jazz, brunch, or a shorter scenic cruise.",
      cta: "See river cruises",
    };
  }
  if (layout === "nightlife") {
    return {
      optionsEyebrow: "Tonight in New Orleans",
      optionsTitle: "Pick the kind of night you want",
      optionsIntro: "Treat this like an evening edit, not a catalog. Choose by energy, timing, meal format, and how much of the night you want the experience to own.",
      cta: "See jazz experiences",
    };
  }
  if (layout === "adventure") {
    return {
      optionsEyebrow: "Out beyond the city",
      optionsTitle: "Choose your way into the swamp",
      optionsIntro: "The biggest difference is the ride itself: faster and more adventurous airboats, calmer and shaded covered boats, or a full-day plantation combination. Pick the experience before you pick the departure time.",
      cta: "See swamp options",
    };
  }
  if (layout === "editorial") {
    return {
      optionsEyebrow: "Architecture · streets · stories",
      optionsTitle: "City Sightseeing Featuring the Garden District",
      optionsIntro: "These are comprehensive vehicle-based city sightseeing tours that include the Garden District as part of the route—not dedicated walking-only tours.",
      cta: "See City Coach Tours (Featuring Garden District)",
    };
  }
  return {
    optionsEyebrow: "Curated options",
    optionsTitle: "Where we’d start",
    optionsIntro: "You do not need to sort an operator catalog. Start with the experiences that fit this kind of day, then check the live booking option when you are ready.",
    cta: "See our picks",
  };
}

function cardBadge(categorySlug: string, productSlug: string) {
  if (categorySlug === "garden-district-tours") {
    return "City Tour · Includes Garden District (Not Walking-Only)";
  }
  if (["swamp-tours", "airboat-tours", "covered-swamp-boat-tours"].includes(categorySlug)) {
    if (productSlug.includes("combo")) return "Swamp + Plantation Combo";
    if (productSlug.includes("small-airboat")) return "Small Airboat";
    if (productSlug.includes("large-airboat") || productSlug.includes("airboat")) return "High-Speed Airboat";
    return "Covered Boat · Shaded";
  }
  return undefined;
}

function cardEyebrow(categorySlug: string, index: number, productSlug: string) {
  if (categorySlug === "riverboat-cruises") {
    return [
      "A classic New Orleans night",
      "An easy daytime river plan",
      "A festive Sunday",
      "A shorter scenic cruise",
    ][index] || CARD_EYEBROWS[index % CARD_EYEBROWS.length];
  }

  if (categorySlug === "jazz-music-tours") {
    return ["After dark", "Daytime rhythm", "Sunday session"][index] || CARD_EYEBROWS[index % CARD_EYEBROWS.length];
  }

  if (["swamp-tours", "airboat-tours", "covered-swamp-boat-tours"].includes(categorySlug)) {
    if (productSlug.includes("small-airboat")) return "Intimate Small Airboat · Transport Included";
    if (productSlug.includes("large-airboat")) return "Fast Large Airboat · Transport Included";
    if (productSlug.includes("airboat")) return "High-Speed Airboat · Hotel Pickup Available";
    if (productSlug.includes("swamp-bayou-tour")) return "Covered Swamp Tour · Transport Included";
    if (productSlug.includes("covered")) return "Covered Tour Boat · Hotel Pickup Available";
    if (productSlug.includes("combo")) return "Full-Day Combination · Swamp & Plantation";
    return ["Transportation Included", "Hotel Pickup Options Available"][index % 2];
  }

  if (categorySlug === "garden-district-tours") {
    if (productSlug === "city-cemetery-garden-district-tour") {
      return "City Motorcoach Tour · Includes Garden District";
    }
    if (productSlug === "city-tour-of-new-orleans") {
      return "Minibus City Tour · Includes Garden District";
    }
    return "City Sightseeing · Includes Garden District";
  }

  return CARD_EYEBROWS[index % CARD_EYEBROWS.length];
}

function getCategoryRelatedLinks(categorySlug: string) {
  if (["swamp-tours", "airboat-tours", "covered-swamp-boat-tours"].includes(categorySlug)) {
    return [
      ...(categorySlug !== "covered-swamp-boat-tours"
        ? [{ href: "/covered-swamp-boat-tours", title: "Covered Swamp Boat Tours", desc: "Shaded, all-ages bayou boats with calm sightseeing." }]
        : []),
      { href: "/compare/covered-swamp-boat-vs-airboat", title: "Covered Boat vs Airboat", desc: "Compare shade, noise, speed and family comfort." },
      { href: "/compare/small-vs-large-airboat", title: "Small vs Large Airboat", desc: "6–12 passenger vs 15–27 passenger comparison." },
      { href: "/compare/swamp-tour-with-vs-without-transportation", title: "With Pickup vs Self-Drive", desc: "How pickup affects total excursion duration." },
      { href: "/guides/how-far-are-swamp-tours-from-new-orleans", title: "How Far Are Swamp Tours?", desc: "Drive times, bayou corridors, and transfer distances from downtown." },
      { href: "/guides/best-new-orleans-swamp-tour", title: "Best Swamp Tour Guide", desc: "How to choose the right format for your group." },
      { href: "/guides/best-swamp-tour-with-transportation", title: "Swamp Tours With Transportation", desc: "No-car pickup choices from downtown and French Quarter." },
      { href: "/guides/how-long-does-a-swamp-tour-take", title: "How Long Does It Take?", desc: "Door-to-door timeline breakdowns." },
    ];
  }
  if (categorySlug === "riverboat-cruises" || categorySlug === "jazz-music-tours") {
    return [
      ...(categorySlug !== "jazz-music-tours"
        ? [{ href: "/jazz-music-tours", title: "Jazz & Live Music Tours", desc: "Explore steamboat jazz cruises and New Orleans music experiences." }]
        : []),
      { href: "/guides/jazz-cruise-dinner-or-sightseeing", title: "Dinner vs Sightseeing Jazz Cruise", desc: "Decide whether to add the Creole buffet or book sightseeing-only." },
      { href: "/compare/natchez-vs-city-of-new-orleans-riverboat", title: "NATCHEZ vs Riverboat CITY", desc: "Compare classic steamboat jazz vs modern 75-min sightseeing." },
      { href: "/compare/best-new-orleans-tour-if-you-only-have-3-hours", title: "Tours Under 3 Hours", desc: "Short excursions that fit tight schedules." },
      { href: "/guides/things-to-do-before-a-cruise-new-orleans", title: "Before a Cruise Port Day", desc: "Pre-cruise sightseeing and luggage-friendly ideas." },
      { href: "/guides/things-to-do-after-a-cruise-new-orleans", title: "After a Cruise Day", desc: "Post-cruise ideas before your flight home." },
    ];
  }
  if (categorySlug === "plantation-tours") {
    return [
      { href: "/compare/whitney-vs-oak-alley", title: "Whitney vs Oak Alley", desc: "Slavery-focused history vs classic big house grounds." },
      { href: "/guides/new-orleans-plantation-and-swamp-tour", title: "Plantation & Swamp Combo", desc: "Combine two top Louisiana day trips into one booking." },
      { href: "/compare/best-new-orleans-tour-if-you-only-have-3-hours", title: "Tours Under 3 Hours", desc: "Need a shorter half-day option instead?" },
    ];
  }
  if (categorySlug === "garden-district-tours") {
    return [
      { href: "/walking-tours", title: "French Quarter Walking Tours", desc: "Explore French Quarter cocktail and ghost walks on foot." },
      { href: "/guides/new-orleans-tours-with-minimal-walking", title: "Minimal Walking Tours", desc: "Compare low-walking city and river options." },
      { href: "/compare/best-new-orleans-tour-if-you-only-have-3-hours", title: "Tours Under 3 Hours", desc: "Short city excursions that fit tight schedules." },
      { href: "/guides/first-time-new-orleans-tours", title: "First-Time Visitor Guide", desc: "Core tours and neighborhood orientation." },
    ];
  }
  if (categorySlug === "walking-tours") {
    return [
      { href: "/garden-district-tours", title: "Garden District City Tours", desc: "See St. Charles Ave mansions by air-conditioned coach." },
      { href: "/french-quarter-welcome-stop", title: "French Quarter Welcome Stop", desc: "Central orientation point and local concierge help in the Quarter." },
      { href: "/guides/new-orleans-tours-near-french-quarter", title: "Tours Near French Quarter", desc: "Easy departures within walking distance." },
      { href: "/guides/new-orleans-tours-that-fit-before-dinner", title: "Tours Before Dinner", desc: "Afternoon walking and cocktail options." },
      { href: "/compare/best-new-orleans-tour-if-you-only-have-3-hours", title: "Tours Under 3 Hours", desc: "Short excursions for a quick visit." },
    ];
  }
  return [
    { href: "/guides/first-time-new-orleans-tours", title: "First-Time Visitor Matcher", desc: "Match your hotel, car access, and schedule to verified tours." },
    { href: "/guides/plan-new-orleans-tours", title: "Step-by-Step Tour Planner", desc: "Structure your days around neighborhood and transit timing." },
    { href: "/guides/new-orleans-without-a-car", title: "New Orleans Without a Car", desc: "Walkable French Quarter meeting points and hotel shuttle picks." },
    { href: "/french-quarter-welcome-stop", title: "French Quarter Welcome Stop", desc: "Central French Quarter orientation and departure guidance." },
    { href: "/compare/best-new-orleans-tour-if-you-only-have-3-hours", title: "Tours Under 3 Hours", desc: "Short city, walking, and river options." },
    { href: "/guides/new-orleans-tours-for-families", title: "Family-Friendly Tours", desc: "Best options for kids, strollers, and all ages." },
    { href: "/compare", title: "Tour Comparisons", desc: "Side-by-side decision guides for every tour type." },
  ];
}

function isLiveProduct(product: ReturnType<typeof getProductById>): product is LiveProductAdapter {
  return Boolean(product && product.status === "live");
}

export const dynamic = "force-dynamic";

export default async function CategoryPage({
  params,
  searchParams,
}: {
  params: Promise<{ categorySlug: string }>;
  searchParams?: Promise<Record<string, string | string[] | undefined>>;
}) {
  const resolvedParams = await params;
  const resolvedSearch = searchParams ? await searchParams : {};
  const firstStr = (v: string | string[] | undefined) =>
    Array.isArray(v) ? v[0] : v;
  const defaultFutureDate = new Date(Date.now() + 30 * 86400000)
    .toISOString()
    .slice(0, 10);
  const selectedDate =
    firstStr(resolvedSearch.date) ||
    firstStr(resolvedSearch.arrivalDate) ||
    defaultFutureDate;
  const selectedPartySize =
    firstStr(resolvedSearch.party_size) ||
    firstStr(resolvedSearch.adults) ||
    firstStr(resolvedSearch.travelers) ||
    firstStr(resolvedSearch.passengerCount) ||
    firstStr(resolvedSearch.passengers) ||
    firstStr(resolvedSearch.qty) ||
    "2";

  const record = getSeoPageBySlug(resolvedParams.categorySlug);
  if (!record || record.status === "draft" || record.variant !== "category") {
    notFound();
  }

  const products = record.liveProductIds
    .map((id) => getProductById(id))
    .filter(isLiveProduct)
    .sort((a, b) => {
      const aOperator = STOREFRONT_PRODUCTS.find((p) => p.slug === a.slug)?.operatorName.toLowerCase() || "";
      const bOperator = STOREFRONT_PRODUCTS.find((p) => p.slug === b.slug)?.operatorName.toLowerCase() || "";
      const aIsGrayLine = aOperator.includes("gray line");
      const bIsGrayLine = bOperator.includes("gray line");
      return Number(aIsGrayLine) - Number(bIsGrayLine);
    });
  const swampAssurance = ["swamp-tours", "airboat-tours", "covered-swamp-boat-tours"].includes(
    resolvedParams.categorySlug,
  )
    ? evaluatePortfolioAssuranceSummary({
        engineId: "new-orleans-swamp-tours",
        inputs: {
          portSlug: "new-orleans",
          date: selectedDate,
          partySize: Number.parseInt(selectedPartySize, 10) || 2,
        },
        callerClientId: "portfolio:welcometoneworleanstours.com",
      })
    : null;
  const explicitCategoryHero = CATEGORY_HERO_IMAGES[resolvedParams.categorySlug];
  const fallbackProductResolved = products
    .map((product) => {
      const sourceProduct = STOREFRONT_PRODUCTS.find((p) => p.slug === product.slug);
      return resolveProductImage(sourceProduct || product);
    })
    .find(Boolean);
  const rawHeroSrc =
    explicitCategoryHero?.src ||
    fallbackProductResolved?.src ||
    products.find((product) => product.imageUrl)?.imageUrl ||
    "/images/portfolio/royal-street-balconies.webp";
  const heroImage = optimizedHeroImageUrl(rawHeroSrc);
  const heroAlt =
    explicitCategoryHero?.alt ||
    fallbackProductResolved?.alt ||
    `${record.heroTitle} in New Orleans`;
  const layout = categoryLayout(resolvedParams.categorySlug);
  const copy = categoryCopy(layout);

  const geoFact = getNolaGeoFact(resolvedParams.categorySlug);

  const combinedFaqs = [
    ...(record.faqs || []),
    ...(geoFact?.faqSchema || []).filter(
      (gf) => !(record.faqs || []).some((rf) => rf.question.toLowerCase() === gf.question.toLowerCase())
    ),
  ];

  const faqSchema = combinedFaqs.length > 0 ? {
    "@context": "https://schema.org",
    "@type": "FAQPage",
    mainEntity: combinedFaqs.map((f) => ({
      "@type": "Question",
      name: f.question,
      acceptedAnswer: {
        "@type": "Answer",
        text: f.answer,
      },
    })),
  } : null;

  const openingSection = record.openingAnswer ? (
    <section data-wno-section="opening" className="mx-auto max-w-3xl text-center">
      <p className="font-serif text-xl leading-9 text-[#eadfca] md:text-2xl">{record.openingAnswer}</p>
    </section>
  ) : null;

  const decisionSection = (
    <ExperienceDecisionBlock
      slugs={products.map((product) => product.slug)}
      categoryLabel={record.heroTitle}
    />
  );

  const fitSection = (record.whoItIsFor || record.decisionFactors.length > 0) ? (
    <section data-wno-section="fit" className="mt-12 grid gap-5 md:grid-cols-2">
      {record.whoItIsFor && (
        <div className="border border-[#342b1d] bg-[#12110e] p-6 shadow-[0_18px_55px_rgba(0,0,0,.16)] md:p-8">
          <p className="text-[10px] font-bold uppercase tracking-[0.2em] text-[#c9a86a]">Concierge note</p>
          <h2 className="mt-2 font-serif text-2xl text-[#f3dfb3]">Who this tends to fit</h2>
          <p className="mt-4 leading-7 text-[#b7ad9e]">{record.whoItIsFor}</p>
        </div>
      )}
      {record.decisionFactors.length > 0 && (
        <div className="border border-[#342b1d] bg-[#12110e] p-6 shadow-[0_18px_55px_rgba(0,0,0,.16)] md:p-8">
          <p className="text-[10px] font-bold uppercase tracking-[0.2em] text-[#c9a86a]">What to think about</p>
          <ul className="mt-4 space-y-3 text-sm leading-6 text-[#b7ad9e]">
            {record.decisionFactors.slice(0, 5).map((factor, index) => (
              <li key={index} className="flex gap-3">
                <span className="text-[#c9a86a]">•</span>
                <span>{factor}</span>
              </li>
            ))}
          </ul>
        </div>
      )}
    </section>
  ) : null;

  const isTestParam =
    firstStr(resolvedSearch.isTest) === "true" ||
    firstStr(resolvedSearch.isTest) === "1" ||
    firstStr(resolvedSearch.trafficClass) === "test";
  const gadCampaignIdParam = firstStr(resolvedSearch.gad_campaignid);
  const gadSourceParam = firstStr(resolvedSearch.gad_source);
  const gclidParam = firstStr(resolvedSearch.gclid);
  const gbraidParam = firstStr(resolvedSearch.gbraid);
  const wbraidParam = firstStr(resolvedSearch.wbraid);
  const utmSourceParam = firstStr(resolvedSearch.utm_source);
  const utmMediumParam = firstStr(resolvedSearch.utm_medium);
  const utmCampaignParam = firstStr(resolvedSearch.utm_campaign);
  const hasActualGoogleAdsClick = Boolean(
    gadCampaignIdParam || gadSourceParam || gclidParam || gbraidParam || wbraidParam,
  );
  const rawExplicitSrc = (
    firstStr(resolvedSearch.src) ||
    firstStr(resolvedSearch.source) ||
    ""
  ).trim();
  const nonAdsExplicitSrc =
    rawExplicitSrc && !/^google[-_]?ads/i.test(rawExplicitSrc) ? rawExplicitSrc : "";
  const entrySourceParam =
    (gadCampaignIdParam ? `google-ads-${gadCampaignIdParam}` : "") ||
    (hasActualGoogleAdsClick ? "google-ads" : "") ||
    nonAdsExplicitSrc ||
    utmSourceParam ||
    "";

  const optionsSection = (
    <section id="options" data-wno-section="options" className="mt-16 scroll-mt-24">
      <div data-wno-options-heading className="text-center">
        <p className="text-[10px] font-bold uppercase tracking-[0.2em] text-[#c9a86a]">{copy.optionsEyebrow}</p>
        <h2 className="mt-2 font-serif text-3xl text-[#f3dfb3] md:text-4xl">{copy.optionsTitle}</h2>
        <p className="mx-auto mt-3 max-w-2xl text-sm leading-6 text-[#9d9587]">{copy.optionsIntro}</p>
      </div>

      {["swamp-tours", "airboat-tours", "covered-swamp-boat-tours"].includes(
        resolvedParams.categorySlug,
      ) && (
        <div className="mt-8">
          <DccConciergeWidget
            widgetId="wno-swamp-hotel-pickup-matcher"
            initialDestination="new-orleans"
            initialPropertySlug="hotel-monteleone-nola"
            initialPlacementId="fp-wno-swamp-tours"
            initialSurface="welcometoneworleanstours"
            initialPickupMode="hotel_pickup"
            initialDate={selectedDate}
            initialCategory="Swamp & Bayou"
            isTest={isTestParam}
            theme="dark"
          />
        </div>
      )}

      <form
        method="get"
        action={`/${resolvedParams.categorySlug}`}
        className="mx-auto mt-6 max-w-4xl border border-[#342b1d] bg-[#12110e] p-5 space-y-3"
      >
        {nonAdsExplicitSrc && <input type="hidden" name="src" value={nonAdsExplicitSrc} />}
        {gadCampaignIdParam && <input type="hidden" name="gad_campaignid" value={gadCampaignIdParam} />}
        {gadSourceParam && <input type="hidden" name="gad_source" value={gadSourceParam} />}
        {gclidParam && <input type="hidden" name="gclid" value={gclidParam} />}
        {gbraidParam && <input type="hidden" name="gbraid" value={gbraidParam} />}
        {wbraidParam && <input type="hidden" name="wbraid" value={wbraidParam} />}
        {utmSourceParam && <input type="hidden" name="utm_source" value={utmSourceParam} />}
        {utmMediumParam && <input type="hidden" name="utm_medium" value={utmMediumParam} />}
        {utmCampaignParam && <input type="hidden" name="utm_campaign" value={utmCampaignParam} />}
        {isTestParam && <input type="hidden" name="isTest" value="true" />}
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="text-[10px] font-bold uppercase tracking-[0.2em] text-[#c9a86a]">
            Active Tour Date &amp; Party Size
          </span>
          <span className="text-xs text-[#9d9587]">
            Prefilled from your New Orleans trip context
          </span>
        </div>
        <div className="grid gap-3 sm:grid-cols-3 items-end">
          <div>
            <label
              htmlFor="booking-context-date"
              className="block text-[11px] font-semibold uppercase tracking-wider text-[#eadfca] mb-1"
            >
              Preferred Date
            </label>
            <input
              id="booking-context-date"
              type="date"
              name="date"
              defaultValue={selectedDate}
              className="w-full border border-[#342b1d] bg-[#0b0a09] px-3 py-2 text-xs md:text-sm text-[#f8f1e5]"
            />
          </div>
          <div>
            <label
              htmlFor="booking-context-party-size"
              className="block text-[11px] font-semibold uppercase tracking-wider text-[#eadfca] mb-1"
            >
              Travelers / Party Size
            </label>
            <select
              id="booking-context-party-size"
              name="party_size"
              defaultValue={selectedPartySize}
              className="w-full border border-[#342b1d] bg-[#0b0a09] px-3 py-2 text-xs md:text-sm text-[#f8f1e5]"
            >
              {[1, 2, 3, 4, 5, 6, 8, 10, 12].map((num) => (
                <option key={num} value={String(num)}>
                  {num} {num === 1 ? "Guest" : "Guests"}
                </option>
              ))}
            </select>
          </div>
          <div>
            <button
              type="submit"
              className="w-full bg-[#c9a86a] px-4 py-2 text-xs font-bold uppercase tracking-[0.15em] text-[#17130c] hover:bg-[#f3dfb3]"
            >
              Update Context
            </button>
          </div>
        </div>
      </form>

      {products.length > 0 ? (
        <div data-wno-options-grid className="mt-9 grid gap-6 md:grid-cols-2 xl:grid-cols-3">
          {products.map((product, index) => {
            const sourceProduct = STOREFRONT_PRODUCTS.find((p) => p.slug === product.slug);
            const resolvedImg = resolveProductImage(sourceProduct || product);
            const cardImageUrl = resolvedImg?.src || null;
            const cardImageAlt = resolvedImg?.alt || `${product.title} in New Orleans`;
            const isSwampCategory = [
              "swamp-tours",
              "airboat-tours",
              "covered-swamp-boat-tours",
            ].includes(resolvedParams.categorySlug);
            const dynamicBookingHref = sourceProduct
              ? getProductPrimaryBookingHref(sourceProduct, {
                  date: selectedDate,
                  adults: selectedPartySize,
                  placementId: isSwampCategory ? "fp-wno-swamp-tours" : undefined,
                  src: entrySourceParam || undefined,
                  isTest: isTestParam,
                })
              : undefined;
            // Surfaces note beside CTA when guests need to reselect your date, group size, or tour option on Viator
            const bookingReselectionNote = sourceProduct
              ? getProductViatorReselectionNote(sourceProduct, {
                  date: selectedDate,
                  adults: selectedPartySize,
                })
              : undefined;
            return (
              <VisualEditorialCard
                key={product.id}
                title={product.title}
                slug={product.slug}
                description={product.description}
                imageUrl={cardImageUrl}
                imageAlt={cardImageAlt}
                eyebrow={cardEyebrow(resolvedParams.categorySlug, index, product.slug)}
                badge={cardBadge(resolvedParams.categorySlug, product.slug)}
                operatorName={sourceProduct?.operatorName}
                durationLabel={sourceProduct?.durationLabel}
                pickupSummary={sourceProduct?.pickupSummary || sourceProduct?.transportationSummary}
                inclusions={sourceProduct?.highlights || sourceProduct?.confirmedInclusions}
                priceFrom={sourceProduct?.priceFrom}
                priceUnit={sourceProduct?.priceUnit}
                isFlatRate={sourceProduct?.isFlatRate}
                bookingHref={dynamicBookingHref}
                bookingItemId={sourceProduct?.itemId}
                bookingFlowId={sourceProduct?.flowId}
                companyShortname={sourceProduct?.companyShortname}
                bookingReselectionNote={bookingReselectionNote}
              />
            );
          })}
        </div>
      ) : (
        <div className="mx-auto mt-8 max-w-2xl border border-[#342b1d] bg-[#12110e] p-7 text-center">
          <p className="text-[#aaa193]">
            We do not have a confirmed bookable option in this category yet. Use the chooser and we’ll point you toward the closest current fit.
          </p>
          <Link href="/help-me-choose" className="mt-5 inline-block text-xs font-bold uppercase tracking-[0.15em] text-[#c9a86a]">
            Help Me Choose →
          </Link>
        </div>
      )}
    </section>
  );

  const planningSection = (record.planningConsiderations || record.transportationNotes) ? (
    <section data-wno-section="planning" className="mx-auto mt-14 max-w-3xl border-y border-[#342b1d] py-7 text-sm leading-7 text-[#9d9587]">
      {record.planningConsiderations && <p>{record.planningConsiderations}</p>}
      {record.transportationNotes && <p className="mt-3">{record.transportationNotes}</p>}
    </section>
  ) : null;

  const faqSection = record.faqs && record.faqs.length > 0 ? (
    <section data-wno-section="faq" className="mx-auto mt-14 max-w-3xl">
      <h2 className="text-center font-serif text-3xl text-[#f3dfb3]">A few useful answers</h2>
      <div className="mt-6 space-y-3">
        {record.faqs.map((faq, index) => (
          <details key={index} className="border border-[#342b1d] bg-[#12110e] p-5">
            <summary className="cursor-pointer font-semibold text-[#eadfca]">{faq.question}</summary>
            <p className="mt-3 text-sm leading-6 text-[#aaa193]">{faq.answer}</p>
          </details>
        ))}
      </div>
    </section>
  ) : null;

  const categoryRelatedLinks = getCategoryRelatedLinks(resolvedParams.categorySlug);
  const relatedLinksSection = categoryRelatedLinks.length > 0 ? (
    <section data-wno-section="decision-guides" className="mx-auto mt-16 max-w-4xl border-t border-[#342b1d] pt-12">
      <p className="text-center text-[11px] font-bold uppercase tracking-[0.2em] text-[#e4c985]">
        Related Guides & Comparisons
      </p>
      <h2 className="mt-2 text-center font-serif text-2xl md:text-3xl text-[#f3dfb3]">
        Compare Before You Choose
      </h2>
      <div className="mt-8 grid gap-4 sm:grid-cols-2 md:grid-cols-3">
        {categoryRelatedLinks.map((link) => (
          <Link
            key={link.href}
            href={link.href}
            className="group flex flex-col justify-between rounded-2xl border border-[#d8c39e] !bg-[#fffaf0] p-6 shadow-[0_12px_30px_rgba(72,48,25,.08)] transition hover:-translate-y-0.5 hover:border-[#b67a20] hover:shadow-[0_16px_36px_rgba(72,48,25,.13)]"
          >
            <div>
              <h3 className="font-serif text-lg font-semibold !text-[#2f2118] group-hover:!text-[#8b5300]">
                {link.title}
              </h3>
              <p className="mt-2 text-sm leading-relaxed !text-[#665649]">
                {link.desc}
              </p>
            </div>
            <span className="mt-5 text-xs font-bold uppercase tracking-wider !text-[#9a5a00]">
              Read Guide →
            </span>
          </Link>
        ))}
      </div>
    </section>
  ) : null;

  return (
    <div
      data-wno-category={resolvedParams.categorySlug}
      data-wno-layout={layout}
      className="min-h-screen bg-[#0b0a09] text-[#f8f1e5]"
    >
      {faqSchema && (
        <script
          type="application/ld+json"
          dangerouslySetInnerHTML={{ __html: JSON.stringify(faqSchema) }}
        />
      )}

      <WnoBreadcrumbs
        items={[
          { name: "Home", path: "/" },
          { name: "New Orleans Tours", path: "/tours" },
          { name: record.heroTitle, path: record.publicRoute },
        ]}
      />

      <header className="relative isolate min-h-[430px] overflow-hidden border-b border-[#342b1d] bg-[#11100d] px-6 py-14 text-center md:min-h-[520px] md:py-20">
        {heroImage && (
          <img
            src={heroImage}
            alt={heroAlt}
            width={1600}
            height={900}
            className="absolute inset-x-0 top-0 -z-20 h-[360px] w-full object-cover opacity-55 md:inset-0 md:h-full"
          />
        )}
        <div className="absolute inset-0 -z-10 bg-[linear-gradient(180deg,rgba(7,6,5,.28),rgba(11,10,9,.82)_58%,#0b0a09),radial-gradient(circle_at_50%_22%,rgba(201,168,106,.18),transparent_42%)]" />
        <div className="mx-auto flex min-h-[330px] max-w-4xl flex-col items-center justify-end md:min-h-[400px]">
          <p className="text-[10px] font-bold uppercase tracking-[0.22em] text-[#e4c985]">
            {record.heroEyebrow || "Curated New Orleans experiences"}
          </p>
          <h1 className="mt-4 max-w-4xl font-serif text-4xl leading-[1.02] text-[#fff4dd] drop-shadow-[0_4px_24px_rgba(0,0,0,.55)] md:text-6xl lg:text-7xl">
            {record.heroTitle}
          </h1>
          {record.heroSubtitle && (
            <p className="mx-auto mt-5 max-w-3xl text-base leading-7 text-[#e1d7c7] md:text-lg md:leading-8">
              {record.heroSubtitle}
            </p>
          )}
          <div className="mt-8 flex flex-wrap justify-center gap-3">
            <a
              href="#options"
              className="inline-flex min-h-12 items-center bg-[#c9a86a] px-6 py-3 text-xs font-bold uppercase tracking-[0.15em] text-[#17130c] transition hover:bg-[#f3dfb3]"
            >
              {copy.cta}
            </a>
            <Link
              href="/help-me-choose"
              className="inline-flex min-h-12 items-center border border-[#c9a86a] bg-black/20 px-6 py-3 text-xs font-bold uppercase tracking-[0.15em] text-[#fff0c9] backdrop-blur-sm transition hover:bg-[#c9a86a]/10"
            >
              Help Me Choose
            </Link>
          </div>
        </div>
      </header>

      <main className="mx-auto w-[min(1180px,calc(100%-2rem))] py-12 md:py-16">
        {/* DIRECT ANSWER CARD FOR GOOGLE AI OVERVIEWS */}
        {geoFact && <GeoDirectAnswerCard fact={geoFact} />}

        {swampAssurance && (
          <PortfolioAssuranceBanner
            siteDomain="welcometoneworleanstours.com"
            assurance={swampAssurance}
            handoffActions={[]}
            crossSiteLinks={[
              {
                label: "Compare Swamp Airboats vs Boats on Welcome to the Swamp →",
                href: (() => {
                  const p = new URLSearchParams();
                  p.set("date", selectedDate);
                  p.set("party_size", selectedPartySize);
                  const pickup = firstStr(resolvedSearch.pickup);
                  const boatType = firstStr(resolvedSearch.boat_type);
                  if (pickup) p.set("pickup", pickup);
                  if (boatType) p.set("boat_type", boatType);
                  p.set("source", `wno-${resolvedParams.categorySlug}`);
                  return `https://www.welcometotheswamp.com/tours/airboat-tour?${p.toString()}`;
                })(),
              },
            ]}
          />
        )}

        {layout === "adventure" && decisionSection}
        {openingSection}

        {(layout === "scenic" || layout === "nightlife") && optionsSection}

        {(layout === "adventure" || layout === "editorial" || layout === "nightlife") && fitSection}

        {layout === "standard" && decisionSection}
        {layout === "scenic" && decisionSection}
        {layout === "editorial" && decisionSection}
        {layout === "nightlife" && decisionSection}

        {(layout === "scenic" || layout === "standard") && fitSection}

        {(layout === "standard" || layout === "editorial" || layout === "adventure") && optionsSection}

        {planningSection}
        {relatedLinksSection}
        {faqSection}

        <DailyBriefSignup source="category-page" />

        <div className="mt-14 text-center">
          <Link
            href="/help-me-choose"
            className="inline-flex min-h-12 items-center bg-[#c9a86a] px-7 py-4 text-xs font-bold uppercase tracking-[0.15em] text-[#17130c] transition hover:bg-[#f3dfb3]"
          >
            Not sure? Help Me Choose
          </Link>
        </div>
      </main>
    </div>
  );
}

export async function generateMetadata({ params }: { params: Promise<{ slug?: string; categorySlug?: string; comparisonSlug?: string }> }): Promise<Metadata> {
  const p = await params;
  let slugToLookup = "";
  if (p.categorySlug && p.comparisonSlug) slugToLookup = `${p.categorySlug}/${p.comparisonSlug}`;
  else slugToLookup = p.comparisonSlug || p.slug || p.categorySlug || "";

  const record = getSeoPageBySlug(slugToLookup);
  if (!record) return notFound();
  return buildSeoMetadata(record);
}
