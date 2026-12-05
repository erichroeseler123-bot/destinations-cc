"use client";

import React, { useState } from "react";
import Image from "next/image";
import Link from "next/link";
import {
  useViatorJuneauProducts,
  buildViatorBookingUrlWithPreferences,
  fetchViatorProductReviews,
} from "@/lib/viator/clientBridge";
import type {
  ViatorJuneauProduct,
  ViatorProductReviewsResponse,
  ViatorTravelerReview,
} from "@/lib/viator/types";
import { addPortDateListener, buildDatedOperatorUrl, readSharedPortDate, sharePortDate } from "@/lib/portDate";
import { buildJfdViatorHandoffUrl } from "../../lib/viator/handoff";

interface ViatorFeaturedToursProps {
  initialDate?: string | null;
  initialPassengerCount?: number | null;
  headline?: string;
  subhead?: string;
  className?: string;
  showHeader?: boolean;
  excludeProductCodes?: string[];
}

const FILTER_TABS: Array<{ label: string; value: "all" | "glacier_landing" | "dog_sledding" | "ice_trek" }> = [
  { label: "All Helicopter Tours", value: "all" },
  { label: "Glacier Landings", value: "glacier_landing" },
  { label: "Glacier Dog Sledding", value: "dog_sledding" },
  { label: "Ice Trek & Climb", value: "ice_trek" },
];

