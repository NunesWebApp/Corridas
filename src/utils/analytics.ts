/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

const GA_MEASUREMENT_ID_PATTERN = /^G-[A-Z0-9]{6,16}$/i;

type GtagCommand = 'js' | 'config' | 'event';

declare global {
  interface Window {
    dataLayer?: unknown[];
    gtag?: (command: GtagCommand, target: string | Date, params?: Record<string, unknown>) => void;
  }
}

let initializedId: string | null = null;

function getMeasurementId(): string | null {
  const raw = (import.meta.env.VITE_GA_MEASUREMENT_ID as string | undefined)?.trim();
  if (!raw || !GA_MEASUREMENT_ID_PATTERN.test(raw)) return null;
  return raw;
}

export function initAnalytics(): boolean {
  if (typeof window === 'undefined' || typeof document === 'undefined') return false;
  const measurementId = getMeasurementId();
  if (!measurementId) return false;
  if (initializedId === measurementId) return true;

  try {
    window.dataLayer = window.dataLayer || [];
    window.gtag = function gtag() {
      // eslint-disable-next-line prefer-rest-params
      window.dataLayer?.push(arguments);
    };

    window.gtag('js', new Date());
    window.gtag('config', measurementId, {
      send_page_view: false,
      anonymize_ip: true,
      allow_google_signals: false,
      allow_ad_personalization_signals: false,
    });

    const scriptId = 'ga4-gtag-script';
    if (!document.getElementById(scriptId)) {
      const script = document.createElement('script');
      script.id = scriptId;
      script.async = true;
      script.src = `https://www.googletagmanager.com/gtag/js?id=${encodeURIComponent(measurementId)}`;
      script.referrerPolicy = 'strict-origin-when-cross-origin';
      document.head.appendChild(script);
    }

    initializedId = measurementId;
    return true;
  } catch {
    return false;
  }
}

export function trackPageView(pagePath: string, pageTitle: string): void {
  if (!initializedId || typeof window === 'undefined' || !window.gtag) return;
  try {
    window.gtag('event', 'page_view', {
      page_path: pagePath,
      page_title: pageTitle,
    });
  } catch {
    // Ignore analytics errors (e.g., offline or blocked script)
  }
}

export function trackEvent(
  eventName: string,
  params?: Record<string, string | number | boolean>
): void {
  if (!initializedId || typeof window === 'undefined' || !window.gtag) return;
  try {
    window.gtag('event', eventName, params);
  } catch {
    // Ignore analytics errors (e.g., offline or blocked script)
  }
}
