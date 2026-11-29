import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";

export type YaStorefrontId = "shuttleya" | "limousineya" | "partybusya";

export interface YaCatalogEvidenceRef {
  source_type:
    | "operator_website"
    | "operator_contract"
    | "operator_dcc_manifest"
    | "operator_agent_contract"
    | "regulatory_registry"
    | "fareharbor_item_api"
    | "fhdn_marketplace_ui"
    | "provider_checkout"
    | "fhdn_csv_export";
  label: string;
  url?: string;
  checked_at: string;
}

export interface YaCatalogClaim<T = unknown> {
  claim_id: string;
  predicate: string;
  value: T;
  display_text?: string;
  scope_note?: string;
  status: "cleared" | "pending" | "contradicted";
  as_of: string;
  expires_at: string;
  reviewer?: string;
  evidence: YaCatalogEvidenceRef[];
}

export interface YaCatalogPlace {
  place_id: string;
  dcc_id: string | null;
  dcc_match_status?: "matched" | "pending";
  name: string;
  short_label: string;
  iata_or_code?: string;
  kind:
    | "airport"
    | "cruise_port"
    | "ski_resort"
    | "venue"
    | "city"
    | "region"
    | "service_region";
  region?: string;
  country_code?: string;
  timezone?: string;
  coordinates?: {
    lat: number;
    lng: number;
    basis?: string;
  };
  aliases?: string[];
}

export interface YaCatalogCorridor {
  corridor_id: string;
  dcc_id: string | null;
  slug: string;
  origin_place_id: string;
  destination_place_id: string;
  bidirectional: boolean;
  category_href?: string;
  headline: string;
  summary: string;
  claims: YaCatalogClaim[];
}

export interface YaCatalogOperator {
  operator_id: string;
  dcc_id: string | null;
  existing_site_dcc_id?: string | null;
  slug: string;
  name: string;
  legal_name?: string | null;
  tagline?: string;
  summary?: string;
  hq_place_id?: string;
  headquarters_address?: string;
  contact?: {
    website_url?: string;
    quote_url?: string;
    phone?: string;
    email?: string;
    facebook_url?: string;
  };
  source_refs: Array<{
    system: "fareharbor" | "direct" | "limoanywhere" | "rezdy" | "square" | "provider";
    company_shortname?: string;
    external_id: string;
  }>;
  claims: YaCatalogClaim[];
}

export interface YaCatalogRoute {
  route_id: string;
  corridor_id?: string;
  dcc_id: string | null;
  slug: string;
  headline?: string;
  summary?: string;
  category_href?: string;
  origin_place_id: string;
  destination_place_id: string;
  bidirectional: boolean;
  service_pattern: "fixed_stops" | "pickup_zone" | "door_to_door" | "request_quote";
  origin_basis?: "published_pair" | "inferred_from_prose";
  verification_status?: "cleared" | "pending";
  claims?: YaCatalogClaim[];
}

export interface YaCatalogOffering {
  offering_id: string;
  dcc_id: string | null;
  operator_id: string;
  slug: string;
  title: string;
  subtitle?: string;
  editorial_note?: string;
  supported_paths?: Array<"airport_p2p" | "hourly_occasions" | "scheduled_corridor" | "event_charter">;
  occasions?: string[];
  vehicle_meta?: Record<string, unknown>;
  selectable_tiers?: Array<{
    tier_id: string;
    label: string;
    vehicle_class: string;
    min_passengers?: number;
    max_passengers: number;
    ada_passengers?: number;
    cabin_type?: "enclosed" | "open_air" | "open_window";
    luggage_note?: string;
  }>;
  media?: Array<{ url: string; caption: string; source_label: string }>;
  source_refs: Array<{
    system: "fareharbor" | "direct" | "limoanywhere" | "rezdy" | "square" | "provider";
    company_shortname?: string;
    external_id: string;
  }>;
  service_coverage: {
    pattern: "fixed_stops" | "pickup_zone" | "door_to_door" | "as_directed_charter";
    primary_region_label?: string;
    place_ids: string[];
    states: string[];
    boundary_note?: string;
  };
  routes: YaCatalogRoute[];
  booking_options: Array<{
    option_id: string;
    method: "fhdn_referral" | "provider_booking_link" | "operator_direct_book" | "direct_quote";
    merchant_authority?: "operator" | "provider";
    provider_name?: string;
    status: "active" | "pending_copy" | "revoked";
    priority: number;
    url: string | null;
    handoff_tested: boolean;
    attribution_verified: boolean;
    preservation_mode?: "verbatim" | "standard";
    csv_regular_link_withheld?: boolean;
    uses_lightframe_overlay?: boolean;
    cutoff_hours?: number;
    phone_fallback?: string;
    email_fallback?: string;
    label: string;
    disclosure: string;
    verified_at: string;
    expires_at: string;
  }>;
  claims: YaCatalogClaim[];
}