export default function ViatorFeaturedTours({
  initialDate = null,
  initialPassengerCount = null,
  headline = "Juneau Helicopter Excursions via Viator",
  subhead = "Compare glacier flights and dog sledding camps. Confirm dates, party size, current prices, and terms on the selected booking page.",
  className = "",
  showHeader = true,
  excludeProductCodes = [],
}: ViatorFeaturedToursProps) {
  const [selectedTab, setSelectedTab] = useState<"all" | "glacier_landing" | "dog_sledding" | "ice_trek">("all");
  const [dateFilter, setDateFilter] = useState<string>(initialDate || "");
  const [passengerCount, setPassengerCount] = useState<number>(
    initialPassengerCount && initialPassengerCount >= 1 && initialPassengerCount <= 12
      ? initialPassengerCount
      : 2,
  );

  React.useEffect(() => {
    const sharedDate = readSharedPortDate();
    if (sharedDate) setDateFilter(sharedDate);
    if (typeof window !== "undefined") {
      const sp = new URLSearchParams(window.location.search);
      const rawParty =
        sp.get("party_size") ||
        sp.get("travelers") ||
        sp.get("passengerCount") ||
        sp.get("passengers") ||
        sp.get("qty");
      const parsed = rawParty ? Number(rawParty) : NaN;
      if (Number.isInteger(parsed) && parsed >= 1 && parsed <= 12) {
        setPassengerCount(parsed);
      }
    }
    return addPortDateListener(setDateFilter);
  }, []);

  // Review modal state (client-fetched on demand; never in SSR HTML)
  const [activeReviewProduct, setActiveReviewProduct] = useState<ViatorJuneauProduct | null>(null);
  const [reviewsData, setReviewsData] = useState<ViatorProductReviewsResponse | null>(null);
  const [reviewsLoading, setReviewsLoading] = useState<boolean>(false);
  const [reviewsError, setReviewsError] = useState<string | null>(null);

  const { products, loading, isSettled, error, isLive, status, snapshotTimestamp, attribution, browseHref } =
    useViatorJuneauProducts({
      date: dateFilter || undefined,
      passengerCount,
      tourType: selectedTab,
    });

  const visibleProducts = products.filter((product) => {
    const codes = [product.productCode, product.viatorProductCode || ""].map((code) =>
      code.trim().toUpperCase(),
    );
    return !excludeProductCodes.some((code) => codes.includes(code.trim().toUpperCase()));
  });

  const handleOpenReviews = async (product: ViatorJuneauProduct) => {
    setActiveReviewProduct(product);
    setReviewsLoading(true);
    setReviewsError(null);
    try {
      const data = await fetchViatorProductReviews(product.productCode);
      setReviewsData(data);
    } catch {
      setReviewsError("Unable to load traveler reviews at this time.");
    } finally {
      setReviewsLoading(false);
    }
  };

  const handleCloseReviews = () => {
    setActiveReviewProduct(null);
    setReviewsData(null);
    setReviewsError(null);
  };

  return (
    <section
      id="viator-featured-tours"
      className={`jfd-viator-section ${className}`}
      aria-label="Viator Featured Helicopter Excursions"
    >
      <div className="jfd-viator-container">
        {/* Section Header */}
        {showHeader && (
          <div style={{ textAlign: "center", marginBottom: 28 }}>
            <div
              style={{
                display: "inline-flex",
                alignItems: "center",
                gap: 8,
                fontSize: "0.75rem",
                fontWeight: 800,
                letterSpacing: "0.12em",
                textTransform: "uppercase",
                color: "var(--accent, #f0b35b)",
                marginBottom: 10,
              }}
            >
              <span>Official Viator Partner</span>
              <span>·</span>
              <span>Tripadvisor Partner Network</span>
            </div>
            <h2
              style={{
                fontSize: "clamp(1.85rem, 3.8vw, 2.5rem)",
                fontWeight: 900,
                margin: "0 0 12px 0",
                color: "#ffffff",
                letterSpacing: "-0.02em",
                textShadow: "0 2px 12px rgba(0, 0, 0, 0.45)",
              }}
            >
              {headline}
            </h2>
            <p
              style={{
                maxWidth: 740,
                margin: "0 auto",
                fontSize: "1rem",
                lineHeight: 1.6,
                color: "rgba(228, 239, 246, 0.85)",
              }}
            >
              {subhead}
            </p>
          </div>
        )}

        {/* Filter Controls & Transparency Banner */}
        <div style={{ textAlign: "center", marginBottom: 32 }}>
          {/* Reference Snapshot Transparency Banner */}
          <div
            style={{
              display: "inline-flex",
              alignItems: "center",
              gap: 8,
              marginTop: 16,
              padding: "6px 16px",
              borderRadius: "999px",
              fontSize: "0.8rem",
              fontWeight: 500,
              background: "rgba(151, 211, 255, 0.12)",
              border: "1px solid rgba(151, 211, 255, 0.28)",
              color: "var(--ice, #9ed9ff)",
            }}
          >
            <span>ℹ️</span>
            <span>
              Verified Operator Tariffs (as of Nov 18, 2026) · Confirm calendar availability &amp; checkout total on provider page
            </span>
          </div>

          {/* Date & Filter Toolbar */}
          <div
            style={{
              display: "flex",
              flexWrap: "wrap",
              alignItems: "center",
              justifyContent: "center",
              gap: 12,
              marginTop: 24,
            }}
          >
            {/* Category Tabs */}
            <div
              role="tablist"
              aria-label="Tour Type Filter"
              style={{
                display: "inline-flex",
                flexWrap: "wrap",
                gap: 4,
                background: "rgba(4, 17, 27, 0.85)",
                border: "1px solid rgba(151, 211, 255, 0.22)",
                borderRadius: "999px",
                padding: 4,
                boxShadow: "0 2px 10px rgba(0, 0, 0, 0.25)",
              }}
            >
              {FILTER_TABS.map((tab) => {
                const active = selectedTab === tab.value;
                return (
                  <button
                    key={tab.value}
                    type="button"
                    role="tab"
                    aria-selected={active}
                    onClick={() => setSelectedTab(tab.value)}
                    style={{
                      border: "none",
                      background: active
                        ? "linear-gradient(135deg, #1b4f73, #256693)"
                        : "transparent",
                      color: active ? "#ffffff" : "rgba(228, 239, 246, 0.75)",
                      fontWeight: active ? 700 : 500,
                      fontSize: "0.85rem",
                      padding: "8px 16px",
                      borderRadius: "999px",
                      cursor: "pointer",
                      transition: "all 0.15s ease",
                      boxShadow: active ? "0 2px 8px rgba(0, 0, 0, 0.35)" : "none",
                    }}
                  >
                    {tab.label}
                  </button>
                );
              })}
            </div>

            {/* Date Picker Filter */}
            <div
              style={{
                display: "inline-flex",
                alignItems: "center",
                gap: 8,
                background: "rgba(4, 17, 27, 0.85)",
                border: "1px solid rgba(151, 211, 255, 0.22)",
                borderRadius: "999px",
                padding: "7px 16px",
                boxShadow: "0 2px 10px rgba(0, 0, 0, 0.25)",
              }}
            >
              <label
                htmlFor="viator-port-date"
                style={{
                  fontSize: "0.82rem",
                  color: "var(--ice, #9ed9ff)",
                  fontWeight: 700,
                  display: "flex",
                  alignItems: "center",
                  gap: 5,
                }}
              >
                <span>📅</span> Port Date:
              </label>
              <input
                id="viator-port-date"
                type="date"
                value={dateFilter}
                min="2027-05-01"
                max="2027-09-30"
                onChange={(e) => {
                  setDateFilter(e.target.value);
                  sharePortDate(e.target.value);
                }}
                style={{
                  background: "transparent",
                  border: "none",
                  color: "#ffffff",
                  fontSize: "0.85rem",
                  fontFamily: "inherit",
                  cursor: "pointer",
                  outline: "none",
                  colorScheme: "dark",
                }}
              />
              {dateFilter && (
                <button
                  type="button"
                  onClick={() => {
                    setDateFilter("");
                    sharePortDate("");
                  }}
                  aria-label="Clear date filter"
                  style={{
                    background: "transparent",
                    border: "none",
                    color: "var(--muted)",
                    cursor: "pointer",
                    fontSize: "0.9rem",
                    padding: "0 4px",
                  }}
                >
                  ✕
                </button>
              )}
            </div>

            {/* Passenger Count Selector */}
            <div
              style={{
                display: "inline-flex",
                alignItems: "center",
                gap: 8,
                background: "rgba(4, 17, 27, 0.85)",
                border: "1px solid rgba(151, 211, 255, 0.22)",
                borderRadius: "999px",
                padding: "7px 16px",
                boxShadow: "0 2px 10px rgba(0, 0, 0, 0.25)",
              }}
            >
              <label
                htmlFor="viator-passengers"
                style={{
                  fontSize: "0.82rem",
                  color: "var(--ice, #9ed9ff)",
                  fontWeight: 700,
                  display: "flex",
                  alignItems: "center",
                  gap: 5,
                }}
              >
                <span>👥</span> Travelers:
              </label>
              <select
                id="viator-passengers"
                value={passengerCount}
                onChange={(e) => setPassengerCount(parseInt(e.target.value, 10))}
                style={{
                  background: "transparent",
                  border: "none",
                  color: "#ffffff",
                  fontSize: "0.85rem",
                  fontFamily: "inherit",
                  cursor: "pointer",
                  outline: "none",
                  colorScheme: "dark",
                }}
              >
                {[1, 2, 3, 4, 5, 6].map((num) => (
                  <option key={num} value={num} style={{ background: "#081c2a", color: "#ffffff" }}>
                    {num} {num === 1 ? "Guest" : "Guests"}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div
            aria-live="polite"
            style={{
              position: "absolute",
              width: 1,
              height: 1,
              padding: 0,
              margin: -1,
              overflow: "hidden",
              clip: "rect(0, 0, 0, 0)",
              whiteSpace: "nowrap",
              border: 0,
            }}
          >
            {loading
              ? "Loading Juneau excursions..."
              : error
                ? "Unable to load live Viator inventory for the selected filters."
                : isSettled
                  ? `Showing ${products.length} Juneau excursion${products.length === 1 ? "" : "s"} for ${passengerCount} ${passengerCount === 1 ? "guest" : "guests"}${dateFilter ? ` on ${dateFilter}` : ""}.`
                  : ""}
          </div>

          {/* Honest Availability Disclaimer */}
          <p
            style={{
              fontSize: "0.8rem",
              color: "rgba(158, 217, 255, 0.72)",
              margin: "14px auto 0",
              maxWidth: 680,
              lineHeight: 1.5,
            }}
          >
            Your selections help narrow your tour choices here. Confirm or re-enter your date and party size on the booking provider’s page before reserving.
          </p>
        </div>

      {/* Loading Skeleton */}
      {loading && (
        <div
          style={{
            display: "grid",
            gridTemplateColumns: "repeat(auto-fill, minmax(min(100%, 280px), 1fr))",
            gap: 24,
          }}
        >
          {[1, 2, 3, 4].map((i) => (
            <div
              key={i}
              style={{
                height: 440,
                borderRadius: "var(--radius-lg, 24px)",
                background: "rgba(7, 24, 36, 0.5)",
                border: "1px solid var(--line, rgba(151, 211, 255, 0.15))",
                animation: "pulse 1.5s infinite",
              }}
            />
          ))}
        </div>
      )}

      {/* Error Notice */}
      {error && !loading && (
        <div
          style={{
            textAlign: "center",
            padding: 32,
            background: "rgba(239, 68, 68, 0.1)",
            border: "1px solid rgba(239, 68, 68, 0.3)",
            borderRadius: "var(--radius-md, 18px)",
            color: "#fca5a5",
          }}
        >
          <p style={{ margin: "0 0 12px 0" }}>Unable to load live Viator inventory.</p>
          <a
            href={browseHref}
            target="_blank"
            rel="noopener noreferrer"
            className="button button-secondary"
            style={{ fontSize: "0.85rem" }}
          >
            Browse all Juneau tours directly on Viator →
          </a>
        </div>
      )}

      {/* Schedule Availability Notice Banner */}
      {isSettled && !isLive && products.length > 0 && (
        <div
          style={{
            display: "flex",
            flexWrap: "wrap",
            alignItems: "center",
            justifyContent: "space-between",
            gap: 12,
            padding: "12px 18px",
            borderRadius: "var(--radius-md, 18px)",
            background: "rgba(240, 179, 91, 0.12)",
            border: "1px solid rgba(240, 179, 91, 0.3)",
            marginBottom: 24,
            fontSize: "0.85rem",
            color: "var(--text, #ffffff)",
          }}
        >
          <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
            <span style={{ fontSize: "1rem" }}>🚁</span>
            <span>
              <strong>Direct Operator Flight Inventory:</strong> Compare verified Juneau operator flight profiles below. Live real-time departure times, passenger space, and instant bookings are verified and confirmed directly on the official reservation calendar.
            </span>
          </div>
          <Link
            href="/helicopter-waitlist"
            style={{
              color: "var(--accent, #f0b35b)",
              fontWeight: 800,
              textDecoration: "none",
              whiteSpace: "nowrap",
            }}
          >
            Waitlist Seat Alerts &rarr;
          </Link>
        </div>
      )}

      {/* Product Cards Grid */}
      {isSettled && products.length > 0 && (
        <div
          style={{
            display: "grid",
            gridTemplateColumns: "repeat(auto-fill, minmax(min(100%, 280px), 1fr))",
            gap: 24,
          }}
        >
          {visibleProducts.map((product) => (
            <TourCard
              key={product.id}
              product={product}
              selectedDate={dateFilter}
              passengerCount={passengerCount}
              onOpenReviews={() => handleOpenReviews(product)}
            />
          ))}
        </div>
      )}

      {/* Off-Season / Seasonally Unavailable Notice with Priority Waitlist CTA */}
      {isSettled && visibleProducts.length === 0 && (
        <div
          style={{
            background: "linear-gradient(180deg, rgba(8, 28, 42, 0.95) 0%, rgba(5, 18, 28, 0.98) 100%)",
            border: "1px solid var(--line, rgba(151, 211, 255, 0.25))",
            borderRadius: "var(--radius-lg, 24px)",
            padding: "36px 32px",
            textAlign: "center",
            maxWidth: 780,
            margin: "0 auto",
            boxShadow: "0 20px 40px -15px rgba(0, 0, 0, 0.5)",
          }}
        >
          <div
            style={{
              display: "inline-flex",
              alignItems: "center",
              gap: 8,
              background: "rgba(240, 179, 91, 0.15)",
              border: "1px solid rgba(240, 179, 91, 0.35)",
              color: "var(--accent, #f0b35b)",
              fontSize: "0.75rem",
              fontWeight: 800,
              letterSpacing: "0.08em",
              textTransform: "uppercase",
              padding: "5px 14px",
              borderRadius: "999px",
              marginBottom: 14,
            }}
          >
            <span>2027 Alaska Season</span>
          </div>

          <h3
            style={{
              fontSize: "clamp(1.4rem, 3.2vw, 1.85rem)",
              fontWeight: 900,
              color: "#ffffff",
              lineHeight: 1.25,
              margin: "0 0 10px",
            }}
          >
            2027 Glacier Flights Opening Soon
          </h3>

          <p
            style={{
              fontSize: "0.95rem",
              color: "rgba(228, 239, 246, 0.85)",
              lineHeight: 1.55,
              maxWidth: 580,
              margin: "0 auto 20px",
            }}
          >
            Juneau operators (TEMSCO, Coastal, NorthStar) load summer flight schedules in rolling waves. Join our priority alerts to get notified the minute seats drop.
          </p>

          <div
            style={{
              display: "flex",
              flexWrap: "wrap",
              justifyContent: "center",
              gap: 12,
            }}
          >
            <Link
              href="/helicopter-waitlist"
              className="button button-primary"
              style={{
                padding: "12px 24px",
                fontSize: "0.92rem",
                fontWeight: 800,
              }}
            >
              Join 2027 Availability Alerts &rarr;
            </Link>

            <a
              href="https://www.lastfrontiershoreexcursions.com/ports/juneau/whale-watching"
              className="button button-secondary"
              style={{
                padding: "12px 20px",
                fontSize: "0.92rem",
              }}
            >
              Explore Backup Whale Tours ↗
            </a>
          </div>
        </div>
      )}

      {/* Attribution Footer */}
      <div
        style={{
          marginTop: 36,
          padding: "16px 20px",
          background: "rgba(7, 24, 36, 0.6)",
          border: "1px solid var(--line, rgba(151, 211, 255, 0.15))",
          borderRadius: "var(--radius-md, 18px)",
          display: "flex",
          flexWrap: "wrap",
          alignItems: "center",
          justifyContent: "space-between",
          gap: 12,
          fontSize: "0.82rem",
          color: "var(--muted, rgba(228, 239, 246, 0.78))",
        }}
      >
        <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
          <span
            style={{
              fontWeight: 800,
              color: "#34d399",
              letterSpacing: "0.05em",
            }}
          >
            VIATOR · TRIPADVISOR
          </span>
          <span>
            {attribution?.notice ||
              "Total review count, ratings, and supplier photos provided via Viator Partner API."}
          </span>
        </div>

        {!excludeProductCodes.some((code) => code.trim().toUpperCase() === "6251SHOREXICEWALK") && (
        <a
          href={buildJfdViatorHandoffUrl(browseHref, {
            productCode: "juneau-helicopter-browse",
            campaign: "jfd-viator-featured-browse",
            date: dateFilter || null,
            partySize: passengerCount,
          })}
          target="_blank"
          rel="noopener noreferrer"
          style={{
            color: "var(--ice, #9ed9ff)",
            fontWeight: 700,
            textDecoration: "none",
            display: "inline-flex",
            alignItems: "center",
            gap: 4,
          }}
        >
          <span>View all Juneau inventory on Viator</span>
          <span>&rarr;</span>
        </a>
        )}
      </div>

      {/* Review Modal (Phase 2 Protected Content - On Demand Only) */}
      {activeReviewProduct && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={`Traveler reviews for ${activeReviewProduct.title}`}
          data-nosnippet="true"
          style={{
            position: "fixed",
            inset: 0,
            zIndex: 1000,
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            padding: 20,
            background: "rgba(0, 0, 0, 0.75)",
            backdropFilter: "blur(8px)",
          }}
          onClick={handleCloseReviews}
        >
          <div
            style={{
              width: "100%",
              maxWidth: 640,
              maxHeight: "85vh",
              overflowY: "auto",
              background: "#081c2a",
              border: "1px solid var(--line, rgba(151, 211, 255, 0.2))",
              borderRadius: "var(--radius-lg, 24px)",
              padding: 24,
              color: "var(--text, #eef6fb)",
              boxShadow: "0 25px 50px -12px rgba(0, 0, 0, 0.5)",
            }}
            onClick={(e) => e.stopPropagation()}
          >
            {/* Modal Header */}
            <div
              style={{
                display: "flex",
                alignItems: "flex-start",
                justifyContent: "space-between",
                gap: 16,
                paddingBottom: 16,
                borderBottom: "1px solid var(--line)",
              }}
            >
              <div>
                <div style={{ fontSize: "0.75rem", textTransform: "uppercase", color: "var(--accent)" }}>
                  Traveler Reviews &amp; Photos
                </div>
                <h3 style={{ margin: "4px 0 0 0", fontSize: "1.2rem", fontWeight: 800 }}>
                  {activeReviewProduct.title}
                </h3>
              </div>
              <button
                type="button"
                onClick={handleCloseReviews}
                style={{
                  background: "transparent",
                  border: "none",
                  color: "var(--muted)",
                  fontSize: "1.4rem",
                  cursor: "pointer",
                  padding: "0 4px",
                }}
              >
                ✕
              </button>
            </div>

            {/* Modal Body */}
            <div style={{ padding: "16px 0" }}>
              {reviewsLoading && (
                <div style={{ textAlign: "center", padding: "32px 0", color: "var(--muted)" }}>
                  Loading reviews and traveler photos...
                </div>
              )}

              {reviewsError && (
                <div style={{ color: "#fca5a5", textAlign: "center", padding: "20px 0" }}>
                  {reviewsError}
                </div>
              )}

              {!reviewsLoading && reviewsData && (
                <div style={{ display: "flex", flexDirection: "column", gap: 20 }}>
                  {reviewsData.reviews.length === 0 ? (
                    <p style={{ color: "var(--muted)", textAlign: "center" }}>
                      No traveler reviews found for this excursion.
                    </p>
                  ) : (
                    reviewsData.reviews.map((rev) => (
                      <div
                        key={rev.reviewId}
                        style={{
                          background: "rgba(7, 24, 36, 0.6)",
                          border: "1px solid var(--line)",
                          borderRadius: 14,
                          padding: 16,
                        }}
                      >
                        <div
                          style={{
                            display: "flex",
                            alignItems: "center",
                            justifyContent: "space-between",
                            marginBottom: 8,
                          }}
                        >
                          <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                            <span style={{ color: "#fbbf24", fontWeight: 800 }}>
                              {"★".repeat(rev.rating)}
                            </span>
                            <span style={{ fontWeight: 700, fontSize: "0.9rem" }}>{rev.author}</span>
                          </div>
                          <span style={{ fontSize: "0.75rem", color: "var(--muted)" }}>
                            {rev.publishedDate}
                          </span>
                        </div>

                        {rev.title && (
                          <div style={{ fontWeight: 700, fontSize: "0.95rem", marginBottom: 6 }}>
                            {rev.title}
                          </div>
                        )}

                        <p
                          style={{
                            fontSize: "0.88rem",
                            lineHeight: 1.55,
                            color: "var(--muted)",
                            margin: "0 0 12px 0",
                          }}
                        >
                          {rev.text}
                        </p>

                        {/* Traveler-submitted photos attached to review */}
                        {rev.travelerPhotos && rev.travelerPhotos.length > 0 && (
                          <div style={{ marginTop: 10 }}>
                            <div
                              style={{
                                fontSize: "0.72rem",
                                fontWeight: 700,
                                color: "var(--ice)",
                                marginBottom: 6,
                              }}
                            >
                              Traveler Photo:
                            </div>
                            <div style={{ display: "flex", gap: 10, flexWrap: "wrap" }}>
                              {rev.travelerPhotos.map((photo, pIdx) => (
                                <div
                                  key={pIdx}
                                  style={{
                                    position: "relative",
                                    width: 140,
                                    height: 95,
                                    borderRadius: 8,
                                    overflow: "hidden",
                                    border: "1px solid var(--line)",
                                  }}
                                >
                                  <Image
                                    src={photo.url}
                                    alt={photo.caption || "Traveler photo from Juneau excursion"}
                                    fill
                                    sizes="140px"
                                    style={{ objectFit: "cover" }}
                                  />
                                </div>
                              ))}
                            </div>
                          </div>
                        )}
                      </div>
                    ))
                  )}

                  {/* Mandatory Review Attribution */}
                  <div
                    style={{
                      fontSize: "0.75rem",
                      color: "var(--muted)",
                      textAlign: "center",
                      paddingTop: 10,
                      borderTop: "1px solid var(--line)",
                    }}
                  >
                    {reviewsData.attribution}
                  </div>
                </div>
              )}
            </div>

            {/* Modal CTA */}
            <div
              style={{
                display: "flex",
                justifyContent: "flex-end",
                paddingTop: 16,
                borderTop: "1px solid var(--line)",
              }}
            >
              <a
                href={buildJfdViatorHandoffUrl(
                  buildViatorBookingUrlWithPreferences(
                    activeReviewProduct.bookHref,
                    dateFilter,
                    passengerCount
                  ),
                  {
                    productCode: activeReviewProduct.productCode,
                    campaign: `jfd-review-modal-${activeReviewProduct.productCode}`,
                    date: dateFilter || null,
                    partySize: passengerCount,
                  }
                )}
                target="_blank"
                rel="noopener noreferrer"
                className="button button-primary"
                style={{ fontSize: "0.85rem", padding: "10px 18px" }}
              >
                Check Dates on Viator &rarr;
              </a>
            </div>
          </div>
        </div>
      )}
      </div>
    </section>
  );
}

export function TourCard({
  product,
  selectedDate,
  passengerCount,
  onOpenReviews,
}: {
  product: ViatorJuneauProduct;
  selectedDate: string;
  passengerCount: number;
  onOpenReviews: () => void;
}) {
  const [imgError, setImgError] = useState(false);

  // Preserve full API-returned URL with PID, MCID, etc., while routing via /go/commerce/handoff
  const finalBookingUrl = buildViatorBookingUrlWithPreferences(
    product.bookHref,
    selectedDate,
    passengerCount
  );
  const primaryBookingUrl = buildJfdViatorHandoffUrl(finalBookingUrl, {
    productCode: product.productCode,
    campaign: `jfd-tour-card-${product.productCode}`,
    date: selectedDate || null,
    partySize: passengerCount,
  });
  const categoryLabel =
    product.tourType === "dog_sledding"
      ? "Glacier dog sledding"
      : product.tourType === "ice_trek"
        ? "Guided glacier trek"
        : "Glacier landing";

  return (
    <article
      style={{
        display: "flex",
        flexDirection: "column",
        background: "linear-gradient(180deg, rgba(8, 28, 42, 0.95) 0%, rgba(5, 18, 28, 0.98) 100%)",
        border: "1px solid var(--line, rgba(151, 211, 255, 0.15))",
        borderRadius: "var(--radius-lg, 24px)",
        overflow: "hidden",
        transition: "transform 0.2s ease, box-shadow 0.2s ease",
      }}
    >
      {/* Supplier Photo Container */}
      <div
        style={{
          position: "relative",
          width: "100%",
          aspectRatio: "16 / 10",
          backgroundColor: "#061521",
          overflow: "hidden",
        }}
      >
        {product.imageUrl && !imgError ? (
          <Image
            src={product.imageUrl}
            alt={product.imageAlt || `${product.title} - ${product.supplierName || "Juneau Excursion"}`}
            fill
            sizes="(max-width: 768px) 100vw, (max-width: 1200px) 50vw, 33vw"
            style={{
              objectFit: "cover",
              transition: "transform 0.3s ease",
            }}
            onError={() => setImgError(true)}
          />
        ) : (
          <div
            style={{
              position: "absolute",
              inset: 0,
              display: "flex",
              flexDirection: "column",
              alignItems: "center",
              justifyContent: "center",
              padding: "24px",
              background:
                product.tourType === "dog_sledding"
                  ? "radial-gradient(circle at 72% 25%, rgba(151, 211, 255, 0.28), transparent 28%), linear-gradient(145deg, #174a68 0%, #0a2639 52%, #061521 100%)"
                  : "radial-gradient(circle at 72% 25%, rgba(240, 179, 91, 0.22), transparent 28%), linear-gradient(145deg, #174a68 0%, #0a2639 52%, #061521 100%)",
              color: "#97d3ff",
              textAlign: "center",
            }}
          >
            <span
              aria-hidden="true"
              style={{
                fontSize: "2.2rem",
                lineHeight: 1,
                marginBottom: 14,
                filter: "drop-shadow(0 5px 10px rgba(0,0,0,.35))",
              }}
            >
              {product.tourType === "dog_sledding" ? "❄" : "🚁"}
            </span>
            <span
              style={{
                fontSize: "0.72rem",
                fontWeight: 900,
                color: "#ffd28a",
                letterSpacing: "0.12em",
                textTransform: "uppercase",
              }}
            >
              {product.supplierName || "Juneau Flight Operator"}
            </span>
            <span style={{ fontSize: "1.12rem", color: "#ffffff", fontWeight: 900, marginTop: 7 }}>
              {categoryLabel}
            </span>
            <span style={{ fontSize: "0.74rem", color: "#c6dcea", marginTop: 7 }}>
              Operator profile
            </span>
          </div>
        )}

        {/* Badges Overlay */}
        <div
          style={{
            position: "absolute",
            top: 12,
            left: 12,
            display: "flex",
            flexDirection: "column",
            gap: 6,
            zIndex: 2,
          }}
        >
          {product.badges.slice(0, 2).map((badge, idx) => (
            <span
              key={idx}
              style={{
                fontSize: "0.72rem",
                fontWeight: 800,
                letterSpacing: "0.04em",
                textTransform: "uppercase",
                padding: "4px 8px",
                borderRadius: 8,
                background: "rgba(4, 17, 27, 0.85)",
                backdropFilter: "blur(6px)",
                color: "var(--accent, #f0b35b)",
                border: "1px solid rgba(255, 255, 255, 0.15)",
              }}
            >
              {badge}
            </span>
          ))}
        </div>

        {/* Operator Tag */}
        {product.supplierName && (
          <div
            style={{
              position: "absolute",
              bottom: 10,
              right: 12,
              fontSize: "0.72rem",
              fontWeight: 700,
              padding: "3px 8px",
              borderRadius: 6,
              background: "rgba(4, 17, 27, 0.82)",
              color: "#ffffff",
              backdropFilter: "blur(4px)",
            }}
          >
            {product.supplierName}
          </div>
        )}
      </div>

      {/* Content Body */}
      <div
        style={{
          padding: 20,
          display: "flex",
          flexDirection: "column",
          flex: 1,
        }}
      >
        {/* Rating and Reviews or source status */}
        <div
          style={{
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            fontSize: "0.85rem",
            marginBottom: 8,
            minHeight: 24,
          }}
        >
          {product.rating != null ? (
            <>
              <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
                <span style={{ color: "#fbbf24", fontWeight: 800 }}>★</span>
                <span style={{ fontWeight: 800, color: "#ffffff" }}>{product.rating.toFixed(1)}</span>
                <span style={{ color: "var(--muted, rgba(228, 239, 246, 0.78))" }}>
                  ({product.reviewCount} reviews)
                </span>
              </div>

              <button
                type="button"
                onClick={onOpenReviews}
                style={{
                  background: "transparent",
                  border: "none",
                  color: "var(--ice, #9ed9ff)",
                  fontSize: "0.78rem",
                  fontWeight: 600,
                  cursor: "pointer",
                  textDecoration: "underline",
                  padding: 0,
                }}
              >
                Read reviews
              </button>
            </>
          ) : (
            <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
              <span
                style={{
                  color: "var(--ice, #9ed9ff)",
                  fontSize: "0.75rem",
                  fontWeight: 700,
                  letterSpacing: "0.04em",
                  textTransform: "uppercase",
                }}
              >
                ✓ Operator-published details
              </span>
            </div>
          )}
        </div>

        {/* Tour Title */}
        <h3
          style={{
            fontSize: "1.08rem",
            fontWeight: 800,
            lineHeight: 1.35,
            margin: "0 0 8px 0",
            color: "var(--text, #eef6fb)",
          }}
        >
          {product.title}
        </h3>

        {/* Description Snippet */}
        {product.description && (
          <p
            style={{
              fontSize: "0.88rem",
              lineHeight: 1.5,
              color: "var(--muted, rgba(228, 239, 246, 0.78))",
              margin: "0 0 14px 0",
              display: "-webkit-box",
              WebkitLineClamp: 2,
              WebkitBoxOrient: "vertical",
              overflow: "hidden",
            }}
          >
            {product.description}
          </p>
        )}

        {/* Highlights: Duration, Shuttle, & Cancellation Policy */}
        <div
          style={{
            display: "flex",
            flexDirection: "column",
            gap: 6,
            fontSize: "0.8rem",
            color: "var(--muted)",
            marginTop: "auto",
            paddingTop: 12,
            borderTop: "1px solid var(--line, rgba(151, 211, 255, 0.15))",
            marginBottom: 16,
          }}
        >
          {product.durationLabel && (
            <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
              <span>⏱</span>
              <span>{product.durationLabel} tour duration · add your ship-return buffer</span>
            </div>
          )}
          <div style={{ display: "flex", alignItems: "center", gap: 6, color: "var(--ice, #9ed9ff)" }}>
            <span>🚐</span>
            <span>Confirm departure slot, passenger weight tier, and ship details in Viator</span>
          </div>
          <div style={{ display: "flex", alignItems: "center", gap: 6, color: "#86efac" }}>
            <span>✓</span>
            <span>{product.cancellationPolicy}</span>
          </div>
          {product.worryFreeSummary && (
            <div style={{ fontSize: "0.74rem", color: "#a7f3d0", lineHeight: 1.4, marginTop: 4 }}>
              🛡️ {product.worryFreeSummary}{" "}
              {product.worryFreeTermsUrl && (
                <a
                  href={product.worryFreeTermsUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  style={{ color: "#6ee7b7", textDecoration: "underline" }}
                >
                  Viator Terms §20 ↗
                </a>
              )}
            </div>
          )}
        </div>

        {/* Price & Primary Checkout Options */}
        <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
          {product.priceDisclaimer && (
            <p style={{ margin: 0, color: "var(--muted)", fontSize: "0.73rem", lineHeight: 1.45 }}>
              {product.priceDisclaimer}
            </p>
          )}
          <div
            style={{
              display: "flex",
              alignItems: "center",
              justifyContent: "space-between",
              gap: 12,
            }}
          >
            <div>
              <div style={{ fontSize: "0.7rem", textTransform: "uppercase", color: "var(--muted)" }}>
                Direct Base (as of Nov 18, 2026)
              </div>
              <div
                style={{
                  fontSize: product.priceFrom != null ? "1.15rem" : "0.88rem",
                  fontWeight: 800,
                  color: "var(--accent-strong, #ffd596)",
                  letterSpacing: product.priceFrom != null ? "normal" : "-0.01em",
                }}
              >
                {product.priceFrom != null
                  ? `${product.currency === "USD" ? "$" : ""}${product.priceFrom}`
                  : (product.priceLabel || "Check current operator price")}
              </div>
            </div>

            <a
              href={primaryBookingUrl}
              target="_blank"
              rel="noopener noreferrer"
              aria-label={`Check availability for ${product.title} on Viator`}
              style={{
                display: "inline-flex",
                alignItems: "center",
                justifyContent: "center",
                gap: 6,
                padding: "10px 18px",
                borderRadius: "var(--radius-md, 18px)",
                background: "linear-gradient(135deg, var(--accent, #f0b35b), #df9b3a)",
                color: "#082134",
                fontWeight: 800,
                fontSize: "0.85rem",
                textDecoration: "none",
                boxShadow: "0 4px 14px rgba(240, 179, 91, 0.25)",
                transition: "transform 0.15s ease",
              }}
            >
              <span>
                {selectedDate
                  ? `Check ${selectedDate.slice(5)} on Viator`
                  : "Check Dates on Viator"}
              </span>
              <span>&rarr;</span>
            </a>
          </div>

          {/* Exact-link note and availability watch */}
          <div
            style={{
              display: "flex",
              alignItems: "center",
              justifyContent: "space-between",
              flexWrap: "wrap",
              gap: 8,
              paddingTop: 8,
              borderTop: "1px dashed var(--line, rgba(151, 211, 255, 0.15))",
            }}
          >
            <span style={{ fontSize: "0.76rem", color: "var(--ice, #9ed9ff)", fontWeight: 700 }}>
              ↗ Confirm final price and availability in Viator
            </span>

            {product.operatorSourceHref && (
              <a
                href={product.operatorSourceHref}
                target="_blank"
                rel="noopener noreferrer"
                style={{ fontSize: "0.73rem", color: "var(--muted)", textUnderlineOffset: 3 }}
              >
                Source: {product.operatorSourceLabel || "operator page"} · verified Nov. 18, 2026
              </a>
            )}

            <Link
              href={`/helicopter-waitlist?tour=${encodeURIComponent(product.productCode)}${selectedDate ? `&date=${encodeURIComponent(selectedDate)}` : ""}`}
              style={{
                fontSize: "0.76rem",
                color: "var(--accent, #f0b35b)",
                fontWeight: 700,
                textDecoration: "none",
                display: "inline-flex",
                alignItems: "center",
                gap: 4,
                marginLeft: "auto",
              }}
            >
              <span>🔔 Seat Drop Alert &rarr;</span>
            </Link>
          </div>
        </div>
      </div>
    </article>
  );
}
