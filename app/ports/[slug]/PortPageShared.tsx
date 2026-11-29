import Link from "next/link";
import { Suspense } from "react";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import ContextualCruiseReturnBanner from "@/app/components/dcc/ContextualCruiseReturnBanner";
import AirportLinksSection from "@/app/components/dcc/AirportLinksSection";
import StationLinksSection from "@/app/components/dcc/StationLinksSection";
import JsonLd from "@/app/components/dcc/JsonLd";
import { getAirportsByPortSlug } from "@/lib/dcc/airports";
import { getStationsByPortSlug } from "@/lib/dcc/stations";
import { getPortBySlug } from "@/lib/dcc/ports";
import PortAuthorityTemplate from "@/app/components/dcc/PortAuthorityTemplate";
import { getPortAuthorityConfig } from "@/src/data/port-authority-config";
import DecisionEngineTemplate from "@/app/components/dcc/DecisionEngineTemplate";
import LivePulseBlock from "@/app/components/dcc/livePulse/LivePulseBlock";
import Next48Button from "@/app/components/dcc/next48/Next48Button";
import ShareWeekendCard from "@/app/components/dcc/share/ShareWeekendCard";
import { getSurface, hasSurfaceEntity } from "@/lib/dcc/surfaces/getSurface";
import { getDecisionEnginePageByPath } from "@/src/data/decision-engine-pages";
import {
  buildBreadcrumbJsonLd,
  buildFaqJsonLd,
  buildPlaceJsonLd,
} from "@/lib/dcc/jsonld";
import LfsTrustStrip from "@/components/LfsTrustStrip";
import DccNetworkStrip from "@/components/DccNetworkStrip";
import { getViatorActionForPlace } from "@/lib/dcc/internal/viatorAction";
import TravelReferenceExperience from "@/app/components/dcc/TravelReferenceExperience";
import DccConciergeWidget from "@/app/components/dcc/DccConciergeWidget";
import StThomasPortDayPlanner from "@/app/components/dcc/StThomasPortDayPlanner";
import WinterPortDayPlanner from "@/app/components/dcc/WinterPortDayPlanner";
import {
  queryDurableTourCatalog,
  resolveEarthOSDestinationNode,
} from "@/lib/dcc/catalog/durableCatalogStore";
import { buildCatalogTourDirectHandoff } from "@/lib/dcc/catalog/matcher";
import { getPublishedTravelReferenceNodeById } from "@/lib/dcc/travelReference";
import { getPublicationManifestEntry } from "@/src/data/publication-manifest";
import PortDayExcursionCatalogSection from "@/app/components/dcc/PortDayExcursionCatalogSection";
import {
  resolveCruisePortExcursionProfile,
  queryPortDayExcursionCatalog,
} from "@/lib/dcc/cruisePortExcursionCatalogEngine";

const BASE_URL = "https://destinationcommandcenter.com";

export function buildPortPageMetadata(slug: string, isLfse = false): Metadata {
  const port = getPortBySlug(slug);
  if (!port) return { title: "Cruise Port" };

  const config = getPortAuthorityConfig(port);
  const pageTitle = config.heroTitle || `${port.name} Cruise Port`;
  const description = config.summary;
  const canonicalPath = `/ports/${port.slug}`;
  const origin = isLfse ? "https://www.lastfrontiershoreexcursions.com" : BASE_URL;
  const manifestEntry = getPublicationManifestEntry(canonicalPath);
  const isIndexable = isLfse ? true : manifestEntry?.indexingState === "index_follow";

  return {
    title: pageTitle,
    description,
    metadataBase: new URL(origin),
    alternates: { canonical: isLfse ? `${origin}${canonicalPath}` : manifestEntry?.canonicalUrl || `${origin}${canonicalPath}` },
    robots: { index: isIndexable, follow: isIndexable },
    applicationName: isLfse ? "Last Frontier Shore Excursions" : "Destination Command Center",
    openGraph: {
      siteName: isLfse ? "Last Frontier Shore Excursions" : "Destination Command Center",
      title: pageTitle,
      description,
      url: canonicalPath,
      type: "website",
      images: [`/api/og?title=${encodeURIComponent(pageTitle)}`],
    },
    twitter: {
      card: "summary_large_image",
      title: pageTitle,
      description,
      images: [`/api/og?title=${encodeURIComponent(pageTitle)}`],
    },
  };
}

