export const dynamicParams = true;
export const revalidate = 3600;

import type { Metadata } from "next";
import { Suspense } from "react";
import Link from "next/link";
import ContextualCruiseReturnBanner from "@/app/components/dcc/ContextualCruiseReturnBanner";
import { getPortBySlug, getPortSlugs } from "@/lib/dcc/ports";
import { getCruisePortReference, getCruisePortViatorSearch } from "@/lib/dcc/cruisePortDirectory";
import {
  buildPortPageMetadata,
  buildSafeBannerSearchParams,
  renderPortPage,
  toScheduledCruisePortCallsOverride,
  type PortPageSearchParams,
} from "@/app/ports/[slug]/PortPageShared";
import { resolveCruisePromenadeSailingContextAsync } from "@/lib/dcc/sharedTripRecheck";

import KahuluiMaalaeaWhaleWatchingPlanner from "@/app/components/dcc/KahuluiMaalaeaWhaleWatchingPlanner";
import PortDayExcursionCatalogSection from "@/app/components/dcc/PortDayExcursionCatalogSection";
import {
  resolveCruisePortExcursionProfile,
  queryPortDayExcursionCatalog,
  type PortDayExcursionViewMode,
  type PortDayExcursionCategoryFilter,
} from "@/lib/dcc/cruisePortExcursionCatalogEngine";

function getReferencePage(slug: string) {
  const reference = getCruisePortReference(slug);
  return reference && !getPortBySlug(slug) ? reference : null;
}

export async function generateStaticParams() {
  return getPortSlugs().map((slug) => ({ slug }));
}

export async function generateMetadata({
  params,
}: {
  params: Promise<{ slug: string }>;
}): Promise<Metadata> {
  const { slug } = await params;
  const reference = getReferencePage(slug);
  if (!reference) return buildPortPageMetadata(slug, false);
  const isKahului = reference.slug === "kahului";
  const isReykjavik = reference.slug === "reykjavik";
  const excursionProfile = resolveCruisePortExcursionProfile(reference.slug);
  return {
    title: isKahului
      ? "Kahului Harbor → Maʻalaea Whale Watching & Cruise Port Guide | Destination Command Center"
      : isReykjavik
        ? "Reykjavík Cruise Port (Skarfabakki & Miðbakki) Shore Excursions & All-Aboard Fit Checker | Destination Command Center"
        : `${reference.name} cruise port | Destination Command Center`,
    description: isKahului
      ? "Kahului Harbor (Maui) cruise port guide and Maʻalaea Harbor whale-watching all-aboard checker: verified PacWhale Ocean Store meeting point (300 Maʻalaea Rd), 45-minute check-in cutoff, 50-minute round-trip transfer, all-aboard schedule fit, and separate seat availability."
      : isReykjavik
        ? "Reykjavík cruise port shore-excursion catalog (Viator destination 905 · 1,576 reconciled tours) with Skarfabakki & Miðbakki pier transfer checks, departure & check-in cutoffs, all-aboard fit verification, and separate live seat availability."
        : `Cruise-line port references and planning links for ${reference.name}.`,
    alternates: { canonical: `/ports/${reference.slug}` },
    robots: { index: Boolean(isKahului || isReykjavik || excursionProfile), follow: true },
  };
}

function readFirstQueryString(
  query: PortPageSearchParams,
  key: string,
): string | undefined {
  const val = query[key];
  const str = Array.isArray(val) ? val[0] : val;
  return typeof str === "string" && str.trim().length > 0 ? str.trim() : undefined;
}

