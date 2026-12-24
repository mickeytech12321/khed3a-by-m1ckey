"use client";

/**
 * Cloudflare Turnstile (hidden, interaction-only) for guest QR join. The
 * token is verified server-side by the rooms Worker
 * (TURNSTILE_SECRET_KEY); this widget only produces it and reports its
 * state so the form can show a clear status line. Remount via `key` to
 * get a fresh token after a failed join (tokens are single-use).
 */
import { useEffect, useRef } from "react";

interface TurnstileApi {
  render: (
    el: HTMLElement,
    options: {
      sitekey: string;
      callback: (token: string) => void;
      "expired-callback"?: () => void;
      "error-callback"?: () => void;
      theme?: string;
      appearance?: string;
    }
  ) => string;
  remove: (id: string) => void;
}

declare global {
  interface Window {
    turnstile?: TurnstileApi;
  }
}

const SCRIPT_SRC =
  "https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit";
let scriptPromise: Promise<void> | null = null;

function loadTurnstileScript(): Promise<void> {
  if (typeof window === "undefined") return Promise.resolve();
  if (window.turnstile) return Promise.resolve();
  if (!scriptPromise) {
    scriptPromise = new Promise((resolve, reject) => {
      const script = document.createElement("script");
      script.src = SCRIPT_SRC;
      script.async = true;
      script.defer = true;
      script.onload = () => resolve();
      script.onerror = () => {
        scriptPromise = null;
        reject(new Error("turnstile script failed"));
      };
      document.head.appendChild(script);
    });
  }
  return scriptPromise;
}

export type CaptchaStatus = "checking" | "verified" | "failed";

export function TurnstileWidget({
  onToken,
  onStatus,
}: {
  onToken: (token: string | null) => void;
  onStatus?: (status: CaptchaStatus) => void;
}) {
  const hostRef = useRef<HTMLDivElement | null>(null);
  const onTokenRef = useRef(onToken);
  onTokenRef.current = onToken;
  const onStatusRef = useRef(onStatus);
  onStatusRef.current = onStatus;
  const siteKey = process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY?.trim();

  useEffect(() => {
    // Starts as soon as the screen opens; typing the name never waits.
    onStatusRef.current?.("checking");
    if (!siteKey || !hostRef.current) {
      onStatusRef.current?.("failed");
      return;
    }
    let widgetId: string | null = null;
    let cancelled = false;
    void loadTurnstileScript()
      .then(() => {
        if (cancelled || !hostRef.current || !window.turnstile) return;
        widgetId = window.turnstile.render(hostRef.current, {
          sitekey: siteKey,
          theme: "dark",
          appearance: "interaction-only",
          callback: (token) => {
            onTokenRef.current(token);
            onStatusRef.current?.("verified");
          },
          "expired-callback": () => {
            onTokenRef.current(null);
            onStatusRef.current?.("checking");
          },
          "error-callback": () => {
            onTokenRef.current(null);
            onStatusRef.current?.("failed");
          },
        });
      })
      .catch(() => {
        onTokenRef.current(null);
        onStatusRef.current?.("failed");
      });
    return () => {
      cancelled = true;
      if (widgetId && window.turnstile) {
        try {
          window.turnstile.remove(widgetId);
        } catch {
          /* already gone */
        }
      }
    };
  }, [siteKey]);

  if (!siteKey) return null;
  return <div ref={hostRef} className="flex justify-center" />;
}
