import type { Metadata } from "next";
import Link from "next/link";
import dccClaimSnapshot from "@/apps/welcometoneworleanstours/data/dcc.claim-snapshot.v1.json";
import WnoBreadcrumbs from "../components/WnoBreadcrumbs";
import type { WnoBreadcrumbItem } from "../lib/structuredData";
import FirstTimerTourMatcherClient, {
  type PortNolaClaimInfo,
} from "./FirstTimerTourMatcherClient";
import {
  FIRST_TIMER_MATCHER_H1,
  FIRST_TIMER_MATCHER_LEAD,
  FIRST_TIMER_MATCHER_TITLE,
  FIRST_TIMER_VERIFIED_TOURS,
  parseMatcherSearchParams,
} from "./firstTimerMatcherData";

export const metadata: Metadata = {
  title: FIRST_TIMER_MATCHER_TITLE,
  description: FIRST_TIMER_MATCHER_LEAD,
  alternates: { canonical: "/guides/first-time-new-orleans-tours" },
  openGraph: {
    title: FIRST_TIMER_MATCHER_TITLE,
    description: FIRST_TIMER_MATCHER_LEAD,
    url: "/guides/first-time-new-orleans-tours",
    type: "website",
  },
};

const FIRST_TIMER_FAQS = [
  {
    question: "What tour should a first-time visitor do first in New Orleans?",
    answer:
      "If you have a half-day, start with either a 3-hour air-conditioned city overview (to learn the French Quarter, Tremé, cemeteries, and Garden District) or a 4-hour covered swamp boat tour with French Quarter/CBD hotel pickup.",
  },
  {
    question: "Do I need a rental car for New Orleans tours?",
    answer:
      "No. French Quarter riverboats, evening walking tours, and Gray Line coaches meet centrally at 400 Toulouse Street, and select swamp and city tours offer hotel shuttle pickup. A rental car is mainly helpful if you are staying outside downtown and want the lower-cost $35/person self-drive covered swamp boat in Luling.",
  },
  {
    question: "Does 'transportation included' always mean hotel pickup?",
    answer:
      "No. Several Gray Line swamp, plantation, and combo excursions include round-trip highway coach transportation from 400 Toulouse Street in the French Quarter rather than hotel pickup. Check each card's Pickup / Meeting field before booking.",
  },
  {
    question: "Can I pair two New Orleans tours in one day?",
    answer:
      "Yes — a morning half-day city or swamp tour pairs well with the 7:00 PM Evening Jazz Cruise (6:00 PM boarding at 400 Toulouse Street) or a 2-hour evening French Quarter walk. If you want both a swamp boat and a River Road plantation on the same day, choose the 7 hour 45 minute combination rather than booking two separate half-day trips.",
  },
] as const;

const BREADCRUMBS: WnoBreadcrumbItem[] = [
  { name: "Home", path: "/" },
  { name: "Guides", path: "/guides" },
  { name: "First-Time Tour Matcher", path: "" },
];

export interface FirstTimeTourMatcherPageProps {
  searchParams?: Promise<Record<string, string | string[] | undefined>>;
}

