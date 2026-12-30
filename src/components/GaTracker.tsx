"use client";

import { usePathname } from "next/navigation";
import Script from "next/script";
import { useEffect, useRef } from "react";
import {
  buildGtagInitScript,
  buildPageViewPayload,
  type MeasurementId,
} from "@/lib/ga";

type GaTrackerProps = {
  measurementId: MeasurementId;
};

declare global {
  interface Window {
    dataLayer: unknown[];
    gtag: (...args: unknown[]) => void;
  }
}

function sendPageView(
  pathname: string,
  documentReferrer: string | undefined,
): void {
  if (typeof window === "undefined" || typeof window.gtag !== "function") {
    return;
  }
  const payload = buildPageViewPayload({
    origin: window.location.origin,
    pathname,
    documentReferrer,
  });
  window.gtag("event", "page_view", payload);
}

export function GaTracker({ measurementId }: GaTrackerProps) {
  const pathname = usePathname();
  const isFirstHit = useRef(true);

  useEffect(() => {
    const referrer = isFirstHit.current
      ? document.referrer || undefined
      : undefined;
    isFirstHit.current = false;

    // gtag stub may not exist until afterInteractive scripts inject; retry briefly.
    if (typeof window.gtag === "function") {
      sendPageView(pathname, referrer);
      return;
    }
    const started = Date.now();
    const timer = window.setInterval(() => {
      if (typeof window.gtag === "function") {
        window.clearInterval(timer);
        sendPageView(pathname, referrer);
      } else if (Date.now() - started > 5000) {
        window.clearInterval(timer);
      }
    }, 50);
    return () => window.clearInterval(timer);
  }, [pathname]);

  return (
    <>
      <Script
        src={`https://www.googletagmanager.com/gtag/js?id=${measurementId}`}
        strategy="afterInteractive"
      />
      <Script id="ga4-init" strategy="afterInteractive">
        {buildGtagInitScript(measurementId)}
      </Script>
    </>
  );
}
