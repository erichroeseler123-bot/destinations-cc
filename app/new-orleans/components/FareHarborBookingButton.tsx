"use client";

import React, { useCallback, useEffect, useMemo, useRef } from "react";
import {
  buildFareHarborLightframeOptions,
  getExpectedFareHarborAsn,
  getRaginCajunWnoRef,
  normalizeFareHarborFallbackHref,
  type FareHarborSource,
} from "../lib/fareHarborAttribution";
import { getWnoFunnelContext, sendWnoTelemetry } from "./WnoFunnelTracker";

declare global {
  interface Window {
    FH?: {
      open: (options: Record<string, unknown>) => boolean;
    };
  }
}

export interface FareHarborBookingButtonProps {
  productTitle?: string;
  productSlug?: string;
  shortname: string;
  itemId?: string | number;
  flowId?: string | number;
  asn: string;
  refCode: FareHarborSource | string;
  fallbackHref: string;
  scheduleUuid?: string;
  fullItems?: string;
  placement?: string;
  className?: string;
  dataAttributes?: Record<string, string | undefined>;
  onBookingClick?: () => void;
  children: React.ReactNode;
}

export default function FareHarborBookingButton({
  productTitle,
  productSlug,
  shortname,
  itemId,
  flowId,
  asn,
  refCode,
  fallbackHref,
  scheduleUuid,
  fullItems,
  placement,
  className = "",
  dataAttributes,
  onBookingClick,
  children,
}: FareHarborBookingButtonProps) {
  const buttonRef = useRef<HTMLAnchorElement>(null);
  const effectiveAsn = getExpectedFareHarborAsn(shortname, asn);
  const effectiveRefCode = useMemo(
    () =>
      shortname === "ragincajuntours"
        ? getRaginCajunWnoRef({ itemId, productSlug, href: fallbackHref }) || refCode
        : refCode,
    [fallbackHref, itemId, productSlug, refCode, shortname],
  );
  const effectiveFallbackHref = useMemo(
    () => normalizeFareHarborFallbackHref({
      href: fallbackHref,
      shortname,
      requestedAsn: effectiveAsn,
      itemId,
      productSlug,
      requestedRef: String(effectiveRefCode),
    }),
    [fallbackHref, shortname, effectiveAsn, itemId, productSlug, effectiveRefCode],
  );

  const trackEvent = useCallback((eventName: string) => {
    const eventData = {
      productTitle,
      productSlug,
      operator: shortname,
      placement,
      shortname,
      itemId,
      flowId,
      ref: effectiveRefCode,
      bookingUrl: effectiveFallbackHref,
    };

    if (typeof window !== "undefined") {
      window.dispatchEvent(new CustomEvent(eventName, { detail: eventData }));
      const dataLayer = (window as any).dataLayer || [];
      dataLayer.push({ event: eventName, ...eventData });
      (window as any).gtag?.("event", eventName, eventData);
    }
  }, [effectiveFallbackHref, effectiveRefCode, flowId, itemId, placement, productSlug, productTitle, shortname]);

  useEffect(() => {
    if (!buttonRef.current) return;

    const observer = new IntersectionObserver(
      (entries) => {
        if (entries[0].isIntersecting) {
          trackEvent("fareharbor_cta_seen");
          const isViatorHandoff =
            shortname === "viator" ||
            effectiveFallbackHref.startsWith("/api/v1/ads/click") ||
            effectiveFallbackHref.includes("viator.com");
          if (typeof window !== "undefined" && !isViatorHandoff) {
            window.dispatchEvent(new Event("wno:load-fareharbor"));
          }
          observer.disconnect();
        }
      },
      { threshold: 0.1 },
    );

    observer.observe(buttonRef.current);
    return () => observer.disconnect();
  }, [effectiveFallbackHref, shortname, trackEvent]);

  const handleClick = (event: React.MouseEvent<HTMLAnchorElement>) => {
    const context = getWnoFunnelContext();
    const sourcePage = window.location.pathname;

    trackEvent("fareharbor_cta_clicked");
    trackEvent("booking_opened");
    trackEvent("begin_checkout");
    sendWnoTelemetry({
      eventName: "booking_opened",
      sourcePage,
      targetPath: effectiveFallbackHref,
      productSlug,
      productName: productTitle,
      operatorId: shortname,
      itemId: String(itemId || ""),
      flowId: String(flowId || ""),
      ctaLocation: placement,
      funnelStage: "checkout_opened",
      comparisonSlug: context?.comparisonSlug,
      selectedBoat: context?.selectedBoat,
      entrySource: context?.source,
      entryPath: context?.landingPath,
    });
    if (onBookingClick) onBookingClick();

    // Preserve native modified-click behavior for visitors who explicitly ask
    // the browser to open the secure FareHarbor fallback in another tab.
    if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) {
      trackEvent("fareharbor_direct_fallback_used");
      return;
    }

    if (
      shortname === "viator" ||
      effectiveFallbackHref.startsWith("/api/v1/ads/click") ||
      effectiveFallbackHref.includes("viator.com")
    ) {
      trackEvent("fareharbor_direct_fallback_used");
      return;
    }

    trackEvent("fareharbor_open_attempted");
    if (!window.FH?.open) {
      trackEvent("fareharbor_script_failed");
      trackEvent("fareharbor_direct_fallback_used");
      return;
    }

    try {
      const opened = window.FH.open(buildFareHarborLightframeOptions({
        shortname,
        asn: effectiveAsn,
        itemId,
        flowId,
        source: effectiveRefCode,
        scheduleUuid,
        fullItems,
      }));
      if (opened) {
        event.preventDefault();
        trackEvent("fareharbor_open_succeeded");
        return;
      }
    } catch {
      trackEvent("fareharbor_script_failed");
    }

    // The href remains a real, attributed FareHarbor URL so checkout still
    // works when Lightframe is unavailable or unsupported on the device.
    trackEvent("fareharbor_direct_fallback_used");
  };

  return (
    <a
      ref={buttonRef}
      href={effectiveFallbackHref}
      onClick={handleClick}
      onMouseEnter={() => { if (typeof window !== "undefined") window.dispatchEvent(new Event("wno:load-fareharbor")); }}
      onFocus={() => { if (typeof window !== "undefined") window.dispatchEvent(new Event("wno:load-fareharbor")); }}
      data-wno-managed-click="true"
      data-wno-product={productSlug}
      data-cta-location={placement}
      data-fareharbor-shortname={shortname}
      data-fareharbor-item={itemId ? String(itemId) : undefined}
      data-fareharbor-asn={effectiveAsn}
      data-fareharbor-ref={String(effectiveRefCode)}
      {...dataAttributes}
      className={className}
    >
      {children}
    </a>
  );
}