export interface YaCatalogSnapshotV1 {
  schema_version: "transport-catalog.v1";
  schema_status: "v1";
  snapshot_id: string;
  published_at: string;
  fresh_until: string;
  hard_max_age_at: string;
  request_time_network_calls: false;
  content_sha256: string;
  places: YaCatalogPlace[];
  corridors?: YaCatalogCorridor[];
  operators: YaCatalogOperator[];
  offerings: YaCatalogOffering[];
}

export interface YaRevocationOverlayV1 {
  schema_version: "transport-catalog-revocations.v1";
  schema_status?: "v1" | "draft";
  overlay_id: string;
  issued_at: string;
  ttl_seconds: number;
  stale_after?: string;
  revocations: Array<{
    target_type: "booking_option" | "offering" | "operator";
    target_id: string;
    revoked_at: string;
    reason: string;
    actor?: string;
  }>;
}

const PLACE_ID_RE = /^plc:[a-z0-9-]+$/;
const CORRIDOR_ID_RE = /^cor:[a-z0-9:-]+$/;
const OPERATOR_ID_RE = /^op:[a-z0-9-]+$/;
const OFFERING_ID_RE = /^off:[a-z0-9-]+:[a-z0-9-]+$/;

const CHAUFFEURED_ONLY_CORRIDOR_IDS = new Set([
  "cor:las-to-strip",
  "cor:hnl-to-waikiki",
  "cor:sfo-to-napa",
  "cor:chicago-loop-to-ord",
  "cor:chicago-loop-to-mdw",
  "cor:ord-to-chicago",
]);

let cachedCatalogMtime = -1;
let cachedCatalogSnapshot: YaCatalogSnapshotV1 | null = null;
let cachedRevocationsMtime = -1;
let cachedRevocationsOverlay: YaRevocationOverlayV1 | null = null;

