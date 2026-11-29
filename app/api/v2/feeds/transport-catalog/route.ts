import { NextRequest, NextResponse } from "next/server";
import {
  projectYaCatalogForStorefront,
  type YaStorefrontId,
} from "@/lib/dcc/transport/yaCanonicalCatalog";

export const runtime = "nodejs";

const VALID_STOREFRONTS = new Set<YaStorefrontId>(["shuttleya", "limousineya", "partybusya"]);

function withFeedHeaders(response: NextResponse, etag?: string): NextResponse {
  response.headers.set("Access-Control-Allow-Origin", "*");
  response.headers.set("Access-Control-Allow-Methods", "GET, OPTIONS");
  response.headers.set("Access-Control-Allow-Headers", "Content-Type, If-None-Match");
  response.headers.set(
    "Cache-Control",
    "public, s-maxage=300, stale-while-revalidate=3600",
  );
  if (etag) {
    response.headers.set("ETag", etag);
  }
  return response;
}

export function OPTIONS() {
  return withFeedHeaders(new NextResponse(null, { status: 204 }));
}

export function GET(request: NextRequest) {
  const searchParams = request.nextUrl.searchParams;
  const rawStorefront = searchParams.get("storefront")?.trim().toLowerCase() || null;

  if (rawStorefront && !VALID_STOREFRONTS.has(rawStorefront as YaStorefrontId)) {
    return withFeedHeaders(
      NextResponse.json(
        {
          error: "invalid_storefront",
          allowed: ["shuttleya", "limousineya", "partybusya"],
        },
        { status: 400 },
      ),
    );
  }

  const snapshot = projectYaCatalogForStorefront({
    storefront: (rawStorefront as YaStorefrontId | null) ?? null,
    corridor: searchParams.get("corridor"),
    operator: searchParams.get("operator"),
    place: searchParams.get("place"),
  });

  const etag = `"${snapshot.content_sha256}"`;
  const ifNoneMatch = request.headers.get("if-none-match")?.trim();
  if (ifNoneMatch && (ifNoneMatch === etag || ifNoneMatch === snapshot.content_sha256)) {
    return withFeedHeaders(new NextResponse(null, { status: 304 }), etag);
  }

  return withFeedHeaders(NextResponse.json(snapshot, { status: 200 }), etag);
}
