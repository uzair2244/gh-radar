"use client";

import Link from "next/link";
import Script from "next/script";
import { useEffect, useState } from "react";

const STORAGE_KEY = "ghRadarConsent";
const CONSENT_EVENT = "ghRadarConsentChanged";
const OPEN_EVENT = "ghRadarConsentOpen";

type Consent = "granted" | "denied" | null;

function readConsent(): Consent {
  try {
    const value = window.localStorage.getItem(STORAGE_KEY);
    return value === "granted" || value === "denied" ? value : null;
  } catch {
    return null;
  }
}

function useConsent(): Consent {
  const [consent, setConsent] = useState<Consent>(null);
  useEffect(() => {
    const sync = () => setConsent(readConsent());
    sync();
    window.addEventListener(CONSENT_EVENT, sync);
    window.addEventListener("storage", sync);
    return () => {
      window.removeEventListener(CONSENT_EVENT, sync);
      window.removeEventListener("storage", sync);
    };
  }, []);
  return consent;
}

export function CookieChoicesButton() {
  return (
    <button
      type="button"
      className="transition-colors hover:text-signal"
      onClick={() => window.dispatchEvent(new Event(OPEN_EVENT))}
    >
      Cookie choices
    </button>
  );
}

/**
 * Consent is stored only in this browser. The banner appears when an AdSense
 * client id is configured, or when a visitor asks for cookie choices.
 */
export function ConsentBanner() {
  const clientId = process.env.NEXT_PUBLIC_ADSENSE_CLIENT_ID?.trim();
  const [open, setOpen] = useState(false);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    setReady(true);
    if (clientId && readConsent() === null) setOpen(true);
    const show = () => setOpen(true);
    window.addEventListener(OPEN_EVENT, show);
    return () => window.removeEventListener(OPEN_EVENT, show);
  }, [clientId]);

  if (!ready || !open) return null;

  const choose = (value: Exclude<Consent, null>) => {
    try {
      window.localStorage.setItem(STORAGE_KEY, value);
    } catch {
      // Storage can be blocked. The choice still applies for this page view.
    }
    window.dispatchEvent(new Event(CONSENT_EVENT));
    setOpen(false);
  };

  return (
    <div
      role="dialog"
      aria-label="Cookie choices"
      className="panel fixed inset-x-3 bottom-3 z-[60] mx-auto max-w-2xl p-4 shadow-2xl sm:inset-x-6"
    >
      <p className="text-sm font-medium text-ink">Your cookie choice</p>
      <p className="mt-1 text-[0.82rem] leading-relaxed text-ink-dim">
        GH Radar can use Google AdSense cookies to show and measure ads. You can
        accept, or refuse and keep using the site without personalised ads. Read
        the{" "}
        <Link href="/privacy" prefetch className="text-signal underline underline-offset-2">
          privacy page
        </Link>{" "}
        for the full detail.
      </p>
      <div className="mt-3 flex flex-wrap gap-2">
        <button
          type="button"
          onClick={() => choose("granted")}
          className="rounded-lg bg-signal px-3.5 py-2 text-sm font-medium text-void transition-opacity hover:opacity-90"
        >
          Accept ad cookies
        </button>
        <button
          type="button"
          onClick={() => choose("denied")}
          className="rounded-lg border border-edge px-3.5 py-2 text-sm text-ink-dim transition-colors hover:border-signal/50 hover:text-signal"
        >
          Refuse
        </button>
      </div>
    </div>
  );
}

/** Loads the Google script only after consent and only when configured. */
export function AdSenseScript() {
  const clientId = process.env.NEXT_PUBLIC_ADSENSE_CLIENT_ID?.trim();
  const consent = useConsent();
  if (!clientId || consent !== "granted") return null;
  return (
    <Script
      id="google-adsense"
      async
      strategy="afterInteractive"
      src={`https://pagead2.googlesyndication.com/pagead/js/adsbygoogle.js?client=${encodeURIComponent(clientId)}`}
      crossOrigin="anonymous"
    />
  );
}

declare global {
  interface Window {
    adsbygoogle?: unknown[];
  }
}

/**
 * One reserved ad space. It renders nothing until a client id and slot id are
 * configured, so layout stays clean while AdSense is still being prepared.
 */
export function AdSlot({ slotId, label = "Advertisement" }: { slotId?: string; label?: string }) {
  const clientId = process.env.NEXT_PUBLIC_ADSENSE_CLIENT_ID?.trim();
  const consent = useConsent();

  useEffect(() => {
    if (!clientId || !slotId || consent !== "granted") return;
    try {
      window.adsbygoogle = window.adsbygoogle ?? [];
      window.adsbygoogle.push({});
    } catch {
      // A blocked ad script should never break the page.
    }
  }, [clientId, slotId, consent]);

  if (!clientId || !slotId) return null;

  return (
    <aside aria-label={label} className="panel my-8 flex min-h-[120px] items-center justify-center overflow-hidden p-3">
      {consent === "granted" ? (
        <ins
          className="adsbygoogle block w-full"
          style={{ display: "block", minHeight: 90 }}
          data-ad-client={clientId}
          data-ad-slot={slotId}
          data-ad-format="auto"
          data-full-width-responsive="true"
        />
      ) : (
        <p className="font-mono text-[0.68rem] uppercase tracking-[0.14em] text-ink-faint">
          {label}
        </p>
      )}
    </aside>
  );
}
