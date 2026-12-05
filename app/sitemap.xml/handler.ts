import { RESEARCHED_OPERATORS } from "@/app/new-orleans/data/operatorDirectory";
import { INDEXABLE_SURFACE_PATHS } from "@/src/data/indexable-surface";
import {
  getPublicationManifestEntry,
  listIndexablePublicationEntries,
} from "@/src/data/publication-manifest";
import { headers } from "next/headers";
import { SITE_IDENTITY } from "@/src/data/site-identity";
import { ALL_PRODUCTS, SEO_PAGES } from "@/app/new-orleans/data";
import { COMMERCIAL_CATEGORY_PAGES } from "@/app/new-orleans/data/commercialCategoryPages";
import { ADDITIONAL_COMMERCIAL_CATEGORY_PAGES } from "@/app/new-orleans/data/additionalCommercialCategoryPages";
import { WNO_OPERATOR_ENTITIES } from "@/app/new-orleans/data/operatorRegistry";
import { COMPARISON_OPPORTUNITIES } from "@/app/new-orleans/data/comparisonRegistry";
import { INTENT_SEO_PAGES } from "@/app/new-orleans/data/intentSeoPages";
import { AUDIENCE_INTENT_SEO_PAGES } from "@/app/new-orleans/data/audienceIntentSeoPages";
import { getNewOrleansDirectorySnapshot } from "@/lib/dcc/shared/newOrleansDirectoryData";

export const dynamic = "force-dynamic";
export const WTONOT_ORIGIN = "https://www.welcometoneworleanstours.com";

export const WTONOT_SUPPORT_PATHS = [
  "/contact", "/about", "/how-we-choose", "/faq", "/booking-help", "/privacy", "/terms",
  "/cancellation-policy", "/affiliate-disclosure", "/accessibility",
] as const;

const WTONOT_DECISION_GUIDES = [
  "/guides/oak-alley-vs-whitney-plantation-vs-swamp-tour",
  "/guides/new-orleans-swamp-tour-without-a-car", "/guides/can-kids-ride-airboats-new-orleans",
  "/guides/whitney-plantation-vs-oak-alley-history-focus", "/guides/new-orleans-tours-for-grandparents-and-kids",
  "/guides/new-orleans-tours-limited-mobility", "/guides/best-new-orleans-tours-if-you-arrive-at-noon",
  "/guides/best-new-orleans-tours-for-a-rainy-day", "/guides/best-new-orleans-tours-under-4-or-6-hours",
  "/guides/new-orleans-tours-without-an-all-day-bus-ride", "/guides/new-orleans-tours-near-french-quarter",
  "/guides/best-new-orleans-tours-with-kids-under-6", "/guides/new-orleans-tours-with-minimal-walking",
  "/guides/new-orleans-tours-under-50-dollars", "/guides/new-orleans-tours-that-fit-before-dinner",
] as const;

const WTONOT_HIGH_INTENT_PATHS = [
  "/guides",
  "/guides/plan-new-orleans-tours",
  "/guides/best-new-orleans-swamp-tour",
  "/guides/things-to-do-in-new-orleans-today",
  "/guides/new-orleans-tours-tonight",
  "/guides/4-hours-in-new-orleans",
  "/guides/first-time-new-orleans-tours",
  "/guides/new-orleans-tours-for-families",
  "/guides/best-swamp-tour-with-transportation",
  "/guides/new-orleans-tours-with-transportation",
  "/guides/new-orleans-plantation-and-swamp-tour",
  "/guides/things-to-do-before-a-cruise-new-orleans",
  "/guides/things-to-do-after-a-cruise-new-orleans",
] as const;

const WTONOT_LIVE_CITY_PATHS = [
  "/guides/whats-happening",
  "/guides/tonight",
  "/guides/this-weekend",
  "/guides/where-to-eat",
  "/guides/restaurant-partners",
] as const;

const WTONOT_COMMERCIAL_CATEGORY_PATHS = [
  ...Object.values(COMMERCIAL_CATEGORY_PAGES),
  ...Object.values(ADDITIONAL_COMMERCIAL_CATEGORY_PAGES),
]
  .filter((page) => page.status === "live" && page.isIndexable && page.publicRoute !== "/combo-tours")
  .map((page) => page.publicRoute);

