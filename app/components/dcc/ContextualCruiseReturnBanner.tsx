"use client";

import { useEffect, useState } from "react";
import type { PortClockRecord } from "@/lib/dcc/cruise/portClockLedger";
import {
  buildCruisePromenadeStopChoiceHref,
  resolveCruisePromenadeSailingContext,
  type CruisePromenadeSailingContextResolution,
  type QueryParamBag,
} from "@/lib/dcc/sharedTripRecheck";
import {
  getOrCreateJourneyId,
  isQaTestMode,
  trackNetworkEvent,
} from "@/lib/dcc/telemetry/clientNetworkEvents";

const SAFE_SHARE_CODE_RE = /^[a-zA-Z0-9_-]{6,32}$/;
const SAFE_JOURNEY_ID_RE = /^[a-zA-Z0-9_-]{8,64}$/;
const SAFE_STAGE_RE = /^[a-zA-Z0-9_-]{1,48}$/;
const SAFE_SLUG_RE = /^[a-z0-9-]{1,64}$/;
const EMAIL_RE = /[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi;
const SAFE_CP_PREVIEW_ORIGIN_RE = /^https:\/\/cruisepromenade(?:-[a-z0-9-]+)?\.vercel\.app$/i;
const SAFE_RC_PREVIEW_ORIGIN_RE = /^https:\/\/roll-call(?:-usa)?(?:-[a-z0-9-]+)?\.vercel\.app$/i;
const CYOA_DISCOVERY_STAGES = new Set(["dreaming", "comparing", "deciding"]);

export interface ContextualCruiseReturnStopChoice {
  stopId: string;
  dayNumber: number;
  portDate: string;
  arrivalTime: string | null;
  departureTime: string | null;
  label: string;
  href: string;
}

export interface ContextualCruiseReturnBannerModel {
  source: "cruisepromenade" | "rollcallusa";
  href: string;
  label: string;
  eyebrow: string;
  sublabel: string;
  contextStatus?: "active" | "ambiguous_stop" | "unavailable" | "legacy";
  contextReason?: string | null;
  notice?: string | null;
  sailingId?: string | null;
  shipName?: string | null;
  embarkationDate?: string | null;
  portDate?: string | null;
  stopId?: string | null;
  shipArrivalTime?: string | null;
  shipDepartureTime?: string | null;
  allAboardTime?: string | null;
  stopChoices?: ContextualCruiseReturnStopChoice[];
}

function readParam(raw: QueryParamBag, key: string): string | null {
  if (raw instanceof URLSearchParams) {
    return raw.get(key);
  }
  const val = raw[key];
  if (Array.isArray(val)) return typeof val[0] === "string" ? val[0] : null;
  return typeof val === "string" ? val : null;
}

function cleanText(raw: string | null | undefined, maxLen = 80): string | null {
  if (!raw) return null;
  const cleaned = raw
    .replace(EMAIL_RE, "")
    .replace(/\bdcc_ctx_[a-z0-9_-]+/gi, "")
    .trim()
    .slice(0, maxLen);
  return cleaned || null;
}

export function resolveContextualCruiseReturnBanner(
  rawParams: QueryParamBag,
  options?: {
    fallbackJourneyId?: string | null;
    fallbackPortSlug?: string | null;
    currentPathname?: string | null;
    qaTest?: boolean;
    scheduledPortCallsOverride?: ReadonlyArray<PortClockRecord & { stopId?: string }>;
    preResolvedCpContext?: CruisePromenadeSailingContextResolution | null;
  },
): ContextualCruiseReturnBannerModel | null {
  const rawSource = cleanText(
    readParam(rawParams, "source") ||
      readParam(rawParams, "utm_source") ||
      readParam(rawParams, "from"),
    40,
  )?.toLowerCase();

  if (rawSource !== "cruisepromenade" && rawSource !== "rollcallusa") {
    return null;
  }

  const rawJourney = cleanText(
    readParam(rawParams, "journey_id") ||
      readParam(rawParams, "journeyId") ||
      options?.fallbackJourneyId,
    64,
  );
  const journeyId =
    rawJourney && SAFE_JOURNEY_ID_RE.test(rawJourney) && !rawJourney.startsWith("dcc_ctx_")
      ? rawJourney
      : null;

  const rawPort = cleanText(
    readParam(rawParams, "port") || options?.fallbackPortSlug,
    64,
  )?.toLowerCase();
  const port = rawPort && SAFE_SLUG_RE.test(rawPort) ? rawPort : null;

  const rawStage = cleanText(readParam(rawParams, "stage"), 48);
  const stage = rawStage && SAFE_STAGE_RE.test(rawStage) ? rawStage : null;

  const rawShareCode = cleanText(
    readParam(rawParams, "shareCode") || readParam(rawParams, "share_code"),
    32,
  );
  const shareCode =
    rawShareCode &&
    SAFE_SHARE_CODE_RE.test(rawShareCode) &&
    !rawShareCode.startsWith("dcc_ctx_")
      ? rawShareCode
      : null;

  const qaTest =
    options?.qaTest === true ||
    readParam(rawParams, "qa_test") === "1" ||
    readParam(rawParams, "is_test") === "1";

  const rawReturnOrigin = cleanText(readParam(rawParams, "return_origin"), 120)?.replace(
    /\/+$/,
    "",
  );

  // Strictly read embarkation date ONLY from sailDate / sailing_date — NEVER from port_date or date.
  const rawEmbarkOnly = cleanText(
    readParam(rawParams, "sailing_date") ||
      readParam(rawParams, "sailDate") ||
      readParam(rawParams, "sailingDate"),
    16,
  );
  const embarkationDateParam =
    rawEmbarkOnly && /^\d{4}-\d{2}-\d{2}$/.test(rawEmbarkOnly) ? rawEmbarkOnly : null;

  const rawPortCallDateOnly = cleanText(
    readParam(rawParams, "port_date") ||
      readParam(rawParams, "portDate") ||
      readParam(rawParams, "date"),
    16,
  );
  const portCallDateParam =
    rawPortCallDateOnly && /^\d{4}-\d{2}-\d{2}$/.test(rawPortCallDateOnly)
      ? rawPortCallDateOnly
      : null;

  if (rawSource === "cruisepromenade") {
    const cpOrigin =
      rawReturnOrigin && SAFE_CP_PREVIEW_ORIGIN_RE.test(rawReturnOrigin)
        ? rawReturnOrigin
        : "https://cruisepromenade.com";

    const hasExplicitSailingParam = Boolean(
      cleanText(
        readParam(rawParams, "sailing") ||
          readParam(rawParams, "sailingId") ||
          readParam(rawParams, "sailing_id"),
        120,
      ),
    );
    const hasPortStopTimingParams = Boolean(
      options?.fallbackPortSlug ||
        options?.preResolvedCpContext ||
        hasExplicitSailingParam ||
        portCallDateParam ||
        readParam(rawParams, "stop_id") ||
        readParam(rawParams, "stopId") ||
        readParam(rawParams, "shipArrival") ||
        readParam(rawParams, "shipDeparture") ||
        readParam(rawParams, "allAboard"),
    );

    // Pure CYOA pre-sailing discovery or shareCode-only board return (non-port-page context)
    if (!hasPortStopTimingParams) {
      const ship = cleanText(readParam(rawParams, "ship"), 80);
      if (shareCode) {
        const groupUrl = new URL(`${cpOrigin}/p/${encodeURIComponent(shareCode)}`);
        if (journeyId) groupUrl.searchParams.set("journey_id", journeyId);
        if (qaTest) groupUrl.searchParams.set("qa_test", "1");
        return {
          source: "cruisepromenade",
          href: groupUrl.toString(),
          eyebrow: "Connected Cruise Journey · Cruise Promenade",
          label: `← Return to your Cruise Promenade Group Board (${shareCode})`,
          sublabel:
            [
              stage ? `Stage: ${stage.replace(/[_-]/g, " ")}` : null,
              port ? `Port: ${port}` : null,
            ]
              .filter(Boolean)
              .join(" · ") ||
            "Your active journey context is preserved across DCC & Cruise Promenade.",
          contextStatus: "legacy",
        };
      }

      if (stage && CYOA_DISCOVERY_STAGES.has(stage.toLowerCase())) {
        const cyoaUrl = new URL(`${cpOrigin}/journey`);
        cyoaUrl.searchParams.set("stage", stage);
        if (port) cyoaUrl.searchParams.set("port", port);
        if (ship) cyoaUrl.searchParams.set("ship", ship);
        if (embarkationDateParam) cyoaUrl.searchParams.set("sailDate", embarkationDateParam);
        if (journeyId) cyoaUrl.searchParams.set("journey_id", journeyId);
        if (qaTest) cyoaUrl.searchParams.set("qa_test", "1");
        return {
          source: "cruisepromenade",
          href: cyoaUrl.toString(),
          eyebrow: "Connected Cruise Journey · Cruise Promenade",
          label: "← Return to your Cruise Promenade Journey / Group Board",
          sublabel:
            [
              `Stage: ${stage.replace(/[_-]/g, " ")}`,
              ship ? `Ship: ${ship}` : null,
              port ? `Port: ${port}` : null,
              embarkationDateParam ? `Embarkation: ${embarkationDateParam}` : null,
            ]
              .filter(Boolean)
              .join(" · ") ||
            "Your active journey context is preserved across DCC & Cruise Promenade.",
          contextStatus: "legacy",
          shipName: ship,
          embarkationDate: embarkationDateParam,
        };
      }
    }

    const resolution =
      options?.preResolvedCpContext ??
      resolveCruisePromenadeSailingContext(rawParams, {
        pagePortSlug: options?.fallbackPortSlug,
        scheduledPortCallsOverride: options?.scheduledPortCallsOverride,
      });

    const targetUrl = shareCode
      ? new URL(`${cpOrigin}/p/${encodeURIComponent(shareCode)}`)
      : new URL(`${cpOrigin}/journey`);

    if (resolution.status === "active") {
      const ctx = resolution.context;
      if (!shareCode) {
        if (ctx.stage) targetUrl.searchParams.set("stage", ctx.stage);
        targetUrl.searchParams.set("sailing", ctx.canonicalSailingId);
        targetUrl.searchParams.set("ship", ctx.shipName);
        if (ctx.embarkationDate) {
          targetUrl.searchParams.set("sailDate", ctx.embarkationDate);
          targetUrl.searchParams.set("sailing_date", ctx.embarkationDate);
        }
        targetUrl.searchParams.set("port", ctx.portSlug);
        targetUrl.searchParams.set("port_date", ctx.portDate);
        targetUrl.searchParams.set("stop_id", ctx.stopId);
        if (ctx.shipArrivalTime) targetUrl.searchParams.set("shipArrival", ctx.shipArrivalTime);
        if (ctx.shipDepartureTime) {
          targetUrl.searchParams.set("shipDeparture", ctx.shipDepartureTime);
        }
        if (ctx.allAboardTime) targetUrl.searchParams.set("allAboard", ctx.allAboardTime);
        targetUrl.searchParams.set("partySize", String(ctx.partySize));
      }
      if (journeyId) targetUrl.searchParams.set("journey_id", journeyId);
      if (qaTest) targetUrl.searchParams.set("qa_test", "1");

      const allAboardLabel = ctx.allAboardTime
        ? ctx.allAboardSource === "published_sailing_record"
          ? `All-aboard: ${ctx.allAboardTime}`
          : ctx.allAboardSource === "modeled_planning_unverified"
            ? `All-aboard: ${ctx.allAboardTime} (modeled)`
            : `All-aboard: ${ctx.allAboardTime} (planning)`
        : "All-aboard: Unconfirmed";

      return {
        source: "cruisepromenade",
        href: targetUrl.toString(),
        eyebrow: "Connected Cruise Journey · Cruise Promenade",
        label: shareCode
          ? `← Return to your Cruise Promenade Group Board (${shareCode})`
          : "← Return to your Cruise Promenade Journey / Group Board",
        sublabel: [
          ctx.stage ? `Stage: ${ctx.stage.replace(/[_-]/g, " ")}` : null,
          `Ship: ${ctx.shipName}`,
          ctx.embarkationDate ? `Embarkation: ${ctx.embarkationDate}` : null,
          `Port: ${ctx.portSlug}`,
          `Port call: ${ctx.portDate}`,
          `Stop: ${ctx.stopId}`,
          ctx.shipArrivalTime ? `Arrival: ${ctx.shipArrivalTime}` : null,
          ctx.shipDepartureTime ? `Departure: ${ctx.shipDepartureTime}` : null,
          allAboardLabel,
        ]
          .filter(Boolean)
          .join(" · "),
        contextStatus: "active",
        contextReason: null,
        notice: null,
        sailingId: ctx.canonicalSailingId,
        shipName: ctx.shipName,
        embarkationDate: ctx.embarkationDate,
        portDate: ctx.portDate,
        stopId: ctx.stopId,
        shipArrivalTime: ctx.shipArrivalTime,
        shipDepartureTime: ctx.shipDepartureTime,
        allAboardTime: ctx.allAboardTime,
      };
    }

    if (resolution.status === "ambiguous_stop") {
      const summary = resolution.sailingSummary;
      if (!shareCode) {
        if (stage) targetUrl.searchParams.set("stage", stage);
        targetUrl.searchParams.set("sailing", summary.canonicalSailingId);
        targetUrl.searchParams.set("ship", summary.shipName);
        if (summary.embarkationDate) {
          targetUrl.searchParams.set("sailDate", summary.embarkationDate);
          targetUrl.searchParams.set("sailing_date", summary.embarkationDate);
        }
        targetUrl.searchParams.set("port", summary.portSlug);
        targetUrl.searchParams.set("partySize", String(summary.partySize));
      }
      if (journeyId) targetUrl.searchParams.set("journey_id", journeyId);
      if (qaTest) targetUrl.searchParams.set("qa_test", "1");

      const currentPath =
        options?.currentPathname?.trim() ||
        `/ports/${encodeURIComponent(options?.fallbackPortSlug || summary.portSlug)}`;
      const stopChoices: ContextualCruiseReturnStopChoice[] = resolution.candidateStops.map(
        (candidate) => ({
          stopId: candidate.stopId,
          dayNumber: candidate.dayNumber,
          portDate: candidate.portDate,
          arrivalTime: candidate.arrivalTime,
          departureTime: candidate.departureTime,
          label: candidate.label,
          href: buildCruisePromenadeStopChoiceHref(currentPath, summary, candidate, {
            stage,
            shareCode,
            journeyId,
            returnOrigin: rawReturnOrigin,
            qaTest,
          }),
        }),
      );

      return {
        source: "cruisepromenade",
        href: targetUrl.toString(),
        eyebrow: "Select Your Port Stop · Cruise Promenade",
        label: shareCode
          ? `← Return to your Cruise Promenade Group Board (${shareCode})`
          : "← Return to your Cruise Promenade Journey / Group Board",
        sublabel: [
          `Ship: ${summary.shipName}`,
          summary.embarkationDate ? `Embarkation: ${summary.embarkationDate}` : null,
          `Port: ${summary.portSlug}`,
          `${stopChoices.length} port stops found — choose one stop`,
        ]
          .filter(Boolean)
          .join(" · "),
        contextStatus: "ambiguous_stop",
        contextReason: resolution.reason,
        notice: resolution.notice,
        sailingId: summary.canonicalSailingId,
        shipName: summary.shipName,
        embarkationDate: summary.embarkationDate,
        portDate: null,
        stopId: null,
        shipArrivalTime: null,
        shipDepartureTime: null,
        allAboardTime: null,
        stopChoices,
      };
    }

    // Unavailable CP sailing context: clean return link without echoing unverified/stale sailing params
    const fallbackPort = options?.fallbackPortSlug
      ? cleanText(options.fallbackPortSlug, 64)?.toLowerCase()
      : port;
    if (!shareCode && fallbackPort && SAFE_SLUG_RE.test(fallbackPort)) {
      targetUrl.searchParams.set("port", fallbackPort);
    }
    if (journeyId) targetUrl.searchParams.set("journey_id", journeyId);
    if (qaTest) targetUrl.searchParams.set("qa_test", "1");

    return {
      source: "cruisepromenade",
      href: targetUrl.toString(),
      eyebrow: "Sailing Context Unavailable · Cruise Promenade",
      label: shareCode
        ? `← Return to your Cruise Promenade Group Board (${shareCode})`
        : "← Return to Cruise Promenade",
      sublabel:
        resolution.notice ||
        "Cruise Promenade sailing context could not be verified. Showing the standard port guide without personalized ship timing.",
      contextStatus: "unavailable",
      contextReason: resolution.reason,
      notice:
        resolution.notice ||
        "Cruise Promenade sailing context could not be verified. Showing the standard port guide without personalized ship timing.",
      sailingId: null,
      shipName: null,
      embarkationDate: null,
      portDate: null,
      stopId: null,
      shipArrivalTime: null,
      shipDepartureTime: null,
      allAboardTime: null,
    };
  }

  // Non-commercial social sailing board return link for RollCallUSA (never attaches dcc_ctx_*)
  const ship = cleanText(readParam(rawParams, "ship"), 80);
  const rcOrigin =
    rawReturnOrigin && SAFE_RC_PREVIEW_ORIGIN_RE.test(rawReturnOrigin)
      ? rawReturnOrigin
      : "https://rollcallusa.com";
  const rollCallUrl = new URL(`${rcOrigin}/`);
  if (ship) rollCallUrl.searchParams.set("ship", ship);
  if (embarkationDateParam) rollCallUrl.searchParams.set("sailDate", embarkationDateParam);
  if (journeyId) rollCallUrl.searchParams.set("journey_id", journeyId);
  if (qaTest) rollCallUrl.searchParams.set("qa_test", "1");

  return {
    source: "rollcallusa",
    href: rollCallUrl.toString(),
    eyebrow: "Connected Sailing Community · RollCallUSA",
    label: "← Return to your RollCallUSA Sailing Board",
    sublabel:
      [ship ? `Ship: ${ship}` : null, embarkationDateParam ? `Embarkation: ${embarkationDateParam}` : null]
        .filter(Boolean)
        .join(" · ") ||
      "Return to your sailing roll call conversation with your journey context preserved.",
    contextStatus: "legacy",
    embarkationDate: embarkationDateParam,
    shipName: ship,
  };
}

export default function ContextualCruiseReturnBanner({
  defaultPortSlug,
  initialSearchParams,
  serverResolution,
}: {
  defaultPortSlug?: string;
  initialSearchParams?: Record<string, string | string[] | undefined>;
  serverResolution?: CruisePromenadeSailingContextResolution | null;
}) {
  const [banner, setBanner] = useState<ContextualCruiseReturnBannerModel | null>(() => {
    if (serverResolution && serverResolution.status !== "none") {
      return resolveContextualCruiseReturnBanner(
        initialSearchParams ?? { source: "cruisepromenade" },
        {
          fallbackPortSlug: defaultPortSlug,
          currentPathname: defaultPortSlug ? `/ports/${defaultPortSlug}` : undefined,
          preResolvedCpContext: serverResolution,
        },
      );
    }
    return initialSearchParams
      ? resolveContextualCruiseReturnBanner(initialSearchParams, {
          fallbackPortSlug: defaultPortSlug,
          currentPathname: defaultPortSlug ? `/ports/${defaultPortSlug}` : undefined,
        })
      : null;
  });

  useEffect(() => {
    try {
      const params = new URLSearchParams(window.location.search);
      const canReuseServerResolution =
        serverResolution &&
        serverResolution.status !== "none" &&
        (params.get("source") || params.get("utm_source") || params.get("from") || "")
          .trim()
          .toLowerCase() === "cruisepromenade";

      const resolved = resolveContextualCruiseReturnBanner(params, {
        fallbackJourneyId: getOrCreateJourneyId(),
        fallbackPortSlug: defaultPortSlug,
        currentPathname: window.location.pathname,
        qaTest: isQaTestMode(),
        preResolvedCpContext: canReuseServerResolution ? serverResolution : undefined,
      });
      setBanner(resolved);
    } catch {
      // no-op
    }
  }, [defaultPortSlug, serverResolution]);

  if (!banner) return null;

  const isUnavailable = banner.contextStatus === "unavailable";
  const isAmbiguous = banner.contextStatus === "ambiguous_stop";

  const containerToneClass = isUnavailable
    ? "border-amber-400/45 bg-amber-950/60"
    : isAmbiguous
      ? "border-amber-300/45 bg-slate-900/90"
      : "border-cyan-400/35 bg-cyan-950/55";

  return (
    <div
      role={isUnavailable || isAmbiguous ? "status" : "region"}
      aria-label="Connected Cruise Return Navigation"
      data-testid="contextual-cruise-return-banner"
      data-return-source={banner.source}
      data-context-status={banner.contextStatus || "active"}
      data-context-reason={banner.contextReason || ""}
      className={`mx-auto w-full max-w-5xl rounded-2xl border px-4 py-3 text-white shadow-lg backdrop-blur-sm ${containerToneClass}`}
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0 flex-1 space-y-1">
          <div
            className={`text-[11px] font-bold uppercase tracking-[0.16em] ${
              isUnavailable || isAmbiguous ? "text-amber-300" : "text-cyan-300"
            }`}
          >
            {banner.eyebrow}
          </div>
          <div
            data-testid={
              isUnavailable
                ? "cp-sailing-context-unavailable-notice"
                : isAmbiguous
                  ? "cp-sailing-context-ambiguous-notice"
                  : "cp-sailing-context-active-summary"
            }
            className="text-xs leading-relaxed text-cyan-100/95 break-words"
          >
            {isUnavailable || isAmbiguous ? banner.notice || banner.sublabel : banner.sublabel}
          </div>
          {isAmbiguous && banner.stopChoices && banner.stopChoices.length > 0 ? (
            <div className="flex flex-wrap gap-2 pt-1.5" data-testid="cp-stop-choice-list">
              {banner.stopChoices.map((choice) => (
                <a
                  key={choice.stopId}
                  href={choice.href}
                  data-testid={`cp-stop-choice-${choice.stopId}`}
                  className="inline-flex min-h-9 items-center rounded-xl border border-cyan-300/50 bg-cyan-500/20 px-3 py-1.5 text-xs font-bold text-cyan-100 transition hover:bg-cyan-500/30"
                >
                  Use {choice.label} →
                </a>
              ))}
            </div>
          ) : null}
        </div>
        <a
          href={banner.href}
          data-testid="contextual-cruise-return-link"
          onClick={() => {
            if (banner.source === "cruisepromenade") {
              trackNetworkEvent({
                eventName: "network_handoff",
                originatingSite: "dcc",
                destinationSite: "cruisepromenade",
                travelIntent: "cruise-journey-return",
                corridorId: "portfolio-network",
              });
            }
          }}
          className="inline-flex min-h-10 shrink-0 items-center justify-center rounded-full bg-cyan-300 px-4 py-2 text-xs font-black text-slate-950 transition hover:bg-cyan-200"
        >
          {banner.label}
        </a>
      </div>
    </div>
  );
}
