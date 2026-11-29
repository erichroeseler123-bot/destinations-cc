import { NextResponse } from "next/server";
import { getCanonicalYaRevocationOverlay } from "@/lib/dcc/transport/yaCanonicalCatalog";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function withRevocationHeaders(response: NextResponse): NextResponse {
  response.headers.set("Access-Control-Allow-Origin", "*");
  response.headers.set("Access-Control-Allow-Methods", "GET, OPTIONS");
  response.headers.set("Access-Control-Allow-Headers", "Content-Type");
  response.headers.set(
    "Cache-Control",
    "public, s-maxage=30, stale-while-revalidate=60",
  );
  return response;
}

export function OPTIONS() {
  return withRevocationHeaders(new NextResponse(null, { status: 204 }));
}

export function GET() {
  const overlay = getCanonicalYaRevocationOverlay();
  return withRevocationHeaders(NextResponse.json(overlay, { status: 200 }));
}