const WTONOT_OPERATOR_PATHS = ["/operators", ...[...WNO_OPERATOR_ENTITIES, ...RESEARCHED_OPERATORS].map((operator) => `/operators/${operator.slug}`)];

export const WTONOT_SUPERSEDED_SEO_PATHS = new Set([
  "/swamp-tours/airboat-vs-covered-boat",
  "/swamp-tours/small-vs-large-airboat",
  "/swamp-tours/pickup-vs-self-drive",
  "/plantation-tours/oak-alley-vs-laura",
]);

// These routes are intentionally not indexable or are known aliases/dead paths.
// Keep them out of the sitemap even if an older registry still surfaces them.
const WTONOT_NON_INDEXABLE_PATHS = new Set([
  "/guides/french-quarter-orientation",
  "/guides/new-orleans-tours-tonight",
  "/guides/restaurant-partners",
  "/guides/tour-catalog",
  "/guides/visitor-rewards",
  "/tours/covered-boat-plantation-combo",
  "/tours/jeanlafitte-swamp-tour-with-hotel-pickup",
  "/tours-for/first-time-visitors",
]);

function xmlEscape(value: string): string { return value.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll('"', "&quot;").replaceAll("'", "&apos;"); }
function toAbsoluteUrl(pathname: string, origin: string = SITE_IDENTITY.siteUrl): string {
  if (pathname === "/" || pathname === "") return origin;
  return `${origin}${pathname.startsWith("/") ? pathname : `/${pathname}`}`;
}

export function listDccSitemapPaths(): string[] {
  return listIndexablePublicationEntries().map((entry) => entry.route);
}

const FALLBACK_NETWORK_LASTMOD = "2026-11-17";

export function resolveDefaultDccSitemapLastmod(): string {
  let latest = FALLBACK_NETWORK_LASTMOD;
  for (const entry of listIndexablePublicationEntries()) {
    if (entry.materialChangeDate && entry.materialChangeDate > latest) {
      latest = entry.materialChangeDate;
    }
  }
  return latest;
}

export function buildDccSitemapXml(
  paths: readonly string[] = listDccSitemapPaths(),
  origin: string = SITE_IDENTITY.siteUrl,
  includeLastmod: boolean = true,
  fallbackLastmod?: string,
): string {
  const defaultLastmod = includeLastmod
    ? fallbackLastmod || resolveDefaultDccSitemapLastmod()
    : null;
  const entries = [...paths]
    .map((pathname) => {
      const manifestEntry =
        origin === SITE_IDENTITY.siteUrl ? getPublicationManifestEntry(pathname) : null;
      return {
        url: toAbsoluteUrl(pathname, origin),
        lastmod: includeLastmod
          ? manifestEntry?.materialChangeDate || defaultLastmod
          : null,
      };
    })
    .sort((a, b) => a.url.localeCompare(b.url));

  return [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">',
    ...entries.map((entry) =>
      entry.lastmod
        ? `  <url><loc>${xmlEscape(entry.url)}</loc><lastmod>${xmlEscape(entry.lastmod)}</lastmod></url>`
        : `  <url><loc>${xmlEscape(entry.url)}</loc></url>`,
    ),
    "</urlset>",
  ].join("\n");
}