export default async function FirstTimeNewOrleansToursPage(
  props: FirstTimeTourMatcherPageProps = {},
) {
  const resolvedSearchParams = props.searchParams ? await props.searchParams : undefined;
  const initialAnswers = parseMatcherSearchParams(resolvedSearchParams);

  const rawPortClaim = dccClaimSnapshot.claims.find(
    (claim) => claim.claimId === "port-nola-cruise-terminal-locations",
  );
  const todayIso = new Date().toISOString().slice(0, 10);
  const portNolaClaim: PortNolaClaimInfo | undefined = rawPortClaim
    ? {
        authorityName: rawPortClaim.authorityName,
        authorityUrl: rawPortClaim.authorityUrl,
        checkedAt: rawPortClaim.checkedAt,
        claimId: rawPortClaim.claimId,
        isCurrent:
          rawPortClaim.status === "verified" &&
          rawPortClaim.effectiveStatus === "verified" &&
          rawPortClaim.checkedAt <= todayIso &&
          rawPortClaim.nextCheckAt >= todayIso,
      }
    : undefined;

  const faqSchema = {
    "@context": "https://schema.org",
    "@type": "FAQPage",
    mainEntity: FIRST_TIMER_FAQS.map((item) => ({
      "@type": "Question",
      name: item.question,
      acceptedAnswer: {
        "@type": "Answer",
        text: item.answer,
      },
    })),
  };

  return (
    <div
      data-wno-surface="directory-warm"
      className="min-h-screen bg-[#faf6ee] text-[#1e1915]"
    >
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(faqSchema) }}
      />
      <WnoBreadcrumbs items={BREADCRUMBS} />

      {/* Compact Deep Cypress Hero keeping the 3-question matcher near the top on mobile & desktop */}
      <section className="wno-dir-hero relative isolate overflow-hidden">
        <div className="mx-auto max-w-6xl px-4 pb-7 pt-6 sm:px-6 sm:pb-9 sm:pt-10">
          <p className="text-[11px] font-bold uppercase tracking-[0.24em] !text-[#e4c17a]">
            First Trip to New Orleans · Pickup &amp; Schedule Matcher
          </p>
          <h1 className="mt-3 max-w-4xl font-serif text-3xl font-bold leading-tight !text-[#faf6ee] sm:text-5xl">
            {FIRST_TIMER_MATCHER_H1}
          </h1>
          <p className="mt-4 max-w-3xl text-base leading-relaxed !text-[#efe7d8] sm:text-lg">
            {FIRST_TIMER_MATCHER_LEAD}
          </p>
        </div>
      </section>

      <FirstTimerTourMatcherClient
        initialAnswers={initialAnswers}
        tours={FIRST_TIMER_VERIFIED_TOURS}
        portNolaClaim={portNolaClaim}
      />

      {/* First-Timer FAQ */}
      <section className="border-y border-[#1e1915]/12 bg-[#f4ecde] px-4 py-12 sm:px-6 sm:py-14">
        <div className="mx-auto max-w-6xl">
          <p className="text-xs font-bold uppercase tracking-[0.2em] text-[#8a6220]">
            Pickup &amp; Timing Basics
          </p>
          <h2 className="mt-2 font-serif text-2xl sm:text-3xl text-[#163828]">
            Questions First-Time Visitors Ask Before Booking
          </h2>
          <div className="mt-6 grid gap-5 md:grid-cols-2">
            {FIRST_TIMER_FAQS.map((item) => (
              <article
                key={item.question}
                className="wno-dir-card rounded-2xl border border-[#1e1915]/12 bg-[#fffdf9] p-5"
              >
                <h3 className="font-serif text-lg font-bold text-[#163828]">
                  {item.question}
                </h3>
                <p className="mt-2.5 text-sm leading-relaxed text-[#4a4138]">
                  {item.answer}
                </p>
              </article>
            ))}
          </div>
        </div>
      </section>

      {/* Internal Guide Navigation */}
      <section className="mx-auto max-w-6xl px-4 py-12 sm:px-6">
        <h2 className="font-serif text-2xl text-[#163828]">Keep Planning Your Trip</h2>
        <div className="mt-4 flex flex-wrap gap-3">
          <Link
            href="/guides/one-day-in-new-orleans-tours"
            className="rounded-full border border-[#1e1915]/20 bg-[#fffdf9] px-4 py-2 text-sm font-medium text-[#1e1915] hover:border-[#163828] transition"
          >
            One-day itinerary guide
          </Link>
          <Link
            href="/guides/4-hours-in-new-orleans"
            className="rounded-full border border-[#1e1915]/20 bg-[#fffdf9] px-4 py-2 text-sm font-medium text-[#1e1915] hover:border-[#163828] transition"
          >
            Tours for a 4-hour window
          </Link>
          <Link
            href="/guides/new-orleans-swamp-tour-without-a-car"
            className="rounded-full border border-[#1e1915]/20 bg-[#fffdf9] px-4 py-2 text-sm font-medium text-[#1e1915] hover:border-[#163828] transition"
          >
            Swamp tours without a car
          </Link>
          <Link
            href="/guides/new-orleans-without-a-car"
            className="rounded-full border border-[#1e1915]/20 bg-[#fffdf9] px-4 py-2 text-sm font-medium text-[#1e1915] hover:border-[#163828] transition"
          >
            Visiting New Orleans without a car
          </Link>
          <Link
            href="/guides/plan-new-orleans-tours"
            className="rounded-full border border-[#1e1915]/20 bg-[#fffdf9] px-4 py-2 text-sm font-medium text-[#1e1915] hover:border-[#163828] transition"
          >
            Step-by-step tour planning
          </Link>
          <Link
            href="/covered-swamp-boat-tours"
            className="rounded-full border border-[#1e1915]/20 bg-[#fffdf9] px-4 py-2 text-sm font-medium text-[#1e1915] hover:border-[#163828] transition"
          >
            Covered swamp boat tours
          </Link>
          <Link
            href="/jazz-music-tours"
            className="rounded-full border border-[#1e1915]/20 bg-[#fffdf9] px-4 py-2 text-sm font-medium text-[#1e1915] hover:border-[#163828] transition"
          >
            Jazz &amp; live-music tours
          </Link>
          <Link
            href="/french-quarter-welcome-stop"
            className="rounded-full border border-[#1e1915]/20 bg-[#fffdf9] px-4 py-2 text-sm font-medium text-[#1e1915] hover:border-[#163828] transition"
          >
            French Quarter welcome stop
          </Link>
          <Link
            href="/guides/things-to-do-in-new-orleans-today"
            className="rounded-full border border-[#1e1915]/20 bg-[#fffdf9] px-4 py-2 text-sm font-medium text-[#1e1915] hover:border-[#163828] transition"
          >
            Things to do today
          </Link>
          <Link
            href="/guides/tonight"
            className="rounded-full border border-[#1e1915]/20 bg-[#fffdf9] px-4 py-2 text-sm font-medium text-[#1e1915] hover:border-[#163828] transition"
          >
            What to do tonight
          </Link>
          <Link
            href="/tours"
            className="rounded-full border border-[#1e1915]/20 bg-[#fffdf9] px-4 py-2 text-sm font-medium text-[#1e1915] hover:border-[#163828] transition"
          >
            Full New Orleans tour catalog
          </Link>
          <Link
            href="/compare"
            className="rounded-full border border-[#1e1915]/20 bg-[#fffdf9] px-4 py-2 text-sm font-medium text-[#1e1915] hover:border-[#163828] transition"
          >
            All tour comparisons
          </Link>
          <Link
            href="/help-me-choose"
            className="wno-dir-primary-btn rounded-full bg-[#163828] px-4 py-2 text-sm font-bold text-[#faf6ee] hover:bg-[#6b2737] transition"
          >
            Help Me Choose
          </Link>
        </div>
      </section>
    </div>
  );
}