export async function renderPortPage(
  slug: string,
  isLfse = false,
  query: {
    shipArrival?: string;
    allAboard?: string;
    viewMode?: string;
    category?: string;
    date?: string;
    port_date?: string;
    partySize?: string;
    party_size?: string;
    ship?: string;
    sailing_date?: string;
  } = {}
) {
  const port = getPortBySlug(slug);
  if (!port) notFound();

  const config = getPortAuthorityConfig(port);
  const nearbyAirports = getAirportsByPortSlug(port.slug);
  const nearbyStations = getStationsByPortSlug(port.slug);

  if (isLfse) {
    const allowedLfseSlugs = new Set(["juneau", "skagway", "ketchikan"]);
    if (!allowedLfseSlugs.has(port.slug)) {
      notFound();
    }

    let tours: any[] = [];
    try {
      const toursRes = await getViatorActionForPlace({
        slug: port.slug,
        name: port.name,
        citySlug: port.slug,
        currency: "USD",
      });
      tours = (toursRes?.products || []).slice(0, 3);
    } catch (e) {
      console.error("Failed to fetch Viator tours for LFSE port page:", e);
    }

    const plainPortName = port.name.replace(/^Port of\s+/i, "");
    const heroImage =
      port.slug === "juneau"
        ? "/images/authority/ports/juneau/hero.webp"
        : port.slug === "skagway"
          ? "/images/authority/ports/skagway/hero.webp"
          : "/images/authority/ports/ketchikan/hero.webp";

    const country = port.country === "US" ? "United States" : port.country || "United States";
    const region = port.area || port.region || "Alaska";

    return (
      <div className="min-h-screen bg-slate-50 text-slate-900 font-sans pb-16">
        <nav className="sticky top-0 z-50 bg-white/95 border-b border-slate-200/80 backdrop-blur-md px-6 py-4 shadow-sm">
          <div className="max-w-5xl mx-auto flex items-center justify-between">
            <Link href="/" className="text-xl font-black tracking-tight text-slate-900 hover:text-sky-600 transition">
              Last Frontier <span className="text-sky-600 font-medium">Shore Excursions</span>
            </Link>
            <div className="flex items-center gap-6 text-sm font-semibold text-slate-600">
              <Link href="/ports" className="hover:text-sky-600 transition">Ports</Link>
              <Link href="/tours" className="hover:text-sky-600 transition">Tours</Link>
            </div>
          </div>
        </nav>

        <header className="bg-slate-900 text-white py-16 px-6 relative overflow-hidden bg-[radial-gradient(circle_at_top_right,rgba(14,165,233,0.15),transparent_50%)]">
          <div className="max-w-5xl mx-auto relative z-10 grid md:grid-cols-12 gap-8 items-center">
            <div className="space-y-6 md:col-span-7">
              <span className="inline-flex rounded-full bg-sky-500/10 border border-sky-400/20 px-3 py-1 text-xs font-bold uppercase tracking-widest text-sky-400">
                {plainPortName} Cruise Port Guide
              </span>
              <h1 className="text-4xl md:text-5xl font-black tracking-tight leading-[1.1]">
                {plainPortName} Shore Excursions for Cruise Passengers
              </h1>
              <p className="text-base md:text-lg text-slate-300 max-w-xl leading-relaxed">
                Compare whale watching, Mendenhall Glacier, helicopter, and wildlife tours that fit your cruise day.
              </p>

              <div className="flex flex-wrap gap-4 pt-2">
                <a href="#excursions" className="bg-sky-600 text-white font-bold px-6 py-3 rounded-2xl hover:bg-sky-500 transition shadow-lg text-sm text-center">
                  Browse {plainPortName} Tours
                </a>
                <a href="#timing" className="bg-white/10 text-white border border-white/20 font-bold px-6 py-3 rounded-2xl hover:bg-white/20 transition text-sm text-center">
                  Check Cruise-Day Timing
                </a>
              </div>

              <div className="space-y-2 pt-2">
                <div className="text-xs text-slate-400 uppercase tracking-wider font-semibold">Excursion Categories:</div>
                <div className="flex flex-wrap gap-2">
                  {[
                    "Whale Watching",
                    "Mendenhall Glacier",
                    "Helicopter Tours",
                    "Wildlife",
                    "Flightseeing",
                  ].map((chip) => (
                    <Link
                      key={chip}
                      href={`/tours?q=${encodeURIComponent(plainPortName + " " + chip)}`}
                      className="bg-white/5 border border-white/10 hover:bg-white/15 text-slate-200 text-xs px-3 py-1.5 rounded-xl transition font-medium"
                    >
                      {chip}
                    </Link>
                  ))}
                </div>
              </div>
            </div>

            <div className="md:col-span-5 hidden md:block">
              <div className="rounded-3xl overflow-hidden border border-white/10 shadow-2xl relative h-64 md:h-80 bg-slate-800">
                <img
                  src={heroImage}
                  alt={`${plainPortName} Cruise Port`}
                  className="w-full h-full object-cover"
                />
                <div className="absolute inset-0 bg-gradient-to-t from-black/50 via-transparent to-transparent"></div>
                <div className="absolute bottom-4 left-4 right-4 text-xs font-bold text-white uppercase tracking-wider">
                  {region} • {country}
                </div>
              </div>
            </div>
          </div>
        </header>

        <main className="max-w-5xl mx-auto px-6 py-12 space-y-12">
          <section id="excursions" className="space-y-6">
            <div className="flex flex-col md:flex-row md:items-end justify-between gap-4">
              <div className="space-y-1">
                <span className="text-xs uppercase tracking-widest font-bold text-sky-600">Viator Excursions</span>
                <h2 className="text-2xl font-black text-slate-900">Bookable {plainPortName} Excursions</h2>
                <p className="text-slate-500 text-sm">Real-time bookable excursions from port with direct exits into Viator checkout.</p>
              </div>
              <Link href={`/tours?q=${encodeURIComponent(plainPortName + " tours")}`} className="text-sky-600 font-bold hover:text-sky-500 transition text-sm flex items-center gap-1">
                Search All {plainPortName} Excursions →
              </Link>
            </div>

            {tours.length > 0 ? (
              <div className="grid gap-6 md:grid-cols-3">
                {tours.map((tour) => {
                  const duration = tour.duration_minutes ? `${(tour.duration_minutes / 60).toFixed(1).replace(".0", "")} hrs` : "Varies";
                  const price = tour.price_from ? `$${tour.price_from}` : "Varies";
                  return (
                    <div key={tour.product_code} className="bg-white border border-slate-200/80 rounded-3xl p-5 flex flex-col justify-between hover:shadow-md transition">
                      <div className="space-y-4">
                        {tour.image_url ? (
                          <img src={tour.image_url} alt={tour.title} className="w-full h-40 object-cover rounded-2xl" />
                        ) : (
                          <div className="w-full h-40 bg-slate-100 rounded-2xl flex items-center justify-center text-slate-400 text-xs">No image</div>
                        )}
                        <h3 className="font-bold text-slate-900 text-base line-clamp-2 leading-snug">{tour.title}</h3>
                      </div>
                      <div className="mt-6 pt-4 border-t border-slate-100 space-y-4">
                        <div className="flex items-center justify-between text-sm text-slate-500">
                          <span>{duration}</span>
                          <span className="font-bold text-slate-900">{price}</span>
                        </div>
                        <a href={tour.url} target="_blank" rel="noopener noreferrer" className="w-full text-center block bg-sky-600 text-white hover:bg-sky-500 transition font-bold py-2.5 rounded-xl text-xs shadow-sm">
                          Book on Viator
                        </a>
                      </div>
                    </div>
                  );
                })}
              </div>
            ) : (
              <div className="bg-white border border-slate-200/80 rounded-3xl p-6 text-center text-slate-500 text-sm">
                No cached excursions found for this port. Browse our full search directory for live availability.
              </div>
            )}
          </section>

          <section id="timing" className="grid gap-8 md:grid-cols-12 items-stretch">
            <div className="bg-white rounded-3xl border border-slate-200/80 p-6 md:p-8 shadow-sm md:col-span-5 space-y-6">
              <div className="space-y-1">
                <span className="text-xs uppercase tracking-widest font-bold text-sky-600 font-sans">Port Snapshot</span>
                <h2 className="text-2xl font-black text-slate-900">Cruise-Day Basics</h2>
              </div>
              <div className="grid gap-4">
                <div className="bg-slate-50 border border-slate-100 rounded-2xl p-4">
                  <div className="text-xs uppercase tracking-wider text-slate-400 font-bold">Country / Region</div>
                  <div className="mt-1 font-bold text-slate-800">{country} • {region}</div>
                </div>
                <div className="bg-slate-50 border border-slate-100 rounded-2xl p-4">
                  <div className="text-xs uppercase tracking-wider text-slate-400 font-bold">Tender or Dock</div>
                  <div className="mt-1 font-bold text-slate-800">{config.tenderDock}</div>
                </div>
                <div className="bg-slate-50 border border-slate-100 rounded-2xl p-4">
                  <div className="text-xs uppercase tracking-wider text-slate-400 font-bold">Common Excursion Length</div>
                  <div className="mt-1 font-bold text-slate-800">{config.excursionLength}</div>
                </div>
                <div className="bg-slate-50 border border-slate-100 rounded-2xl p-4">
                  <div className="text-xs uppercase tracking-wider text-slate-400 font-bold">Best-known Nearby Area</div>
                  <div className="mt-1 font-bold text-slate-800">{config.nearbyTown}</div>
                </div>
              </div>
            </div>

            <div className="bg-white rounded-3xl border border-slate-200/80 p-6 md:p-8 shadow-sm md:col-span-7 space-y-6 flex flex-col justify-between">
              <div className="space-y-6">
                <div className="space-y-1">
                  <span className="text-xs uppercase tracking-widest font-bold text-sky-600">Logistics Guide</span>
                  <h2 className="text-2xl font-black text-slate-900">Plan Your {plainPortName} Port Day</h2>
                  <p className="text-slate-500 text-sm">Quick context for how {plainPortName} usually works on a cruise day before choosing excursions.</p>
                </div>
                {config.tripPlanningSnapshot?.length ? (
                  <div className="space-y-4">
                    {config.tripPlanningSnapshot.map((item) => (
                      <div key={item.label} className="flex gap-4 items-start">
                        <div className="bg-sky-50 text-sky-600 rounded-xl px-3 py-1.5 font-bold text-xs shrink-0 max-w-[120px] text-center truncate">
                          {item.label}
                        </div>
                        <div className="space-y-0.5">
                          <h4 className="font-bold text-slate-900 text-sm">{item.value}</h4>
                        </div>
                      </div>
                    ))}
                  </div>
                ) : null}
              </div>

              <div className="pt-4 border-t border-slate-100 text-xs text-slate-400 font-medium">
                Last Frontier Shore Excursions helps cruise passengers plan port days. When booking, checkout is safely handled directly on Viator.
              </div>
            </div>
          </section>

          <section className="bg-white border border-slate-200/80 rounded-3xl p-6 md:p-8 space-y-6">
            <h3 className="text-lg font-black text-slate-900">Transit & Transfer Planning</h3>
            <p className="text-slate-500 text-xs max-w-2xl leading-relaxed">
              If your cruise starts or ends in {plainPortName}, or you are traveling independently, plan with transit proximity guides.
            </p>
            <div className="grid gap-6 md:grid-cols-2">
              <div>
                <h4 className="text-xs font-bold uppercase tracking-wider text-slate-400 mb-3">Nearby Airports</h4>
                {nearbyAirports.length > 0 ? (
                  <div className="space-y-2">
                    {nearbyAirports.map((airport) => (
                      <Link key={airport.slug} href={`/airports/${airport.slug}`} className="block p-3 rounded-2xl bg-slate-50 hover:bg-sky-50 border border-slate-100 text-xs font-bold text-slate-700 hover:text-sky-700 transition">
                        {airport.name} ({airport.iata}) →
                      </Link>
                    ))}
                  </div>
                ) : (
                  <p className="text-slate-400 text-xs">No nearby airports registered.</p>
                )}
              </div>
              <div>
                <h4 className="text-xs font-bold uppercase tracking-wider text-slate-400 mb-3">Nearby Stations</h4>
                {nearbyStations.length > 0 ? (
                  <div className="space-y-2">
                    {nearbyStations.map((station) => (
                      <Link key={station.slug} href={`/stations/${station.slug}`} className="block p-3 rounded-2xl bg-slate-50 hover:bg-sky-50 border border-slate-100 text-xs font-bold text-slate-700 hover:text-sky-700 transition">
                        {station.name} →
                      </Link>
                    ))}
                  </div>
                ) : (
                  <p className="text-slate-400 text-xs">No nearby stations registered.</p>
                )}
              </div>
            </div>
          </section>
        </main>

        <div className="max-w-5xl mx-auto px-6 pt-8">
          <DccNetworkStrip />
        </div>

        <div className="max-w-5xl mx-auto px-6 pt-4 pb-4">
          <LfsTrustStrip />
        </div>

        <footer className="max-w-5xl mx-auto px-6 pt-4 text-center space-y-3">
          <div className="text-[10px] text-slate-400">
            Verified Network Node: <a href="https://www.destinationcommandcenter.com/network/last-frontier-shore-excursions" target="_blank" rel="noopener noreferrer" className="underline hover:text-sky-600">last-frontier-shore-excursions</a>
          </div>
          <div>
            <Link href="/ports" className="text-xs font-bold text-slate-400 hover:text-sky-600 transition">
              ← Back to Ports Directory
            </Link>
          </div>
        </footer>
      </div>
    );
  }

  const pageTitle = config.heroTitle || `${port.name} Cruise Port`;
  const description = config.summary;
  const origin = isLfse ? "https://www.lastfrontiershoreexcursions.com" : "https://destinationcommandcenter.com";
  const pageUrl = `${origin}/ports/${port.slug}`;
  const region = port.area || port.region || port.country || "Cruise region";
  const country = port.country || "Unknown";
  const entityKey = `port:${port.slug}`;
  const surface =
    hasSurfaceEntity(entityKey) ?
      await getSurface({
        entityKey: entityKey as `port:${string}`,
        modules: ["decision", "livePulse", "next48", "share", "counts", "graph", "media"],
        strict: false,
      })
    : null;
  const decisionPage = surface?.modules.decision?.page || getDecisionEnginePageByPath(`/ports/${port.slug}`);
  const portReferenceNode =
    port.slug === "juneau" || port.slug === "new-orleans"
      ? await getPublishedTravelReferenceNodeById(port.slug)
      : null;
  const earthosDestination =
    resolveEarthOSDestinationNode(port.slug) ||
    resolveEarthOSDestinationNode(port.slug.replace(/-alaska$/, ""));
  const excursionProfile = resolveCruisePortExcursionProfile(port.slug);
  const rawPartySize = query.partySize || query.party_size;
  const initialPartySize = rawPartySize ? Math.max(1, Number(rawPartySize) || 2) : 2;
  const resolvedPortDate = query.date || query.port_date || query.sailing_date;
  const hasScheduleWindow = Boolean(query.shipArrival && query.allAboard);
  const initialViewMode =
    query.viewMode === "shortlist_2h" || query.viewMode === "2h"
      ? "shortlist_2h"
      : query.viewMode === "fits_sailing" || query.viewMode === "fits"
        ? "fits_sailing"
        : query.viewMode === "browse_all"
          ? "browse_all"
          : hasScheduleWindow
            ? "shortlist_2h"
            : "browse_all";
  const initialCatalogData = excursionProfile
    ? await queryPortDayExcursionCatalog({
        portSlug: excursionProfile.portSlug,
        viewMode: initialViewMode,
        category: "all",
        shipArrivalTime: query.shipArrival,
        shipAllAboardTime: query.allAboard,
        sailingDate: resolvedPortDate,
        partySize: initialPartySize,
        ship: query.ship,
        cruiseSailDate: query.sailing_date,
        limit: 12,
        offset: 0,
      }).catch(() => null)
    : null;
  const portLat = port.lat ?? portReferenceNode?.primaryCoordinate.lat;
  const portLng = port.lng ?? port.lon ?? portReferenceNode?.primaryCoordinate.lng;

  return (
    <>
      <JsonLd
        data={{
          "@context": "https://schema.org",
          "@graph": [
            buildPlaceJsonLd({
              path: `/ports/${port.slug}`,
              name: pageTitle,
              description,
              address: {
                locality: port.city || port.name,
                region,
                country,
              },
              geo:
                typeof portLat === "number" && typeof portLng === "number"
                  ? { lat: portLat, lng: portLng }
                  : undefined,
              touristTypes: ["Cruise travelers", "Shore excursion buyers", "Port planners"],
            }),
            buildBreadcrumbJsonLd([
              { name: "Home", item: "/" },
              { name: "Ports", item: "/ports" },
              { name: port.name, item: `/ports/${port.slug}` },
            ]),
            buildFaqJsonLd(config.faq.slice(0, 3)),
          ],
        }}
      />
      <Suspense fallback={null}>
        <div className="mx-auto max-w-6xl px-6 pt-4">
          <ContextualCruiseReturnBanner defaultPortSlug={port.slug} />
        </div>
      </Suspense>
      <PortAuthorityTemplate port={port} config={config} />
      {port.slug === "whittier" ||
      port.slug === "seward" ||
      port.slug === "portmiami" ||
      port.slug === "miami" ||
      port.slug === "seattle" ||
      port.slug === "galveston" ||
      port.slug === "port-everglades" ? (
        <section className="max-w-6xl mx-auto px-6 pt-6">
          <div className="rounded-2xl border border-emerald-500/35 bg-slate-900/90 p-5 shadow-lg">
            <div className="flex flex-wrap items-center justify-between gap-4">
              <div className="max-w-3xl">
                <div className="text-xs font-bold uppercase tracking-wider text-emerald-300">
                  Verified Ground Transfers · ShuttleYa Corridor Comparison
                </div>
                <h2 className="mt-1 text-lg font-bold text-white">
                  {port.slug === "whittier"
                    ? "Compare verified Whittier ↔ Anchorage cruise shuttles and private transfers"
                    : port.slug === "seward"
                      ? "Compare verified Seward ↔ Anchorage cruise shuttles and private transfers"
                      : port.slug === "portmiami" || port.slug === "miami"
                        ? "Compare verified MIA & FLL ↔ PortMiami cruise shuttles and private transfers"
                        : port.slug === "seattle"
                          ? "Compare verified Sea-Tac (SEA) ↔ Pier 66 & Pier 91 cruise transfers"
                          : port.slug === "galveston"
                            ? "Compare verified Houston Hobby (HOU) & Bush (IAH) ↔ Galveston cruise transfers"
                            : "Compare verified FLL ↔ Port Everglades cruise transfers"}
                </h2>
                <p className="mt-1 text-xs sm:text-sm text-slate-300">
                  {port.slug === "whittier"
                    ? "Compare per-seat scheduled cruise motorcoaches against 24/7 private SUVs, Sprinters, and coaches—with terminal dock notes (West Camp Rd vs. Glacier Creek), Anton Anderson Tunnel timing, luggage rules, and direct operator booking handoffs."
                    : port.slug === "seward"
                      ? "Compare scheduled Seward Highway express cruise shuttles against 24/7 private door-to-door transfers to Ted Stevens Anchorage Airport (ANC) and Anchorage hotels, then book directly with the operating carrier."
                      : "Compare verified per-seat shared shuttles and private vehicle transfers side by side by terminal pickup rules, luggage allowance, cancellation policy, and direct operator booking path—never ranked by commission."}
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2.5">
                {port.slug === "whittier" ? (
                  <>
                    <a
                      href="/go/dcc-to-shuttleya?corridor=whittier-to-anchorage&dcc_corridor_id=dcc%3Acorridor%3Awhittier-to-anchorage&dcc_place_id=dcc%3Aport%3Aus-whittier%3A0001&port=whittier&source_page=%2Fports%2Fwhittier"
                      data-dcc-next-step="shuttleya"
                      className="rounded-xl bg-emerald-500 px-4 py-2.5 text-xs font-bold text-slate-950 hover:bg-emerald-400 transition"
                    >
                      Compare Whittier → Anchorage Rides on ShuttleYa →
                    </a>
                    <a
                      href="/go/dcc-to-shuttleya?corridor=anchorage-to-whittier&dcc_corridor_id=dcc%3Acorridor%3Aanchorage-to-whittier&dcc_place_id=dcc%3Aport%3Aus-whittier%3A0001&port=whittier&source_page=%2Fports%2Fwhittier"
                      data-dcc-next-step="shuttleya"
                      className="rounded-xl border border-cyan-500/40 bg-cyan-950/50 px-4 py-2.5 text-xs font-bold text-cyan-200 hover:bg-cyan-900/60 transition"
                    >
                      Anchorage → Whittier Embarkation →
                    </a>
                  </>
                ) : port.slug === "seward" ? (
                  <>
                    <a
                      href="/go/dcc-to-shuttleya?corridor=seward-to-anchorage&dcc_corridor_id=dcc%3Acorridor%3Aseward-to-anchorage&dcc_place_id=dcc%3Aport%3Aus-seward%3A0001&port=seward&source_page=%2Fports%2Fseward"
                      data-dcc-next-step="shuttleya"
                      className="rounded-xl bg-emerald-500 px-4 py-2.5 text-xs font-bold text-slate-950 hover:bg-emerald-400 transition"
                    >
                      Compare Seward → Anchorage Rides on ShuttleYa →
                    </a>
                    <a
                      href="/go/dcc-to-shuttleya?corridor=anchorage-to-seward&dcc_corridor_id=dcc%3Acorridor%3Aanchorage-to-seward&dcc_place_id=dcc%3Aport%3Aus-seward%3A0001&port=seward&source_page=%2Fports%2Fseward"
                      data-dcc-next-step="shuttleya"
                      className="rounded-xl border border-cyan-500/40 bg-cyan-950/50 px-4 py-2.5 text-xs font-bold text-cyan-200 hover:bg-cyan-900/60 transition"
                    >
                      Anchorage → Seward Embarkation →
                    </a>
                  </>
                ) : port.slug === "portmiami" || port.slug === "miami" ? (
                  <>
                    <a
                      href={`/go/dcc-to-shuttleya?corridor=miami-airport-to-portmiami&dcc_corridor_id=dcc%3Acorridor%3Amiami-airport-to-portmiami&dcc_place_id=dcc%3Aport%3Aus-portmiami%3A0001&port=${encodeURIComponent(port.slug)}&source_page=${encodeURIComponent(`/ports/${port.slug}`)}`}
                      data-dcc-next-step="shuttleya"
                      className="rounded-xl bg-emerald-500 px-4 py-2.5 text-xs font-bold text-slate-950 hover:bg-emerald-400 transition"
                    >
                      MIA ↔ PortMiami Transfers on ShuttleYa →
                    </a>
                    <a
                      href={`/go/dcc-to-shuttleya?corridor=fort-lauderdale-airport-to-portmiami&dcc_corridor_id=dcc%3Acorridor%3Afort-lauderdale-airport-to-portmiami&dcc_place_id=dcc%3Aport%3Aus-portmiami%3A0001&port=${encodeURIComponent(port.slug)}&source_page=${encodeURIComponent(`/ports/${port.slug}`)}`}
                      data-dcc-next-step="shuttleya"
                      className="rounded-xl border border-cyan-500/40 bg-cyan-950/50 px-4 py-2.5 text-xs font-bold text-cyan-200 hover:bg-cyan-900/60 transition"
                    >
                      FLL ↔ PortMiami Shuttles →
                    </a>
                  </>
                ) : port.slug === "seattle" ? (
                  <a
                    href="/go/dcc-to-shuttleya?corridor=seattle-airport-to-cruise-port&dcc_corridor_id=dcc%3Acorridor%3Aseattle-airport-to-cruise-port&dcc_place_id=dcc%3Aport%3Aus-seattle%3A0001&port=seattle&source_page=%2Fports%2Fseattle"
                    data-dcc-next-step="shuttleya"
                    className="rounded-xl bg-emerald-500 px-4 py-2.5 text-xs font-bold text-slate-950 hover:bg-emerald-400 transition"
                  >
                    Compare SEA ↔ Seattle Cruise Port on ShuttleYa →
                  </a>
                ) : port.slug === "galveston" ? (
                  <>
                    <a
                      href="/go/dcc-to-shuttleya?corridor=houston-hobby-to-galveston-port&dcc_corridor_id=dcc%3Acorridor%3Ahouston-hobby-to-galveston-port&dcc_place_id=dcc%3Aport%3Aus-galveston%3A0001&port=galveston&source_page=%2Fports%2Fgalveston"
                      data-dcc-next-step="shuttleya"
                      className="rounded-xl bg-emerald-500 px-4 py-2.5 text-xs font-bold text-slate-950 hover:bg-emerald-400 transition"
                    >
                      HOU ↔ Galveston Cruise Transfers →
                    </a>
                    <a
                      href="/go/dcc-to-shuttleya?corridor=houston-iah-to-galveston-port&dcc_corridor_id=dcc%3Acorridor%3Ahouston-iah-to-galveston-port&dcc_place_id=dcc%3Aport%3Aus-galveston%3A0001&port=galveston&source_page=%2Fports%2Fgalveston"
                      data-dcc-next-step="shuttleya"
                      className="rounded-xl border border-cyan-500/40 bg-cyan-950/50 px-4 py-2.5 text-xs font-bold text-cyan-200 hover:bg-cyan-900/60 transition"
                    >
                      IAH ↔ Galveston Transfers →
                    </a>
                  </>
                ) : (
                  <a
                    href="/go/dcc-to-shuttleya?corridor=fort-lauderdale-airport-to-port-everglades&dcc_corridor_id=dcc%3Acorridor%3Afort-lauderdale-airport-to-port-everglades&dcc_place_id=dcc%3Aport%3Aus-port-everglades%3A0001&port=port-everglades&source_page=%2Fports%2Fport-everglades"
                    data-dcc-next-step="shuttleya"
                    className="rounded-xl bg-emerald-500 px-4 py-2.5 text-xs font-bold text-slate-950 hover:bg-emerald-400 transition"
                  >
                    Compare FLL ↔ Port Everglades on ShuttleYa →
                  </a>
                )}
              </div>
            </div>
          </div>
        </section>
      ) : null}
      {port.slug === "honolulu" || port.slug === "san-francisco" || port.slug === "portmiami" || port.slug === "miami" ? (
        <section className="max-w-6xl mx-auto px-6 pt-6">
          <div className="rounded-2xl border border-amber-400/35 bg-slate-900/90 p-5 shadow-lg">
            <div className="flex flex-wrap items-center justify-between gap-4">
              <div className="max-w-3xl">
                <div className="text-xs font-bold uppercase tracking-wider text-amber-300">
                  Chauffeured Port &amp; Airport Vehicles · LimousineYa Comparison
                </div>
                <h2 className="mt-1 text-lg font-bold text-white">
                  Compare luggage-verified Executive Sprinters, SUVs, and stretch limousines for {port.name}
                </h2>
                <p className="mt-1 text-xs sm:text-sm text-slate-300">
                  Traveling with cruise suitcases? Compare forward-facing Mercedes-Benz Executive Sprinters (with dedicated rear luggage bays) against lounge Sprinter Limousines and executive SUVs before booking directly with the licensed operator.
                </p>
              </div>
              <a
                href={`/go/dcc-to-limousineya?port=${encodeURIComponent(port.slug)}&destination=${encodeURIComponent(port.name)}&search_path=airport_p2p&source_page=${encodeURIComponent(`/ports/${port.slug}`)}`}
                data-dcc-next-step="limousineya"
                className="rounded-xl bg-amber-400 px-4 py-2.5 text-xs font-bold text-slate-950 hover:bg-amber-300 transition"
              >
                Compare Chauffeured Vehicles on LimousineYa →
              </a>
            </div>
          </div>
        </section>
      ) : null}
      {excursionProfile ? (
        <div className="max-w-6xl mx-auto px-6 pt-6">
          <PortDayExcursionCatalogSection
            portSlug={excursionProfile.portSlug}
            initialCatalogData={initialCatalogData}
            initialViewMode={initialViewMode}
            initialShipArrivalTime={query.shipArrival}
            initialShipAllAboardTime={query.allAboard}
            initialSailingDate={resolvedPortDate}
            initialPartySize={initialPartySize}
            initialShip={query.ship}
            initialCruiseSailingDate={query.sailing_date}
          />
        </div>
      ) : null}
      {/* Only ports that a registered winter sailing plan really calls at (Grand Cayman is on neither plan). */}
      {port.slug === "nassau" ||
      port.slug === "st-thomas" ||
      port.slug === "cozumel" ||
      port.slug === "roatan" ||
      port.slug === "costa-maya" ? (
        <section className="max-w-6xl mx-auto px-6 pt-6">
          <div className="rounded-2xl border border-cyan-500/35 bg-slate-900/90 p-5 shadow-lg">
            <div className="flex flex-wrap items-center justify-between gap-4">
              <div>
                <div className="text-xs font-bold uppercase tracking-wider text-cyan-300">
                  Winter Excursion Sailing Planner · Driven by Verified Port Calls
                </div>
                <h2 className="mt-1 text-lg font-bold text-white">
                  Planning a full Caribbean sailing stopping at {port.name}?
                </h2>
                <p className="mt-1 text-xs sm:text-sm text-slate-300">
                  {port.slug === "nassau" || port.slug === "st-thomas" ? (
                    <>
                      <strong>{port.name}</strong> is a verified port call on the{" "}
                      <strong>Jan 24, 2027 Independence of the Seas (INDY-2027-01-24)</strong>{" "}
                      Eastern Caribbean sailing (Nassau · San Juan · St. Thomas). Compare
                      live-checked Viator departures with pier transfer math and share one
                      group plan:
                    </>
                  ) : (
                    <>
                      <strong>{port.name}</strong> is a port call on the{" "}
                      <strong>Jan 24, 2027 Symphony of the Seas (WESTERN-2027-01-24)</strong>{" "}
                      Western Caribbean sailing from Galveston (Roatán · Costa Maya · Cozumel).
                      All-aboard times on this plan are estimates to confirm in the ship app.
                      Off-itinerary ports are never mixed into the Eastern Caribbean{" "}
                      <code>INDY-2027-01-24</code> plan.
                    </>
                  )}
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2.5">
                <Link
                  href={
                    port.slug === "nassau" || port.slug === "st-thomas"
                      ? `/cruises/winter-excursion-planner?plan=INDY-2027-01-24`
                      : `/cruises/winter-excursion-planner?plan=WESTERN-2027-01-24`
                  }
                  className="rounded-xl bg-cyan-500 px-4 py-2.5 text-xs font-bold text-slate-950 hover:bg-cyan-400 transition"
                >
                  {port.slug === "nassau" || port.slug === "st-thomas"
                    ? "Open Jan 24 Sailing Plan (INDY-2027-01-24) →"
                    : "Open Jan 24 Western Sailing Plan (WESTERN-2027-01-24) →"}
                </Link>
                <a
                  href="https://cruisepromenade.com/p/INDY-2027-01-24"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="rounded-xl border border-emerald-500/40 bg-emerald-950/50 px-4 py-2.5 text-xs font-bold text-emerald-200 hover:bg-emerald-900/60 transition"
                >
                  View Jan 24 Eastern Plan on Cruise Promenade ↗
                </a>
              </div>
            </div>
          </div>
        </section>
      ) : null}
      {port.slug === "st-thomas" ? <StThomasPortDayPlanner /> : null}
      {port.slug === "nassau" ||
      port.slug === "cozumel" ||
      port.slug === "roatan" ||
      port.slug === "grand-cayman" ? (
        <WinterPortDayPlanner portSlug={port.slug} />
      ) : port.slug === "george-town-grand-cayman" ? (
        <WinterPortDayPlanner portSlug="grand-cayman" />
      ) : null}
      {earthosDestination && port.slug !== "reykjavik" ? (
        <section className="max-w-6xl mx-auto px-6 py-8">
          <DccConciergeWidget
            initialDestination={earthosDestination.destinationSlug}
            initialPropertySlug={port.slug}
            initialSurface="cruisepromenade"
            initialPickupMode="pier_pickup"
            theme="dark"
          />
        </section>
      ) : null}
      {portReferenceNode ? (
        <TravelReferenceExperience node={portReferenceNode} embedded />
      ) : null}
      <section className="max-w-6xl mx-auto px-6 pb-10">
        <AirportLinksSection
          title={`Airports that affect ${port.name} planning`}
          intro={`Use airport pages when the real decision is airport-to-port timing, pre-cruise hotel staging, or transfer risk before embarkation.`}
          airports={nearbyAirports}
        />
        <div className="mt-8">
          <StationLinksSection
            title={`Train and bus stations that affect ${port.name} planning`}
            intro={`Use station pages when the traveler is arriving by rail or bus and the real decision is how to route into ${port.name}, nearby staging, or the cruise-port side of the trip.`}
            stations={nearbyStations}
          />
        </div>
      </section>
      {decisionPage ? (
        <section className="max-w-6xl mx-auto px-6 pb-10">
          <DecisionEngineTemplate page={decisionPage} />
          {port.slug === "juneau" ? (
            <div className="mt-8 space-y-8">
              <LivePulseBlock
                entityType="port"
                entitySlug="juneau"
                title="Juneau Right Now"
                target="entity"
              />
              <ShareWeekendCard
                entityType="port"
                slug="juneau"
                title="Share This Weekend: Juneau"
                subtitle="Port Intelligence Snapshot"
                context="port:juneau"
                fallbackHero="/images/authority/ports/juneau/hero.webp"
                pageUrl={pageUrl}
              />
            </div>
          ) : null}
        </section>
      ) : null}
      <footer className="max-w-6xl mx-auto px-6 pb-14">
        <Link href="/ports" className="text-sm text-zinc-400 hover:text-zinc-200">
          Back to Ports Directory →
        </Link>
      </footer>
      {port.slug === "juneau" ? <Next48Button entityType="port" slug="juneau" /> : null}
    </>
  );
}