export default async function PortPage({
  params,
  searchParams,
}: {
  params: Promise<{ slug: string }>;
  searchParams?: Promise<PortPageSearchParams>;
}) {
  const { slug } = await params;
  const query: PortPageSearchParams = searchParams ? await searchParams : {};
  const reference = getReferencePage(slug);
  if (!reference) return renderPortPage(slug, false, query);
  const viatorUrl = getCruisePortViatorSearch(reference);
  const isKahului = reference.slug === "kahului";
  const excursionProfile = resolveCruisePortExcursionProfile(reference.slug);
  const rawScenario = readFirstQueryString(query, "scenario");
  const initialScenarioFilter =
    rawScenario === "fits" ||
    rawScenario === "runs_too_late" ||
    rawScenario === "missing_operator_info"
      ? rawScenario
      : "all";

  const { resolution: cpContext, verifiedPortCallsOverride } =
    await resolveCruisePromenadeSailingContextAsync(query, {
      pagePortSlug: reference.slug,
    });
  const scheduledPortCallsOverride = toScheduledCruisePortCallsOverride(
    verifiedPortCallsOverride,
  );

  const rawViewMode = readFirstQueryString(query, "viewMode");
  const explicitViewMode: PortDayExcursionViewMode | null =
    rawViewMode === "shortlist_2h" || rawViewMode === "2h"
      ? "shortlist_2h"
      : rawViewMode === "fits_sailing" || rawViewMode === "fits"
        ? "fits_sailing"
        : rawViewMode === "browse_all"
          ? "browse_all"
          : null;

  const rawCategory = readFirstQueryString(query, "category");
  const initialCategory: PortDayExcursionCategoryFilter =
    rawCategory === "sightseeing" ||
    rawCategory === "wildlife" ||
    rawCategory === "food" ||
    rawCategory === "culture" ||
    rawCategory === "adventure" ||
    rawCategory === "family"
      ? rawCategory
      : "all";

  let effectiveShipArrival: string | undefined;
  let effectiveAllAboard: string | undefined;
  let effectiveShipDeparture: string | undefined;
  let effectivePortDate: string | undefined;
  let effectiveEmbarkationDate: string | undefined;
  let effectiveShip: string | undefined;
  let effectiveShipSlug: string | undefined;
  let effectiveSailingId: string | undefined;
  let effectiveStopId: string | undefined;
  let effectiveAllAboardSource: string | undefined;
  let initialPartySize = 2;
  let initialViewMode: PortDayExcursionViewMode = "browse_all";

  if (cpContext.status === "active") {
    const ctx = cpContext.context;
    effectiveShipArrival = ctx.shipArrivalTime ?? undefined;
    effectiveAllAboard = ctx.allAboardTime ?? undefined;
    effectiveShipDeparture = ctx.shipDepartureTime ?? undefined;
    effectivePortDate = ctx.portDate;
    effectiveEmbarkationDate = ctx.embarkationDate ?? undefined;
    effectiveShip = ctx.shipName;
    effectiveShipSlug = ctx.shipSlug;
    effectiveSailingId = ctx.canonicalSailingId;
    effectiveStopId = ctx.stopId;
    effectiveAllAboardSource = ctx.allAboardSource;
    initialPartySize = ctx.partySize;
    initialViewMode =
      explicitViewMode ??
      (ctx.allAboardSource === "published_sailing_record"
        ? "shortlist_2h"
        : ctx.allAboardTime
          ? "fits_sailing"
          : "browse_all");
  } else if (cpContext.status === "none") {
    effectiveShipArrival = readFirstQueryString(query, "shipArrival");
    effectiveAllAboard = readFirstQueryString(query, "allAboard");
    effectiveShipDeparture = readFirstQueryString(query, "shipDeparture");
    effectivePortDate =
      readFirstQueryString(query, "port_date") ||
      readFirstQueryString(query, "date");
    effectiveEmbarkationDate = readFirstQueryString(query, "sailing_date");
    effectiveShip = readFirstQueryString(query, "ship");
    effectiveShipSlug = effectiveShip;
    effectiveSailingId = readFirstQueryString(query, "sailing");
    effectiveStopId = readFirstQueryString(query, "stop_id");
    const rawPartySize =
      readFirstQueryString(query, "partySize") ||
      readFirstQueryString(query, "party_size");
    initialPartySize = rawPartySize
      ? Math.max(1, Number(rawPartySize) || 2)
      : 2;
    const hasScheduleWindow = Boolean(
      (effectiveShipArrival && effectiveAllAboard) || effectiveSailingId,
    );
    initialViewMode =
      explicitViewMode ?? (hasScheduleWindow ? "shortlist_2h" : "browse_all");
  }

  const initialCatalogData = excursionProfile
    ? await queryPortDayExcursionCatalog({
        portSlug: reference.slug,
        viewMode: initialViewMode,
        category: initialCategory,
        shipArrivalTime: effectiveShipArrival,
        shipAllAboardTime: effectiveAllAboard,
        shipDepartureTime: effectiveShipDeparture,
        sailingDate: effectivePortDate,
        shipSlug: effectiveShipSlug,
        sailingId: effectiveSailingId,
        stopId: effectiveStopId,
        partySize: initialPartySize,
        ship: effectiveShip,
        cruiseSailDate: effectiveEmbarkationDate,
        scheduledPortCallsOverride,
        originatingSite:
          cpContext.status === "active" ? "cruisepromenade.com" : undefined,
        surface:
          cpContext.status === "active" ? "cruisepromenade_port_day" : undefined,
        limit: 12,
        offset: 0,
      }).catch(() => null)
    : null;

  return (
    <main className="mx-auto max-w-6xl space-y-8 px-6 py-14 text-zinc-100">
      <Suspense fallback={null}>
        <ContextualCruiseReturnBanner
          defaultPortSlug={reference.slug}
          initialSearchParams={buildSafeBannerSearchParams(cpContext, query)}
          serverResolution={cpContext}
        />
      </Suspense>
      <Link href="/ports" className="text-sm text-cyan-300">← Browse cruise ports</Link>
      <header className="space-y-3">
        <p className="text-xs uppercase tracking-widest text-cyan-300">Cruise port reference</p>
        <h1 className="text-4xl font-bold">{reference.name}</h1>
        <p className="text-zinc-300">
          {[...new Set([reference.area, reference.country].filter(Boolean))].join(" · ")}
        </p>
        <p className="text-zinc-300">
          Check your sailing for the arrival, terminal or tender landing, and all-aboard time before choosing a shore excursion.
        </p>
      </header>

      {isKahului ? (
        <KahuluiMaalaeaWhaleWatchingPlanner
          contextSurface="kahului_port_page"
          initialScenarioFilter={initialScenarioFilter}
          initialShipArrivalTime={effectiveShipArrival}
          initialShipAllAboardTime={effectiveAllAboard}
          initialShipDepartureTime={effectiveShipDeparture}
        />
      ) : null}

      {excursionProfile ? (
        <PortDayExcursionCatalogSection
          portSlug={reference.slug}
          initialCatalogData={initialCatalogData}
          initialViewMode={initialViewMode}
          initialCategory={initialCategory}
          initialShipArrivalTime={effectiveShipArrival}
          initialShipAllAboardTime={effectiveAllAboard}
          initialShipDepartureTime={effectiveShipDeparture}
          initialSailingDate={effectivePortDate}
          initialShipSlug={effectiveShipSlug}
          initialSailingId={effectiveSailingId}
          initialStopId={effectiveStopId}
          initialAllAboardSource={effectiveAllAboardSource}
          cpContextStatus={cpContext.status}
          initialPartySize={initialPartySize}
          initialShip={effectiveShip}
          initialCruiseSailingDate={effectiveEmbarkationDate}
        />
      ) : null}

      <section className="space-y-3 rounded-2xl border border-white/10 bg-white/5 p-5">
        <h2 className="text-lg font-semibold">Cruise-line port information</h2>
        <ul className="space-y-2 text-sm text-cyan-300">
          {reference.sources.map((source) => (
            <li key={source.url}><a href={source.url}>{source.line}</a></li>
          ))}
        </ul>
      </section>
      <section className="space-y-3">
        <h2 className="text-lg font-semibold">Plan the port day</h2>
        <a href={`/go/dcc-to-cruise-promenade?port=${reference.slug}`} className="block text-cyan-300">
          Open Cruise Promenade
        </a>
        {viatorUrl ? (
          <>
            <a href={viatorUrl} rel="sponsored nofollow" className="block text-cyan-300">Browse shore excursions on Viator</a>
            <p className="text-sm text-zinc-400">
              Marketplace search. Confirm the departure, pickup, return time, and availability for your sailing. DCC may earn a commission.
            </p>
          </>
        ) : null}
      </section>
    </main>
  );
}

