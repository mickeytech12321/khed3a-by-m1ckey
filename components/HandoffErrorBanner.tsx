"use client";

import { useEffect, useState } from "react";
import { useLang } from "@/lib/i18n";
import {
  centralHandoffError,
  centralHandoffReady,
  getSupabaseClient,
} from "@/lib/supabase";

/**
 * Shown only when a central-login handoff link arrived but failed
 * (expired/invalid signed claim, or verifyOtp rejected the token).
 * The retry goes back through the accounts page and returns to the
 * same path/query, so a room code in the URL survives.
 */
export function HandoffErrorBanner() {
  const { lang, t } = useLang();
  const [retryUrl, setRetryUrl] = useState<string | null>(null);

  useEffect(() => {
    let alive = true;
    getSupabaseClient();
    void centralHandoffReady().then(() => {
      if (alive) setRetryUrl(centralHandoffError()?.retryUrl ?? null);
    });
    return () => {
      alive = false;
    };
  }, []);

  if (!retryUrl) return null;

  let href = retryUrl;
  try {
    const url = new URL(retryUrl);
    url.searchParams.set("lang", lang);
    href = url.href;
  } catch {
    /* keep the stored retry URL */
  }

  return (
    <div
      role="alert"
      className="mb-4 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-rose-400/40 bg-rose-500/10 px-4 py-3 text-sm font-bold text-rose-100"
    >
      <span>{t("auth.handoffError")}</span>
      <a
        href={href}
        className="shrink-0 rounded-xl bg-rose-400/20 px-3 py-1.5 text-xs font-extrabold text-rose-100 transition hover:bg-rose-400/30"
      >
        {t("auth.handoffRetry")}
      </a>
    </div>
  );
}
