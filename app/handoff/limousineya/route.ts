import { NextRequest, NextResponse } from "next/server";
import { decodeSuiteHandoffToken, verifySuiteHandoffToken } from "@/lib/dcc/network/networkHandoff";

export const dynamic = "force-dynamic";

const ALLOWED_DESTINATIONS: Record<string, string> = {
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
  chicago: "/chicago",
  il: "/chicago",
  honolulu: "/ports/honolulu",
  hi: "/ports/honolulu",
  napa: "/ports/san-francisco",
  "san-francisco": "/ports/san-francisco",
  ca: "/ports/san-francisco",
  colorado: "/transportation/colorado",
  co: "/transportation/colorado",
  den: "/airports/denver-international-airport",
  seattle: "/ports/seattle",
  wa: "/ports/seattle",
  sea: "/airports/seattle-tacoma-international-airport",
  "new-orleans": "/new-orleans",
  la: "/new-orleans",
  msy: "/airports/louis-armstrong-new-orleans-international-airport",
  airports: "/airports",
  network: "/network/limousineya",
  default: "/transportation",
};

export function GET(request: NextRequest) {
  const params = request.nextUrl.searchParams;
  const payload = params.get("dcc_handoff");
  const sig = params.get("dcc_sig");

  let decoded = null;
  let sigVerified = false;
  if (payload) {
    try {
      decoded = decodeSuiteHandoffToken(payload);
      sigVerified = verifySuiteHandoffToken(payload, sig);
    } catch {
      decoded = null;
    }
  }

  const key = String(
    decoded?.context?.target ??
      params.get("target") ??
      decoded?.context?.airport ??
      params.get("airport") ??
      decoded?.context?.market ??
      params.get("market") ??
      decoded?.context?.state ??
      params.get("state") ??
      "default",
  )
    .trim()
    .toLowerCase();

  const targetPath = ALLOWED_DESTINATIONS[key] ?? ALLOWED_DESTINATIONS.default;

  console.info(
    JSON.stringify({
      event: "dcc_inbound_limousineya_handoff_received",
      handoff_id: decoded?.handoffId ?? null,
      registry_handoff_id: decoded?.registryHandoffId ?? "dcc:handoff:limousineya-to-dcc",
      source_site_id: decoded?.sourceSiteId ?? "dcc:site:limousineya",
      source_page: decoded?.sourcePage ?? params.get("source_page") ?? null,
      signature_verified: sigVerified,
      target_path: targetPath,
      context: decoded?.context ?? {},
      received_at: new Date().toISOString(),
    }),
  );

  const dest = new URL(targetPath, request.url);
  dest.searchParams.set("handoff_from", "limousineya");
  if (decoded?.handoffId) {
    dest.searchParams.set("handoff_id", decoded.handoffId);
  }

  const response = NextResponse.redirect(dest, 307);
  response.headers.set("X-Robots-Tag", "noindex, nofollow");
  response.headers.set("Cache-Control", "private, no-store");
  return response;
}