export function computeYaCatalogSha256(
  snapshot: Pick<YaCatalogSnapshotV1, "places" | "corridors" | "operators" | "offerings">,
): string {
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

export function assertValidYaCatalogSnapshot(snapshot: YaCatalogSnapshotV1): void {
  if (snapshot.schema_version !== "transport-catalog.v1" || snapshot.schema_status !== "v1") {
    throw new Error(`Invalid YA catalog schema version/status: ${snapshot.schema_version}/${snapshot.schema_status}`);
  }
  const placeIds = new Set<string>();
  for (const p of snapshot.places) {
    if (!PLACE_ID_RE.test(p.place_id)) {
      throw new Error(`Invalid place_id: ${p.place_id}`);
    }
    if (p.dcc_id === null && p.dcc_match_status === "matched") {
      throw new Error(`Place ${p.place_id} has dcc_id=null and MUST be dcc_match_status='pending'`);
    }
    if (p.dcc_id !== null && !p.dcc_id.startsWith("dcc:")) {
      throw new Error(`Invalid dcc_id on place ${p.place_id}: ${p.dcc_id}`);
    }
    placeIds.add(p.place_id);
  }

  const corridorIds = new Set<string>();
  for (const c of snapshot.corridors ?? []) {
    if (!CORRIDOR_ID_RE.test(c.corridor_id)) {
      throw new Error(`Invalid corridor_id: ${c.corridor_id}`);
    }
    if (c.dcc_id !== null && !c.dcc_id.startsWith("dcc:")) {
      throw new Error(`Invalid dcc_id on corridor ${c.corridor_id}`);
    }
    if (!placeIds.has(c.origin_place_id) || !placeIds.has(c.destination_place_id)) {
      throw new Error(`Corridor ${c.corridor_id} references unknown place_id`);
    }
    corridorIds.add(c.corridor_id);
  }

  const operatorIds = new Set<string>();
  for (const op of snapshot.operators) {
    if (!OPERATOR_ID_RE.test(op.operator_id)) {
      throw new Error(`Invalid operator_id: ${op.operator_id}`);
    }
    if (op.dcc_id !== null && !op.dcc_id.startsWith("dcc:")) {
      throw new Error(`Invalid dcc_id on operator ${op.operator_id}`);
    }
    if (op.hq_place_id && !placeIds.has(op.hq_place_id)) {
      throw new Error(`Operator ${op.operator_id} references unknown hq_place_id ${op.hq_place_id}`);
    }
    operatorIds.add(op.operator_id);
  }

  for (const off of snapshot.offerings) {
    if (!OFFERING_ID_RE.test(off.offering_id)) {
      throw new Error(`Invalid offering_id: ${off.offering_id}`);
    }
    if (off.dcc_id !== null && !off.dcc_id.startsWith("dcc:")) {
      throw new Error(`Invalid dcc_id on offering ${off.offering_id}`);
    }
    if (!operatorIds.has(off.operator_id)) {
      throw new Error(`Offering ${off.offering_id} references unknown operator_id ${off.operator_id}`);
    }
    for (const pid of off.service_coverage.place_ids) {
      if (!placeIds.has(pid)) {
        throw new Error(`Offering ${off.offering_id} references unknown coverage place_id ${pid}`);
      }
    }
    for (const r of off.routes) {
      if (r.dcc_id !== null && !r.dcc_id.startsWith("dcc:")) {
        throw new Error(`Invalid dcc_id on route ${r.route_id}`);
      }
      if (r.corridor_id && corridorIds.size > 0 && !corridorIds.has(r.corridor_id)) {
        throw new Error(`Route ${r.route_id} references unknown corridor_id ${r.corridor_id}`);
      }
      if (!placeIds.has(r.origin_place_id) || !placeIds.has(r.destination_place_id)) {
        throw new Error(`Route ${r.route_id} references unknown place_id`);
      }
      if (r.origin_basis === "inferred_from_prose" && r.verification_status === "cleared") {
        throw new Error(`Inferred route ${r.route_id} MUST have verification_status='pending'`);
      }
    }
  }

  const actualSha = computeYaCatalogSha256(snapshot);
  if (actualSha !== snapshot.content_sha256) {
    throw new Error(`YA catalog SHA-256 mismatch: expected ${snapshot.content_sha256}, computed ${actualSha}`);
  }
}

export function getCanonicalYaCatalogSnapshot(): YaCatalogSnapshotV1 {
  const filePath = path.join(process.cwd(), "data", "transport", "ya-canonical-catalog.v1.json");
  const stat = fs.statSync(filePath);
  if (cachedCatalogSnapshot && cachedCatalogMtime === stat.mtimeMs) {
    return cachedCatalogSnapshot;
  }
  const parsed = JSON.parse(fs.readFileSync(filePath, "utf8")) as YaCatalogSnapshotV1;
  assertValidYaCatalogSnapshot(parsed);
  cachedCatalogSnapshot = parsed;
  cachedCatalogMtime = stat.mtimeMs;
  return parsed;
}

export function getCanonicalYaRevocationOverlay(nowIso?: string): YaRevocationOverlayV1 {
  const filePath = path.join(process.cwd(), "data", "transport", "ya-revocations.v1.json");
  const stat = fs.statSync(filePath);
  if (!cachedRevocationsOverlay || cachedRevocationsMtime !== stat.mtimeMs) {
    cachedRevocationsOverlay = JSON.parse(fs.readFileSync(filePath, "utf8")) as YaRevocationOverlayV1;
    cachedRevocationsMtime = stat.mtimeMs;
  }
  const base = cachedRevocationsOverlay;
  const nowMs = nowIso ? Date.parse(nowIso) : Date.now();
  const validNowMs = Number.isFinite(nowMs) ? nowMs : Date.now();
  const issuedIso = new Date(validNowMs).toISOString();
  const staleAfterIso = new Date(validNowMs + Math.max(base.ttl_seconds, 60) * 5 * 1000).toISOString();

  return {
    ...base,
    issued_at: issuedIso,
    stale_after: staleAfterIso,
  };
}

export function projectYaCatalogForStorefront(params: {
  storefront?: YaStorefrontId | null;
  corridor?: string | null;
  operator?: string | null;
  place?: string | null;
}): YaCatalogSnapshotV1 {
  const master = getCanonicalYaCatalogSnapshot();
  const hasFilters = Boolean(
    params.storefront || params.corridor || params.operator || params.place,
  );
  if (!hasFilters) {
    return master;
  }

  const targetVertical =
    params.storefront === "shuttleya"
      ? "shuttle"
      : params.storefront === "limousineya"
        ? "limousine"
        : params.storefront === "partybusya"
          ? "party_bus"
          : null;

  const corridorFilter = params.corridor?.trim().toLowerCase() || null;
  const operatorFilter = params.operator?.trim().toLowerCase() || null;
  const placeFilter = params.place?.trim().toLowerCase() || null;

  const matchingPlaceIds = new Set<string>();
  if (placeFilter) {
    for (const p of master.places) {
      if (
        p.place_id.toLowerCase() === placeFilter ||
        p.dcc_id?.toLowerCase() === placeFilter ||
        p.iata_or_code?.toLowerCase() === placeFilter
      ) {
        matchingPlaceIds.add(p.place_id);
      }
    }
  }

  const offerings = master.offerings.filter((off) => {
    if (targetVertical) {
      if (off.operator_id !== "op:tru-limousine") {
        const vert = off.claims.find((c) => c.predicate === "service_vertical");
        if (vert?.value !== targetVertical) return false;
      }
    }
    if (operatorFilter) {
      const op = master.operators.find((o) => o.operator_id === off.operator_id);
      const matchesOp =
        off.operator_id.toLowerCase() === operatorFilter ||
        op?.slug.toLowerCase() === operatorFilter ||
        op?.dcc_id?.toLowerCase() === operatorFilter;
      if (!matchesOp) return false;
    }
    if (corridorFilter) {
      const matchesCorridor = off.routes.some(
        (r) =>
          r.corridor_id?.toLowerCase() === corridorFilter ||
          r.slug.toLowerCase() === corridorFilter ||
          r.dcc_id?.toLowerCase() === corridorFilter,
      );
      if (!matchesCorridor) return false;
    }
    if (placeFilter) {
      const touchesPlace =
        off.service_coverage.place_ids.some((pid) => matchingPlaceIds.has(pid)) ||
        off.routes.some(
          (r) =>
            matchingPlaceIds.has(r.origin_place_id) ||
            matchingPlaceIds.has(r.destination_place_id),
        );
      if (!touchesPlace) return false;
    }
    return true;
  });

  const usedOperatorIds = new Set(offerings.map((o) => o.operator_id));
  const operators = master.operators.filter((op) => usedOperatorIds.has(op.operator_id));

  const usedCorridorIds = new Set<string>();
  for (const off of offerings) {
    for (const r of off.routes) {
      if (r.corridor_id) usedCorridorIds.add(r.corridor_id);
    }
  }

  const corridors = (master.corridors ?? []).filter((c) => {
    if (corridorFilter) {
      return (
        c.corridor_id.toLowerCase() === corridorFilter ||
        c.slug.toLowerCase() === corridorFilter ||
        c.dcc_id?.toLowerCase() === corridorFilter ||
        usedCorridorIds.has(c.corridor_id)
      );
    }
    if (params.storefront === "shuttleya" && !operatorFilter && !placeFilter) {
      return !CHAUFFEURED_ONLY_CORRIDOR_IDS.has(c.corridor_id) || usedCorridorIds.has(c.corridor_id);
    }
    return usedCorridorIds.has(c.corridor_id);
  });

  const usedPlaceIds = new Set<string>();
  for (const op of operators) {
    if (op.hq_place_id) usedPlaceIds.add(op.hq_place_id);
  }
  for (const cor of corridors) {
    usedPlaceIds.add(cor.origin_place_id);
    usedPlaceIds.add(cor.destination_place_id);
  }
  for (const off of offerings) {
    for (const pid of off.service_coverage.place_ids) usedPlaceIds.add(pid);
    for (const r of off.routes) {
      usedPlaceIds.add(r.origin_place_id);
      usedPlaceIds.add(r.destination_place_id);
    }
  }
  if (usedOperatorIds.has("op:tru-limousine")) {
    for (const pid of ["plc:us-nj-linden", "plc:us-nj-ewr", "plc:us-ny-jfk", "plc:us-ny-tri-state"]) {
      usedPlaceIds.add(pid);
    }
  }

  const places = master.places.filter((p) => usedPlaceIds.has(p.place_id));
  const payload =
    corridors.length > 0
      ? { places, corridors, operators, offerings }
      : { places, operators, offerings };
  const contentSha256 = computeYaCatalogSha256(payload);

  const projected: YaCatalogSnapshotV1 = {
    schema_version: "transport-catalog.v1",
    schema_status: "v1",
    snapshot_id: `snap_20261128T140000Z_${contentSha256.slice(0, 12)}`,
    published_at: master.published_at,
    fresh_until: master.fresh_until,
    hard_max_age_at: master.hard_max_age_at,
    request_time_network_calls: false,
    content_sha256: contentSha256,
    ...payload,
  };
  assertValidYaCatalogSnapshot(projected);
  return projected;
}

export function getYaCorridorByIdOrSlug(query?: string | null): YaCatalogCorridor | null {
  if (!query) return null;
  const cleaned = query.trim().toLowerCase();
  if (!cleaned) return null;
  const master = getCanonicalYaCatalogSnapshot();
  return (
    (master.corridors ?? []).find(
      (c) =>
        c.corridor_id.toLowerCase() === cleaned ||
        c.slug.toLowerCase() === cleaned ||
        c.dcc_id?.toLowerCase() === cleaned,
    ) ?? null
  );
}

export function getYaPlaceByIdOrCode(query?: string | null): YaCatalogPlace | null {
  if (!query) return null;
  const cleaned = query.trim().toLowerCase();
  if (!cleaned) return null;
  const master = getCanonicalYaCatalogSnapshot();
  return (
    master.places.find(
      (p) =>
        p.place_id.toLowerCase() === cleaned ||
        p.dcc_id?.toLowerCase() === cleaned ||
        p.iata_or_code?.toLowerCase() === cleaned,
    ) ?? null
  );
}
