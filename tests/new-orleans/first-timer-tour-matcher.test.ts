import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import {
  FIRST_TIMER_MATCHER_H1,
  FIRST_TIMER_MATCHER_LEAD,
  FIRST_TIMER_MATCHER_PAGE_SLUG,
  FIRST_TIMER_MATCHER_TITLE,
  FIRST_TIMER_VERIFIED_TOURS,
  RENTAL_CAR_OPTIONS,
  STAY_AREA_OPTIONS,
  TIME_WINDOW_OPTIONS,
  evaluateFirstTimerMatcher,
  parseMatcherSearchParams,
} from "../../app/new-orleans/first-time-new-orleans-tours/firstTimerMatcherData";
import { metadata as wnoFirstTimeMetadata } from "../../apps/welcometoneworleanstours/app/guides/first-time-new-orleans-tours/page";
import { isHeldProduct } from "../../app/new-orleans/data/truthPolicy";
import { getExpectedFareHarborAsn } from "../../app/new-orleans/lib/fareHarborAttribution";

test("First-Timer Tour Matcher search presentation, tour truth, affiliate links, and ranking", async (t) => {
  await t.test("1. Search presentation matches exact title, H1, lead copy, and canonical", () => {
    assert.equal(
      wnoFirstTimeMetadata.title,
      "New Orleans Tour Matcher for First-Time Visitors (Pickup & Schedule)",
    );
    assert.equal(FIRST_TIMER_MATCHER_TITLE, wnoFirstTimeMetadata.title);
    assert.equal(
      FIRST_TIMER_MATCHER_H1,
      "New Orleans Tour Matcher for First-Time Visitors",
    );
    assert.equal(
      FIRST_TIMER_MATCHER_LEAD,
      "Answer three quick questions about your hotel location, car access, and schedule to match with verified local swamp, jazz, and French Quarter tours.",
    );
    assert.equal(
      (wnoFirstTimeMetadata.alternates as { canonical?: string })?.canonical,
      "/guides/first-time-new-orleans-tours",
    );
    assert.equal(FIRST_TIMER_MATCHER_PAGE_SLUG, "first-time-new-orleans-tours");
  });

  await t.test("2. Verified tour cards contain 6–8 non-held tours with preserved affiliate parameters and explicit unverified markers", () => {
    assert.ok(
      FIRST_TIMER_VERIFIED_TOURS.length >= 6 && FIRST_TIMER_VERIFIED_TOURS.length <= 8,
      `Expected 6–8 verified tours, got ${FIRST_TIMER_VERIFIED_TOURS.length}`,
    );

    const hasUnverifiedScheduleMarked = FIRST_TIMER_VERIFIED_TOURS.some(
      (tour) => tour.schedule.status === "unverified",
    );
    assert.equal(hasUnverifiedScheduleMarked, true);

    for (const tour of FIRST_TIMER_VERIFIED_TOURS) {
      assert.equal(isHeldProduct(tour.slug), false, `${tour.slug} must not be a held product`);
      assert.ok(tour.tourName.length > 0);
      assert.ok(tour.price.value.length > 0);
      assert.ok(tour.pickup.value.length > 0);
      assert.ok(tour.schedule.value.length > 0);
      assert.ok(tour.duration.value.length > 0);
      assert.ok(tour.unknownOrConfirmItems.length > 0, `${tour.slug} must disclose unverified/confirm items`);
      assert.ok(tour.detailHref.includes(`/tours/${tour.slug}`), `${tour.slug} detailHref invalid`);

      if (tour.partner === "viator") {
        assert.ok(
          tour.bookingHref.startsWith("/api/v1/ads/click?"),
          `${tour.slug} Viator link must use /api/v1/ads/click`,
        );
        const u = new URL(tour.bookingHref, "https://www.welcometoneworleanstours.com");
        assert.ok(u.searchParams.get("offer"), "Viator click link must preserve offer");
        assert.ok(u.searchParams.get("placementId"), "Viator click link must preserve placementId");
      } else {
        assert.ok(tour.fareHarbor, `${tour.slug} must define fareHarbor props`);
        const u = new URL(tour.bookingHref);
        assert.equal(u.hostname, "fareharbor.com");
        assert.equal(
          u.searchParams.get("asn"),
          getExpectedFareHarborAsn(tour.fareHarbor.shortname, "aktourcenter"),
        );
        assert.equal(u.searchParams.get("full-items"), "yes");
        assert.ok(u.searchParams.get("ref"), `${tour.slug} must preserve FareHarbor ref parameter`);
        if (tour.fareHarbor.shortname === "neworleanssteamboatcompany") {
          assert.equal(u.searchParams.get("ref"), "WelcomeToNewOrleansTours");
        }
        if (tour.slug === "covered-tour-boat") {
          assert.equal(u.searchParams.get("ref"), "wno-ragin-cajun-covered-boat");
        }
      }
    }
  });

  await t.test("3. All 24 matcher combinations highlight 2–3 matches and preserve full list access", () => {
    const initialEval = evaluateFirstTimerMatcher({
      stayArea: null,
      hasRentalCar: null,
      timeWindow: null,
    });
    assert.equal(initialEval.isComplete, false);
    assert.equal(initialEval.orderedAllTours.length, FIRST_TIMER_VERIFIED_TOURS.length);

    for (const stay of STAY_AREA_OPTIONS) {
      for (const car of RENTAL_CAR_OPTIONS) {
        for (const time of TIME_WINDOW_OPTIONS) {
          const res = evaluateFirstTimerMatcher({
            stayArea: stay.value,
            hasRentalCar: car.value,
            timeWindow: time.value,
          });
          assert.equal(res.isComplete, true);
          assert.ok(
            res.topMatches.length >= 2 && res.topMatches.length <= 3,
            `${stay.value}/${car.value}/${time.value}: expected 2–3 top matches, got ${res.topMatches.length}`,
          );
          assert.equal(
            res.topMatches.length + res.remainingTours.length,
            FIRST_TIMER_VERIFIED_TOURS.length,
            "Top matches + remaining tours must always equal full verified tour count",
          );

          if (time.value === "evening") {
            assert.deepEqual(
              res.topMatches.map((m) => m.tour.slug),
              ["evening-jazz-cruise", "ghosts-spirits-walking-tour"],
            );
          }
        }
      }
    }

    // Specific scenario checks
    const fqNoCarHalfDay = evaluateFirstTimerMatcher({
      stayArea: "french-quarter",
      hasRentalCar: "no",
      timeWindow: "half-day",
    });
    assert.equal(
      fqNoCarHalfDay.topMatches[0]?.tour.slug,
      "louisiana-tour-company-swamp-tour-hotel-pickup",
    );

    const outsideWithCarHalfDay = evaluateFirstTimerMatcher({
      stayArea: "outside-downtown",
      hasRentalCar: "yes",
      timeWindow: "half-day",
    });
    assert.equal(outsideWithCarHalfDay.topMatches[0]?.tour.slug, "covered-tour-boat");

    const parsed = parseMatcherSearchParams({
      stay: "Cruise-Port",
      car: "no",
      time: "full-day",
    });
    assert.deepEqual(parsed, {
      stayArea: "cruise-port",
      hasRentalCar: "no",
      timeWindow: "full-day",
    });
  });

  await t.test("4. Client component wires all four required measurement events", () => {
    const clientSource = fs.readFileSync(
      path.join(
        process.cwd(),
        "app/new-orleans/first-time-new-orleans-tours/FirstTimerTourMatcherClient.tsx",
      ),
      "utf8",
    );
    for (const eventName of [
      "matcher_start",
      "matcher_complete",
      "tour_card_expand",
      "affiliate_outbound_click",
    ]) {
      assert.ok(
        clientSource.includes(`"${eventName}"`),
        `Missing measurement event: ${eventName}`,
      );
    }
    for (const paramKey of ["page_slug", "tour_name", "match_source", "partner"]) {
      assert.ok(
        clientSource.includes(paramKey),
        `Missing measurement parameter: ${paramKey}`,
      );
    }
  });
});
