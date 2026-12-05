import { NextRequest, NextResponse } from "next/server";
import { appendCorridorEventDurably } from "@/lib/dcc/telemetry/corridorEvents";
import { sanitizeDccTravelerContext } from "@/lib/dcc/travelerContext";
import { buildRiverboatComparisonFunnelReport } from "@/lib/wno/riverboatComparisonFunnel";

const MAX_TEXT = 160;
const CANONICAL_EVENTS = new Set([
  "landing_viewed",
  "product_opened",
  "booking_opened",
  "booking_completed",
  "lead_captured",
]);

function clean(value: unknown, max = MAX_TEXT) {
  return typeof value === "string" ? value.trim().slice(0, max) : undefined;
}

function cleanEmail(value: unknown) {
  const email = clean(value, 254)?.toLowerCase();
  if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return undefined;
  return email;
}

function cleanBoolean(value: unknown) {
  return typeof value === "boolean" ? value : undefined;
}

function cleanNumber(value: unknown) {
  return typeof value === "number" && Number.isFinite(value) ? value : undefined;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function cleanStringArray(value: unknown, maxItems = 12) {
  if (!Array.isArray(value)) return undefined;
  const values = value.map((item) => clean(item, 160)).filter((item): item is string => Boolean(item)).slice(0, maxItems);
  return values.length ? values : undefined;
}

function cleanChooserInput(value: unknown) {
  if (!isRecord(value)) return undefined;
  return {
    planningWindow: clean(value.planningWindow),
    availableTime: clean(value.availableTime),
    transportation: clean(value.transportation),
    groupStyle: clean(value.groupStyle),
    mixedAges: clean(value.mixedAges, 32),
    airboatEligibility: clean(value.airboatEligibility, 80),
    historicalInterest: clean(value.historicalInterest),
  };
}

function cleanRecommendationOutput(value: unknown) {
  if (!isRecord(value)) return undefined;
  return {
    version: cleanNumber(value.version),
    destination: clean(value.destination, 80),
    primaryProduct: clean(value.primaryProduct),
    secondaryProduct: clean(value.secondaryProduct),
    bundleId: clean(value.bundleId, 64),
    bundleProducts: cleanStringArray(value.bundleProducts, 4),
    noFit: cleanBoolean(value.noFit),
    primaryReasons: cleanStringArray(value.primaryReasons, 4),
    primaryCautions: cleanStringArray(value.primaryCautions, 3),
  };
}

function mapEventName(eventName: string) {
  if (CANONICAL_EVENTS.has(eventName)) return eventName;
  if (eventName === "comparison_viewed") return "page_viewed";
  if (eventName === "comparison_boat_selected" || eventName === "boat_selected") return "cta_clicked_primary";
  if (eventName === "provider_confirmed_booking") return "booking_completed";
  if (eventName === "affiliate_outbound_click") return "booking_opened";
  if (eventName === "matcher_complete") return "recommendation_rendered";
  if (eventName === "matcher_start" || eventName === "tour_card_expand") return "cta_clicked_primary";
  if (eventName.includes("booking") || eventName.includes("fareharbor")) return "booking_opened";
  if (eventName.includes("recommendation") && eventName.includes("click")) return "recommendation_clicked";
  if (eventName.includes("bundle") && eventName.includes("click")) return "recommendation_clicked";
  if (eventName.includes("chooser") && eventName.includes("completed")) return "recommendation_rendered";
  if (eventName.includes("bundle") && eventName.includes("shown")) return "recommendation_rendered";
  if (eventName.includes("chooser") || eventName.includes("cta") || eventName.includes("click")) return "cta_clicked_primary";
  return "page_viewed";
}

function withCors(response: NextResponse) {
  response.headers.set("Access-Control-Allow-Origin", "*");
  response.headers.set("Access-Control-Allow-Methods", "GET, POST, OPTIONS");
  response.headers.set("Access-Control-Allow-Headers", "Content-Type, Authorization");
  return response;
}

export async function OPTIONS() {
  return withCors(new NextResponse(null, { status: 204 }));
}

export async function GET(request: NextRequest) {
  try {
    const windowDaysRaw = Number(request.nextUrl.searchParams.get("windowDays") || 28);
    const windowDays = Number.isFinite(windowDaysRaw) && windowDaysRaw > 0 ? Math.min(windowDaysRaw, 90) : 28;
    const report = await buildRiverboatComparisonFunnelReport({ windowDays });
    return withCors(
      NextResponse.json({
        ok: true,
        funnel: report,
      }),
    );
  } catch (err) {
    return withCors(
      NextResponse.json(
        {
          ok: false,
          error: "funnel_report_failed",
          message: err instanceof Error ? err.message : String(err),
        },
        { status: 500 },
      ),
    );
  }
}

export async function POST(request: NextRequest) {
  let body: any;
  try {
    const raw = await request.text();
    if (raw.length > 8000) return withCors(NextResponse.json({ ok: false }, { status: 413 }));
    body = JSON.parse(raw || "{}");
  } catch {
    return withCors(NextResponse.json({ ok: false, error: "invalid_json" }, { status: 400 }));
  }

  const originalEventName = clean(body.eventName, 64);
  if (!originalEventName) {
    return withCors(NextResponse.json({ ok: false, error: "missing_event" }, { status: 400 }));
  }

  const sessionId = clean(body.sessionId, 96);
  if (!sessionId || !sessionId.startsWith("wno_")) {
    return withCors(NextResponse.json({ ok: false, error: "invalid_session" }, { status: 400 }));
  }

  const email = originalEventName === "lead_captured" ? cleanEmail(body.email) : undefined;
  if (originalEventName === "lead_captured" && !email) {
    return withCors(NextResponse.json({ ok: false, error: "invalid_email" }, { status: 400 }));
  }

  try {
    const mappedEventName = mapEventName(originalEventName);
    const isTestSession = Boolean(
      cleanBoolean(body.isTest ?? body.is_test ?? body.test) ||
        sessionId.toLowerCase().startsWith("wno_test_") ||
        sessionId.toLowerCase().startsWith("wno_verify_"),
    );
    const stored = await appendCorridorEventDurably({
      corridor_id: "wno-commerce",
      event_name: mappedEventName as
        | "landing_viewed"
        | "product_opened"
        | "booking_opened"
        | "booking_completed"
        | "lead_captured"
        | "recommendation_clicked"
        | "recommendation_rendered"
        | "cta_clicked_primary"
        | "page_viewed",
      session_id: sessionId,
      source_page: clean(body.sourcePage),
      landing_path: clean(body.landingPath || body.entryPath),
      target_path: clean(body.targetPath),
      clicked_product_slug: clean(body.productSlug),
      route_target: clean(body.operatorId),
      subtype: clean(body.briefType || body.consent, 80),
      metadata: {
        surface: "wno-commerce",
        original_event_name: originalEventName,
        funnel_stage: clean(body.funnelStage || body.funnel_stage, 64),
        comparison_slug: clean(body.comparisonSlug || body.comparison_slug, 120),
        selected_boat: clean(body.selectedBoat || body.selected_boat, 64),
        entry_source: clean(body.entrySource || body.source, 120),
        is_test: isTestSession || undefined,
        test: isTestSession || undefined,
        operator_id: clean(body.operatorId),
        variant_label: clean(body.variantLabel),
        item_id: clean(body.itemId),
        flow_id: clean(body.flowId),
        booking_value_usd: cleanNumber(body.bookingValueUsd ?? body.booking_value_usd),
        commission_amount_usd: cleanNumber(body.commissionAmountUsd ?? body.commission_amount_usd),
        cta_location: clean(body.ctaLocation),
        cta_label: clean(body.ctaLabel),
        signal: clean(body.signal),
        signup_source: clean(body.signupSource),
        consent: clean(body.consent, 80),
        email,
        product_name: clean(body.productName || body.tour_name),
        page_slug: clean(body.page_slug || body.pageSlug, 120),
        tour_name: clean(body.tour_name || body.tourName),
        match_source: clean(body.match_source || body.matchSource, 80),
        partner: clean(body.partner, 64),
        chooser_recommendation: clean(body.chooserRecommendation || body.primary_recommendation),
        recommendation_match: cleanBoolean(body.recommendationMatch ?? body.recommendation_match),
        recommendation_rank: clean(body.recommendationRank || body.recommendation_rank, 32),
        chooser_to_booking_ms: cleanNumber(body.chooserToBookingMs ?? body.chooser_to_booking_ms),
        bundle_id: clean(body.bundleId || body.bundle_id, 64),
        bundle_products: clean(body.bundleProducts || body.bundle_products, 320),
        bundle_position: cleanNumber(body.bundlePosition ?? body.bundle_position),
        planning_window: clean(body.planningWindow || body.planning_window),
        available_time: clean(body.availableTime || body.available_time),
        transportation: clean(body.transportation),
        group_style: clean(body.groupStyle || body.group_style),
        mixed_ages: clean(body.mixedAges || body.mixed_ages, 32),
        airboat_eligibility: clean(body.airboatEligibility || body.airboat_eligibility, 80),
        historical_interest: clean(body.historicalInterest || body.historical_interest),
        live_period: clean(body.livePeriod || body.live_period, 32),
        live_rain_risk: clean(body.liveRainRisk || body.live_rain_risk, 32),
        live_music_signal: cleanBoolean(body.liveMusicSignal ?? body.live_music_signal),
        live_outdoor_friendly: cleanBoolean(body.liveOutdoorFriendly ?? body.live_outdoor_friendly),
        primary_recommendation: clean(body.primaryRecommendation || body.primary_recommendation),
        secondary_recommendation: clean(body.secondaryRecommendation || body.secondary_recommendation),
        no_fit: cleanBoolean(body.noFit ?? body.no_fit),
        dcc_context: sanitizeDccTravelerContext(body.dccContext),
        chooser_input: cleanChooserInput(body.chooserInput),
        recommendation_output: cleanRecommendationOutput(body.recommendationOutput),
      },
    });

    return withCors(NextResponse.json({ ok: stored.ok, isTestSession }));
  } catch (err) {
    console.error("WNO telemetry route error:", err);
    return withCors(
      NextResponse.json(
        { ok: false, error: "storage_failed", message: err instanceof Error ? err.message : String(err) },
        { status: 500 },
      ),
    );
  }
}
