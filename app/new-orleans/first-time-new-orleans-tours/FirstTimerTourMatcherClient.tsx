"use client";

import React, { useMemo, useRef, useState } from "react";
import Link from "next/link";
import { trackEvent } from "@/lib/analytics";
import {
  enqueueClientAnalyticsEvent,
  flushAnalyticsQueue,
} from "@/lib/dcc/analytics/clientSdk";
import { sendWnoTelemetry } from "../components/WnoFunnelTracker";
import FareHarborBookingButton from "../components/FareHarborBookingButton";
import { optimizedProductImageUrl } from "../lib/optimizedProductImage";
import {
  FIRST_TIMER_MATCHER_PAGE_SLUG,
  RENTAL_CAR_OPTIONS,
  STAY_AREA_OPTIONS,
  TIME_WINDOW_OPTIONS,
  evaluateFirstTimerMatcher,
  type FactVerificationLevel,
  type FirstTimerVerifiedTour,
  type MatcherAnswers,
  type RankedTourMatch,
  type RentalCarAccess,
  type StayArea,
  type TimeWindow,
  type TourThemeCategory,
} from "./firstTimerMatcherData";

const PAGE_PATH = "/guides/first-time-new-orleans-tours";

export interface PortNolaClaimInfo {
  authorityName: string;
  authorityUrl: string;
  checkedAt: string;
  claimId: string;
  isCurrent: boolean;
}

interface FirstTimerTourMatcherClientProps {
  initialAnswers: MatcherAnswers;
  tours: readonly FirstTimerVerifiedTour[];
  portNolaClaim?: PortNolaClaimInfo;
}

type MatchSourceValue =
  | "first_timer_matcher"
  | "matcher_top_match"
  | "matcher_full_list"
  | "initial_full_list";

function VerificationPill({ status }: { status: FactVerificationLevel }) {
  if (status === "verified") {
    return (
      <span className="inline-block rounded bg-[#e8f4ec] px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider text-[#165336] border border-[#165336]/25">
        Verified
      </span>
    );
  }
  if (status === "partial") {
    return (
      <span className="inline-block rounded bg-[#fcf3dc] px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider text-[#7a5210] border border-[#b8893a]/40">
        Confirm in Checkout
      </span>
    );
  }
  return (
    <span className="inline-block rounded bg-[#fbeae5] px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider text-[#7f2b1c] border border-[#b45309]/30">
      Unverified
    </span>
  );
}

function syncMatcherQueryUrl(next: MatcherAnswers) {
  if (typeof window === "undefined") return;
  try {
    const url = new URL(window.location.href);
    if (next.stayArea) url.searchParams.set("stay", next.stayArea);
    else url.searchParams.delete("stay");
    if (next.hasRentalCar) url.searchParams.set("car", next.hasRentalCar);
    else url.searchParams.delete("car");
    if (next.timeWindow) url.searchParams.set("time", next.timeWindow);
    else url.searchParams.delete("time");
    window.history.replaceState(null, "", `${url.pathname}${url.search}${url.hash}`);
  } catch {
    // Non-blocking URL sync
  }
}