export function buildWtonotSitemapPaths() {
  const nolaSnapshot = getNewOrleansDirectorySnapshot();
  const qualifiedAreaPaths = nolaSnapshot.places
    .filter((entry) => entry.gate.indexable && Boolean(entry.gate.publicPath))
    .map((entry) => entry.gate.publicPath!);
  const qualifiedOperatorPaths = nolaSnapshot.operators
    .filter((entry) => entry.gate.indexable && Boolean(entry.gate.publicPath))
    .map((entry) => entry.gate.publicPath!);
  const qualifiedAreaCategoryPaths = nolaSnapshot.areaCategories
    .filter((entry) => entry.gate.indexable && Boolean(entry.gate.publicPath))
    .map((entry) => entry.gate.publicPath!);
  const heldDirectoryPaths = new Set(
    nolaSnapshot.heldRecordsLedger
      .map((entry) => entry.publicPath)
      .filter((p): p is string => Boolean(p)),
  );

  const intentPaths = INTENT_SEO_PAGES.map((page) => `/guides/${page.slug}`);
  const audienceIntentPaths = AUDIENCE_INTENT_SEO_PAGES.map((page) => `/guides/${page.slug}`);
  const wtoPaths = [
    "/",
    "/areas",
    "/tours",
    "/tours/airboat-adventures",
    "/tours/nola-ghost-riders",
    "/compare",
    "/help-me-choose",
    "/french-quarter-welcome-stop",
    ...qualifiedAreaPaths,
    ...qualifiedAreaCategoryPaths,
    ...WTONOT_HIGH_INTENT_PATHS,
    ...WTONOT_LIVE_CITY_PATHS,
    ...WTONOT_COMMERCIAL_CATEGORY_PATHS,
    ...WTONOT_OPERATOR_PATHS,
    ...qualifiedOperatorPaths,
    ...intentPaths,
    ...audienceIntentPaths,
    ...WTONOT_DECISION_GUIDES,
    ...WTONOT_SUPPORT_PATHS,
  ];
  ALL_PRODUCTS.forEach((product: any) => {
    if (product.status === "live" && product.isIndexable) wtoPaths.push(`/tours/${product.slug}`);
  });
  Object.values(SEO_PAGES).forEach((page: any) => {
    if (page.status === "live" && page.isIndexable && !WTONOT_SUPERSEDED_SEO_PATHS.has(page.publicRoute)) {
      wtoPaths.push(page.publicRoute);
    }
  });
  COMPARISON_OPPORTUNITIES.forEach((comparison) => {
    if (comparison.status === "READY_TO_PUBLISH") wtoPaths.push(`/compare/${comparison.slug}`);
  });
  return Array.from(new Set(wtoPaths)).filter(
    (path) => !WTONOT_NON_INDEXABLE_PATHS.has(path) && !heldDirectoryPaths.has(path),
  );
}

export async function GET() {
  const h = await headers();
  const hostHeader = h.get("x-forwarded-host") || h.get("host") || "";
  const host = hostHeader.split(":")[0].toLowerCase();
  const isWtonotHost = host === "welcometoneworleanstours.com" || host === "www.welcometoneworleanstours.com";
  const isSomersetHost = host === "shuttletosomersetamphitheater.com" || host === "www.shuttletosomersetamphitheater.com";
  const isLfseHost = host === "lastfrontiershoreexcursions.com" || host === "www.lastfrontiershoreexcursions.com";
  const isJfdHost = host === "juneauflightdeck.com" || host === "www.juneauflightdeck.com";
  const isDellsHost = host === "welcometothedells.com" || host === "www.welcometothedells.com";

  const sitemapHeaders = {
    "Content-Type": "application/xml; charset=utf-8",
    "Cache-Control": "public, max-age=3600, s-maxage=3600, stale-while-revalidate=86400",
  };

  if (isJfdHost) return new Response(buildDccSitemapXml(["/", "/helicopter"], "https://juneauflightdeck.com", true, "2026-11-18"), { headers: sitemapHeaders });
  if (isDellsHost) return new Response(buildDccSitemapXml(["/"], "https://welcometothedells.com", true, FALLBACK_NETWORK_LASTMOD), { headers: sitemapHeaders });
  if (isLfseHost) return new Response(buildDccSitemapXml(["/", "/tours", "/ports", "/ports/juneau", "/ports/skagway", "/ports/ketchikan"], "https://www.lastfrontiershoreexcursions.com", true, "2026-11-19"), { headers: sitemapHeaders });
  if (isWtonotHost) return new Response(buildDccSitemapXml(buildWtonotSitemapPaths(), WTONOT_ORIGIN, true, FALLBACK_NETWORK_LASTMOD), { headers: sitemapHeaders });
  if (isSomersetHost) {
    const somersetPaths = [
      "/",
      "/somerset-amphitheater-shuttle",
      "/somerset-concert-transportation",
      "/somerset-amphitheater-parking-and-transportation",
    ];
    return new Response(
      buildDccSitemapXml(somersetPaths, "https://www.shuttletosomersetamphitheater.com", true, FALLBACK_NETWORK_LASTMOD),
      { headers: sitemapHeaders },
    );
  }

  const body = buildDccSitemapXml(listDccSitemapPaths());
  return new Response(body, { headers: sitemapHeaders });
}