export default function FirstTimerTourMatcherClient({
  initialAnswers,
  tours,
  portNolaClaim,
}: FirstTimerTourMatcherClientProps) {
  const [answers, setAnswers] = useState<MatcherAnswers>(initialAnswers);
  const [categoryFilter, setCategoryFilter] = useState<TourThemeCategory>("all");

  const startedRef = useRef<boolean>(false);
  const lastCompletedKeyRef = useRef<string | null>(
    initialAnswers.stayArea && initialAnswers.hasRentalCar && initialAnswers.timeWindow
      ? `${initialAnswers.stayArea}|${initialAnswers.hasRentalCar}|${initialAnswers.timeWindow}`
      : null,
  );

  const evaluation = useMemo(
    () => evaluateFirstTimerMatcher(answers, tours),
    [answers, tours],
  );

  const emitMatcherStartIfNeeded = (questionKey: string, selectedValue: string) => {
    if (startedRef.current) return;
    startedRef.current = true;

    const payload = {
      surface: "welcome_to_new_orleans_tours",
      page: PAGE_PATH,
      page_slug: FIRST_TIMER_MATCHER_PAGE_SLUG,
      match_source: "first_timer_matcher" as const,
      first_question: questionKey,
      selected_value: selectedValue,
      transport_type: "beacon",
    };

    trackEvent("matcher_start", payload);
    sendWnoTelemetry({
      eventName: "matcher_start",
      sourcePage: PAGE_PATH,
      funnelStage: "matcher_start",
      signal: `${questionKey}:${selectedValue}`,
      page_slug: FIRST_TIMER_MATCHER_PAGE_SLUG,
      match_source: "first_timer_matcher",
    });
    enqueueClientAnalyticsEvent({
      eventType: "planning_entry_selected",
      site: "welcometoneworleanstours",
      path: PAGE_PATH,
      contentFamily: "new_orleans_swamp",
      subMilestone: "matcher_start",
      props: {
        event_name: "matcher_start",
        page_slug: FIRST_TIMER_MATCHER_PAGE_SLUG,
        match_source: "first_timer_matcher",
        first_question: questionKey,
        selected_value: selectedValue,
      },
    });
  };

  const emitMatcherCompleteIfReady = (nextAnswers: MatcherAnswers) => {
    if (!nextAnswers.stayArea || !nextAnswers.hasRentalCar || !nextAnswers.timeWindow) {
      return;
    }
    const comboKey = `${nextAnswers.stayArea}|${nextAnswers.hasRentalCar}|${nextAnswers.timeWindow}`;
    if (lastCompletedKeyRef.current === comboKey) return;
    lastCompletedKeyRef.current = comboKey;

    const nextEval = evaluateFirstTimerMatcher(nextAnswers, tours);
    const primaryMatch = nextEval.topMatches[0]?.tour;
    const matchedSlugs = nextEval.topMatches.map((m) => m.tour.slug).join(",");

    const payload = {
      surface: "welcome_to_new_orleans_tours",
      page: PAGE_PATH,
      page_slug: FIRST_TIMER_MATCHER_PAGE_SLUG,
      tour_name: primaryMatch?.tourName || null,
      match_source: "first_timer_matcher" as const,
      partner: primaryMatch?.partner || null,
      stay_area: nextAnswers.stayArea,
      rental_car: nextAnswers.hasRentalCar,
      time_window: nextAnswers.timeWindow,
      match_count: nextEval.topMatches.length,
      matched_tours: matchedSlugs,
      transport_type: "beacon",
    };

    trackEvent("matcher_complete", payload);
    sendWnoTelemetry({
      eventName: "matcher_complete",
      sourcePage: PAGE_PATH,
      productSlug: primaryMatch?.slug,
      productName: primaryMatch?.tourName,
      operatorId: primaryMatch?.partner,
      funnelStage: "matcher_complete",
      signal: comboKey,
      page_slug: FIRST_TIMER_MATCHER_PAGE_SLUG,
      tour_name: primaryMatch?.tourName,
      match_source: "first_timer_matcher",
      partner: primaryMatch?.partner,
      primaryRecommendation: primaryMatch?.slug,
      secondaryRecommendation: nextEval.topMatches[1]?.tour.slug,
    });
    enqueueClientAnalyticsEvent({
      eventType: "guide_engaged",
      site: "welcometoneworleanstours",
      path: PAGE_PATH,
      contentFamily: "new_orleans_swamp",
      provider: primaryMatch?.partner,
      productCode: primaryMatch?.productCode,
      subMilestone: "matcher_complete",
      props: {
        event_name: "matcher_complete",
        page_slug: FIRST_TIMER_MATCHER_PAGE_SLUG,
        tour_name: primaryMatch?.tourName || null,
        match_source: "first_timer_matcher",
        partner: primaryMatch?.partner || null,
        stay_area: nextAnswers.stayArea,
        rental_car: nextAnswers.hasRentalCar,
        time_window: nextAnswers.timeWindow,
        matched_tours: matchedSlugs.slice(0, 150),
      },
    });
  };

  const updateAnswer = <K extends keyof MatcherAnswers>(
    field: K,
    value: NonNullable<MatcherAnswers[K]>,
  ) => {
    emitMatcherStartIfNeeded(field, String(value));
    const next: MatcherAnswers = { ...answers, [field]: value };
    setAnswers(next);
    syncMatcherQueryUrl(next);
    emitMatcherCompleteIfReady(next);
  };

  const handleReset = () => {
    const empty: MatcherAnswers = { stayArea: null, hasRentalCar: null, timeWindow: null };
    setAnswers(empty);
    setCategoryFilter("all");
    startedRef.current = false;
    lastCompletedKeyRef.current = null;
    syncMatcherQueryUrl(empty);
  };

  const handleFormSubmit = (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    emitMatcherCompleteIfReady(answers);
    document.getElementById("tour-matches")?.scrollIntoView({ behavior: "smooth", block: "start" });
  };

  const handleTourCardExpand = (
    tour: FirstTimerVerifiedTour,
    matchSource: MatchSourceValue,
    isOpen: boolean,
  ) => {
    if (!isOpen) return;

    const payload = {
      surface: "welcome_to_new_orleans_tours",
      page: PAGE_PATH,
      page_slug: FIRST_TIMER_MATCHER_PAGE_SLUG,
      tour_name: tour.tourName,
      tour_slug: tour.slug,
      match_source: matchSource,
      partner: tour.partner,
      transport_type: "beacon",
    };

    trackEvent("tour_card_expand", payload);
    sendWnoTelemetry({
      eventName: "tour_card_expand",
      sourcePage: PAGE_PATH,
      productSlug: tour.slug,
      productName: tour.tourName,
      operatorId: tour.partner,
      funnelStage: "tour_card_expand",
      signal: matchSource,
      page_slug: FIRST_TIMER_MATCHER_PAGE_SLUG,
      tour_name: tour.tourName,
      match_source: matchSource,
      partner: tour.partner,
    });
    enqueueClientAnalyticsEvent({
      eventType: "guide_engaged",
      site: "welcometoneworleanstours",
      path: PAGE_PATH,
      contentFamily: "new_orleans_swamp",
      provider: tour.partner,
      productCode: tour.productCode,
      subMilestone: "tour_card_expand",
      props: {
        event_name: "tour_card_expand",
        page_slug: FIRST_TIMER_MATCHER_PAGE_SLUG,
        tour_name: tour.tourName.slice(0, 150),
        match_source: matchSource,
        partner: tour.partner,
      },
    });
    flushAnalyticsQueue({ useBeacon: true });
  };

  const handleAffiliateOutboundClick = (
    tour: FirstTimerVerifiedTour,
    matchSource: MatchSourceValue,
  ) => {
    const payload = {
      surface: "welcome_to_new_orleans_tours",
      page: PAGE_PATH,
      target_path: tour.bookingHref,
      page_slug: FIRST_TIMER_MATCHER_PAGE_SLUG,
      tour_name: tour.tourName,
      tour_slug: tour.slug,
      match_source: matchSource,
      partner: tour.partner,
      transport_type: "beacon",
    };

    trackEvent("affiliate_outbound_click", payload);
    sendWnoTelemetry({
      eventName: "affiliate_outbound_click",
      sourcePage: PAGE_PATH,
      targetPath: tour.bookingHref,
      productSlug: tour.slug,
      productName: tour.tourName,
      operatorId: tour.partner,
      ctaLocation: matchSource,
      funnelStage: "affiliate_outbound_click",
      signal: matchSource,
      page_slug: FIRST_TIMER_MATCHER_PAGE_SLUG,
      tour_name: tour.tourName,
      match_source: matchSource,
      partner: tour.partner,
    });

    const isSameOriginPartnerRedirect = tour.bookingHref.startsWith("/");
    enqueueClientAnalyticsEvent({
      eventType: isSameOriginPartnerRedirect ? "seller_handoff_initiated" : "guide_engaged",
      site: "welcometoneworleanstours",
      path: PAGE_PATH,
      contentFamily: "new_orleans_swamp",
      provider: tour.partner,
      productCode: tour.productCode,
      subMilestone: "affiliate_outbound_click",
      props: {
        event_name: "affiliate_outbound_click",
        page_slug: FIRST_TIMER_MATCHER_PAGE_SLUG,
        tour_name: tour.tourName.slice(0, 150),
        match_source: matchSource,
        partner: tour.partner,
      },
    });
    if (!isSameOriginPartnerRedirect) {
      flushAnalyticsQueue({ useBeacon: true });
    }
  };

  const filteredRemainingTours = useMemo(() => {
    const baseList = evaluation.isComplete
      ? evaluation.remainingTours
      : evaluation.orderedAllTours;
    if (categoryFilter === "all") return baseList;
    return baseList.filter((tour) => tour.themeCategory === categoryFilter);
  }, [categoryFilter, evaluation]);

  const renderTourCard = (
    tour: FirstTimerVerifiedTour,
    options: {
      matchSource: MatchSourceValue;
      rankedMatch?: RankedTourMatch;
    },
  ) => {
    const { matchSource, rankedMatch } = options;
    const outboundDataAttrs = {
      "data-matcher-event": "affiliate_outbound_click",
      "data-page-slug": FIRST_TIMER_MATCHER_PAGE_SLUG,
      "data-tour-name": tour.tourName,
      "data-match-source": matchSource,
      "data-partner": tour.partner,
    };

    return (
      <article
        key={`${matchSource}-${tour.slug}`}
        data-testid={`matcher-tour-card-${tour.slug}`}
        data-tour-slug={tour.slug}
        data-tour-name={tour.tourName}
        data-partner={tour.partner}
        data-match-source={matchSource}
        className={`wno-dir-card flex flex-col overflow-hidden rounded-2xl border bg-[#fffdf9] text-[#1e1915] transition-shadow ${
          rankedMatch
            ? "border-2 !border-[#b8893a] shadow-[0_16px_38px_rgba(22,56,40,0.14)]"
            : "border-[#1e1915]/12 shadow-[0_10px_28px_rgba(30,25,21,0.06)]"
        }`}
      >
        <div className="wno-dir-card-media relative aspect-[16/9] w-full overflow-hidden bg-[#1e1915]">
          <img
            src={optimizedProductImageUrl(tour.imageUrl)}
            alt={tour.imageAlt}
            loading="lazy"
            decoding="async"
            width={828}
            height={466}
            className="h-full w-full object-cover"
          />
          <div className="pointer-events-none absolute inset-0 bg-gradient-to-t from-black/80 via-black/25 to-transparent" />
          <div className="absolute left-3 top-3 right-3 flex flex-wrap items-center justify-between gap-2">
            <span className="inline-block rounded bg-[#163828]/95 px-2.5 py-1 text-[10px] font-bold uppercase tracking-wider text-[#faf6ee] border border-[#e4c17a]/40">
              {tour.categoryLabel}
            </span>
            {rankedMatch && (
              <span className="inline-block rounded bg-[#b8893a] px-2.5 py-1 text-[11px] font-extrabold uppercase tracking-wider text-[#fffdf9]">
                #{rankedMatch.rank} {rankedMatch.rank === 1 ? "Best Match" : "Top Match"}
              </span>
            )}
          </div>
          <div className="absolute bottom-3 left-3 right-3">
            <p className="text-[11px] font-semibold uppercase tracking-wider !text-[#faf6ee]">
              Operated by {tour.operatorName} · {tour.partnerDisplayLabel}
            </p>
          </div>
        </div>

        <div className="flex flex-1 flex-col p-5">
          <h3 className="font-serif text-xl font-bold leading-snug text-[#163828]">
            <Link href={tour.detailHref} className="text-[#163828] hover:text-[#6b2737] transition-colors">
              {tour.tourName}
            </Link>
          </h3>
          <p className="mt-2 text-sm leading-relaxed text-[#4a4138]">{tour.summary}</p>

          {rankedMatch && (
            <div className="mt-4 rounded-xl border border-[#b8893a]/45 bg-[#faf4e6] p-3.5 text-xs leading-relaxed text-[#2c1810]">
              <p className="font-bold uppercase tracking-wider text-[#8a6220]">
                Why it matches your answers
              </p>
              <p className="mt-1 font-medium text-[#1e1915]">{rankedMatch.matchReason}</p>
              <p className="mt-2 text-[#4a4138]">
                <strong className="text-[#6b2737]">Before booking:</strong> {rankedMatch.logisticsCaution}
              </p>
            </div>
          )}

          {/* Core verified logistics present in initial HTML */}
          <dl className="mt-4 space-y-2.5 border-y border-[#1e1915]/12 py-3.5 text-xs">
            <div className="flex flex-col gap-1">
              <div className="flex items-center justify-between gap-2">
                <dt className="font-bold uppercase tracking-wider text-[#6b5e50]">Price</dt>
                <VerificationPill status={tour.price.status} />
              </div>
              <dd className="font-bold text-[#1e1915]">{tour.price.value}</dd>
            </div>

            <div className="flex flex-col gap-1 pt-1.5 border-t border-[#1e1915]/8">
              <div className="flex items-center justify-between gap-2">
                <dt className="font-bold uppercase tracking-wider text-[#6b5e50]">Pickup / Meeting</dt>
                <VerificationPill status={tour.pickup.status} />
              </div>
              <dd className="text-[#2c241d]">{tour.pickup.value}</dd>
            </div>

            <div className="flex flex-col gap-1 pt-1.5 border-t border-[#1e1915]/8">
              <div className="flex items-center justify-between gap-2">
                <dt className="font-bold uppercase tracking-wider text-[#6b5e50]">Schedule</dt>
                <VerificationPill status={tour.schedule.status} />
              </div>
              <dd className="text-[#2c241d]">{tour.schedule.value}</dd>
            </div>

            <div className="flex flex-col gap-1 pt-1.5 border-t border-[#1e1915]/8">
              <div className="flex items-center justify-between gap-2">
                <dt className="font-bold uppercase tracking-wider text-[#6b5e50]">Duration</dt>
                <VerificationPill status={tour.duration.status} />
              </div>
              <dd className="text-[#2c241d]">{tour.duration.value}</dd>
            </div>
          </dl>

          {/* Native <details> works with JS disabled and fires tour_card_expand with JS enabled */}
          <details
            data-matcher-event="tour_card_expand"
            data-page-slug={FIRST_TIMER_MATCHER_PAGE_SLUG}
            data-tour-name={tour.tourName}
            data-match-source={matchSource}
            data-partner={tour.partner}
            onToggle={(e) =>
              handleTourCardExpand(tour, matchSource, e.currentTarget.open)
            }
            className="wno-dir-sources-details mt-3 rounded-xl border border-[#1e1915]/14 bg-[#faf6ee] px-3.5 py-2.5 text-xs text-[#2c241d]"
          >
            <summary className="flex cursor-pointer select-none items-center justify-between font-bold uppercase tracking-wider text-[#163828] py-1">
              <span>Pickup, Schedule &amp; Unverified Details</span>
            </summary>
            <div className="mt-3 space-y-3 border-t border-[#1e1915]/12 pt-3 leading-relaxed">
              <div>
                <p className="font-bold uppercase tracking-wider text-[#165336] text-[11px]">
                  Verified Operator Facts
                </p>
                <ul className="mt-1.5 list-disc space-y-1 pl-4 text-[#2c241d]">
                  {tour.verifiedFacts.map((fact) => (
                    <li key={fact}>{fact}</li>
                  ))}
                  <li>{tour.price.note}</li>
                  <li>{tour.pickup.note}</li>
                </ul>
              </div>
              <div>
                <p className="font-bold uppercase tracking-wider text-[#7f2b1c] text-[11px]">
                  Unverified / Confirm in Checkout
                </p>
                <ul className="mt-1.5 list-disc space-y-1 pl-4 text-[#4a4138]">
                  {tour.unknownOrConfirmItems.map((item) => (
                    <li key={item}>{item}</li>
                  ))}
                </ul>
              </div>
            </div>
          </details>

          <div className="mt-auto pt-4">
            <div className="flex flex-col gap-2 sm:flex-row">
              {tour.partner === "fareharbor" && tour.fareHarbor ? (
                <FareHarborBookingButton
                  productTitle={tour.tourName}
                  productSlug={tour.slug}
                  shortname={tour.fareHarbor.shortname}
                  itemId={tour.fareHarbor.itemId}
                  flowId={tour.fareHarbor.flowId}
                  asn={tour.fareHarbor.asn}
                  refCode={tour.fareHarbor.refCode}
                  fallbackHref={tour.fareHarbor.fallbackHref}
                  fullItems="yes"
                  placement={`first_timer_matcher_${matchSource}`}
                  dataAttributes={outboundDataAttrs}
                  onBookingClick={() => handleAffiliateOutboundClick(tour, matchSource)}
                  className="wno-dir-primary-btn flex-1 inline-flex min-h-[44px] items-center justify-center rounded-full bg-[#163828] px-4 py-2.5 text-center text-xs font-extrabold uppercase tracking-wider text-[#faf6ee] hover:bg-[#6b2737] transition"
                >
                  {tour.bookingCtaLabel}
                </FareHarborBookingButton>
              ) : (
                <a
                  href={tour.bookingHref}
                  onClick={() => handleAffiliateOutboundClick(tour, matchSource)}
                  {...outboundDataAttrs}
                  data-wno-product={tour.slug}
                  data-cta-location={`first_timer_matcher_${matchSource}`}
                  className="wno-dir-primary-btn flex-1 inline-flex min-h-[44px] items-center justify-center rounded-full bg-[#163828] px-4 py-2.5 text-center text-xs font-extrabold uppercase tracking-wider text-[#faf6ee] hover:bg-[#6b2737] transition"
                >
                  {tour.bookingCtaLabel}
                </a>
              )}
              <Link
                href={tour.detailHref}
                className="inline-flex min-h-[44px] items-center justify-center rounded-full border border-[#163828]/35 bg-[#faf6ee] px-4 py-2.5 text-center text-xs font-bold uppercase tracking-wider text-[#163828] hover:border-[#163828] transition"
              >
                Tour Details
              </Link>
            </div>

            {tour.partner === "viator" && tour.viatorReselectionNote && (
              <p
                data-testid="wno-guide-card-reselection-note"
                className="mt-2.5 rounded-lg border border-[#b8860b]/45 bg-[#fcf5e3] px-2.5 py-1.5 text-[11px] font-medium leading-relaxed text-[#2b2110]"
              >
                {tour.viatorReselectionNote}
              </p>
            )}
          </div>
        </div>
      </article>
    );
  };

  return (
    <div className="mx-auto max-w-6xl px-4 sm:px-6">
      {/* Matcher Form near top of page — works client-side AND via native GET submission without JS */}
      <section
        id="first-timer-matcher"
        aria-labelledby="matcher-heading"
        data-page-slug={FIRST_TIMER_MATCHER_PAGE_SLUG}
        className="wno-dir-filter-bar mt-6 rounded-2xl border border-[#1e1915]/15 bg-[#fffdf9] p-5 sm:p-7 shadow-[0_14px_36px_rgba(30,25,21,0.08)]"
      >
        <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between border-b border-[#1e1915]/12 pb-4">
          <div>
            <p className="text-[11px] font-bold uppercase tracking-[0.22em] text-[#8a6220]">
              3-Question First-Timer Matcher
            </p>
            <h2 id="matcher-heading" className="mt-1 font-serif text-2xl text-[#163828]">
              Match Tours to Your Hotel, Car Access &amp; Time Window
            </h2>
          </div>
          <div className="flex items-center gap-3">
            <span
              aria-live="polite"
              className="inline-block rounded-full bg-[#f4ecde] px-3.5 py-1.5 text-xs font-bold text-[#163828] border border-[#b8893a]/40"
            >
              {evaluation.isComplete
                ? `Showing Top ${evaluation.topMatches.length} Matches`
                : `${evaluation.answeredCount} of 3 answered · All ${tours.length} tours visible below`}
            </span>
          </div>
        </div>

        <form
          method="get"
          action={`${PAGE_PATH}#tour-matches`}
          onSubmit={handleFormSubmit}
          className="mt-5 space-y-6"
        >
          {/* Question 1: Where are you staying? */}
          <fieldset>
            <legend className="text-sm font-bold text-[#1e1915]">
              1. Where are you staying?
            </legend>
            <div className="mt-2.5 grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-4">
              {STAY_AREA_OPTIONS.map((opt) => {
                const checked = answers.stayArea === opt.value;
                return (
                  <label
                    key={opt.value}
                    className={`relative flex min-h-[58px] cursor-pointer flex-col justify-center rounded-xl border p-3.5 transition ${
                      checked
                        ? "border-2 border-[#163828] bg-[#eef6f1] text-[#163828]"
                        : "border-[#1e1915]/18 bg-[#faf6ee] text-[#1e1915] hover:border-[#163828]/60"
                    }`}
                  >
                    <input
                      type="radio"
                      name="stay"
                      value={opt.value}
                      checked={checked}
                      onChange={() => updateAnswer("stayArea", opt.value as StayArea)}
                      className="sr-only"
                    />
                    <span className="flex items-center justify-between gap-2 text-sm font-bold">
                      <span>{opt.label}</span>
                      <span
                        aria-hidden="true"
                        className={`h-4 w-4 rounded-full border-2 ${
                          checked
                            ? "border-[#163828] bg-[#163828]"
                            : "border-[#8a7d6d] bg-white"
                        }`}
                      />
                    </span>
                    <span className="mt-1 text-[11px] leading-snug text-[#5c4f42]">
                      {opt.helper}
                    </span>
                  </label>
                );
              })}
            </div>
          </fieldset>

          {/* Question 2 & Question 3 side-by-side on desktop, stacked on mobile */}
          <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
            <fieldset className="lg:col-span-5">
              <legend className="text-sm font-bold text-[#1e1915]">
                2. Do you have a rental car?
              </legend>
              <div className="mt-2.5 grid grid-cols-2 gap-2.5">
                {RENTAL_CAR_OPTIONS.map((opt) => {
                  const checked = answers.hasRentalCar === opt.value;
                  return (
                    <label
                      key={opt.value}
                      className={`relative flex min-h-[58px] cursor-pointer flex-col justify-center rounded-xl border p-3.5 transition ${
                        checked
                          ? "border-2 border-[#163828] bg-[#eef6f1] text-[#163828]"
                          : "border-[#1e1915]/18 bg-[#faf6ee] text-[#1e1915] hover:border-[#163828]/60"
                      }`}
                    >
                      <input
                        type="radio"
                        name="car"
                        value={opt.value}
                        checked={checked}
                        onChange={() =>
                          updateAnswer("hasRentalCar", opt.value as RentalCarAccess)
                        }
                        className="sr-only"
                      />
                      <span className="flex items-center justify-between gap-2 text-sm font-bold">
                        <span>{opt.label}</span>
                        <span
                          aria-hidden="true"
                          className={`h-4 w-4 rounded-full border-2 ${
                            checked
                              ? "border-[#163828] bg-[#163828]"
                              : "border-[#8a7d6d] bg-white"
                          }`}
                        />
                      </span>
                      <span className="mt-1 text-[11px] leading-snug text-[#5c4f42]">
                        {opt.helper}
                      </span>
                    </label>
                  );
                })}
              </div>
            </fieldset>

            <fieldset className="lg:col-span-7">
              <legend className="text-sm font-bold text-[#1e1915]">
                3. How much time do you have?
              </legend>
              <div className="mt-2.5 grid grid-cols-1 gap-2.5 sm:grid-cols-3">
                {TIME_WINDOW_OPTIONS.map((opt) => {
                  const checked = answers.timeWindow === opt.value;
                  return (
                    <label
                      key={opt.value}
                      className={`relative flex min-h-[58px] cursor-pointer flex-col justify-center rounded-xl border p-3.5 transition ${
                        checked
                          ? "border-2 border-[#163828] bg-[#eef6f1] text-[#163828]"
                          : "border-[#1e1915]/18 bg-[#faf6ee] text-[#1e1915] hover:border-[#163828]/60"
                      }`}
                    >
                      <input
                        type="radio"
                        name="time"
                        value={opt.value}
                        checked={checked}
                        onChange={() => updateAnswer("timeWindow", opt.value as TimeWindow)}
                        className="sr-only"
                      />
                      <span className="flex items-center justify-between gap-2 text-sm font-bold">
                        <span>{opt.label}</span>
                        <span
                          aria-hidden="true"
                          className={`h-4 w-4 rounded-full border-2 ${
                            checked
                              ? "border-[#163828] bg-[#163828]"
                              : "border-[#8a7d6d] bg-white"
                          }`}
                        />
                      </span>
                      <span className="mt-1 text-[11px] leading-snug text-[#5c4f42]">
                        {opt.helper}
                      </span>
                    </label>
                  );
                })}
              </div>
            </fieldset>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[#1e1915]/12 pt-4">
            <div className="flex flex-wrap items-center gap-3">
              <button
                type="submit"
                className="wno-dir-primary-btn inline-flex min-h-[44px] items-center justify-center rounded-full bg-[#163828] px-5 py-2.5 text-xs font-extrabold uppercase tracking-widest text-[#faf6ee] hover:bg-[#6b2737] transition"
              >
                {evaluation.isComplete ? "Jump to Top Matches ↓" : "Update Tour Matches ↓"}
              </button>
              {evaluation.answeredCount > 0 && (
                <a
                  href={PAGE_PATH}
                  onClick={(e) => {
                    e.preventDefault();
                    handleReset();
                  }}
                  className="wno-dir-reset-btn inline-flex min-h-[44px] items-center justify-center rounded-full border border-[#1e1915]/25 bg-[#faf6ee] px-4 py-2.5 text-xs font-bold uppercase tracking-wider text-[#1e1915] hover:border-[#163828] transition"
                >
                  Reset Answers
                </a>
              )}
            </div>
            <p className="text-xs text-[#5c4f42]">
              No quiz gate — all {tours.length} verified tours and booking links are listed below.
            </p>
          </div>
        </form>

        {evaluation.stayContextNote && (
          <div className="mt-4 rounded-xl border border-[#b8893a]/40 bg-[#faf4e6] p-4 text-xs leading-relaxed text-[#2c1810]">
            <p>{evaluation.stayContextNote}</p>
            {answers.stayArea === "cruise-port" && portNolaClaim && (
              <p className="mt-2 text-[11px] text-[#5c4f42]">
                Source:{" "}
                <a
                  href={portNolaClaim.authorityUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="font-semibold text-[#163828] underline"
                >
                  {portNolaClaim.authorityName}
                </a>{" "}
                ({portNolaClaim.isCurrent ? `Checked ${portNolaClaim.checkedAt}` : "Verify current terminal assignment"}).
              </p>
            )}
          </div>
        )}
      </section>

      {/* Results & Full Verified Tour List — present in initial HTML before interaction */}
      <section id="tour-matches" className="py-10 sm:py-12">
        {evaluation.isComplete && evaluation.topMatches.length > 0 && (
          <div className="mb-12">
            <div className="mb-6 flex flex-col gap-2 sm:flex-row sm:items-end sm:justify-between">
              <div>
                <p className="text-xs font-bold uppercase tracking-[0.2em] text-[#8a6220]">
                  Best Matches for Your Plan
                </p>
                <h2 className="mt-1 font-serif text-3xl text-[#163828]">
                  Top {evaluation.topMatches.length} Recommended Tours
                </h2>
                <p className="mt-2 max-w-3xl text-sm text-[#4a4138]">
                  Ranked using your stay location, rental car access, and schedule against verified pickup and duration records.
                </p>
              </div>
            </div>

            <div className="grid gap-6 md:grid-cols-2 lg:grid-cols-3">
              {evaluation.topMatches.map((match) =>
                renderTourCard(match.tour, {
                  matchSource: "matcher_top_match",
                  rankedMatch: match,
                }),
              )}
            </div>
          </div>
        )}

        <div className="border-t border-[#1e1915]/12 pt-8">
          <div className="mb-6 flex flex-col gap-4 md:flex-row md:items-end md:justify-between">
            <div>
              <p className="text-xs font-bold uppercase tracking-[0.2em] text-[#8a6220]">
                {evaluation.isComplete ? "Keep Exploring All Verified Options" : "Verified Local Tour Lineup"}
              </p>
              <h2 className="mt-1 font-serif text-2xl sm:text-3xl text-[#163828]">
                {evaluation.isComplete
                  ? `Remaining Verified Tours (${evaluation.remainingTours.length} More Options)`
                  : `All ${tours.length} Verified New Orleans Tours for First-Time Visitors`}
              </h2>
              <p className="mt-2 max-w-3xl text-sm text-[#4a4138]">
                Every card below shows verified operator pricing, pickup or meeting points, schedule status, and duration — with unverified details explicitly marked so you know what to confirm in checkout.
              </p>
            </div>

            {/* Category filter chips for browsing the full list */}
            <div className="flex flex-wrap gap-2" role="group" aria-label="Filter tour list by type">
              {(
                [
                  ["all", "All Types"],
                  ["swamp", "Swamp"],
                  ["jazz", "Jazz & River"],
                  ["french-quarter-city", "French Quarter & City"],
                  ["plantation-full-day", "Plantation & Full-Day"],
                ] as const
              ).map(([catKey, label]) => (
                <button
                  key={catKey}
                  type="button"
                  onClick={() => setCategoryFilter(catKey)}
                  className={`wno-dir-filter-pill rounded-full ${
                    categoryFilter === catKey ? "wno-dir-filter-pill-active" : ""
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>

          {filteredRemainingTours.length > 0 ? (
            <div className="grid gap-6 md:grid-cols-2 lg:grid-cols-3">
              {filteredRemainingTours.map((tour) =>
                renderTourCard(tour, {
                  matchSource: evaluation.isComplete
                    ? "matcher_full_list"
                    : "initial_full_list",
                }),
              )}
            </div>
          ) : (
            <div className="rounded-xl border border-[#1e1915]/15 bg-[#fffdf9] p-6 text-sm text-[#4a4138]">
              No additional tours in this category filter — your matches in this category are highlighted above, or{" "}
              <button
                type="button"
                onClick={() => setCategoryFilter("all")}
                className="font-bold text-[#163828] underline"
              >
                show all verified tours
              </button>
              .
            </div>
          )}
        </div>
      </section>
    </div>
  );
}
