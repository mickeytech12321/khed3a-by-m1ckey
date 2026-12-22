"use client";

import { useEffect, useState } from "react";
import { GAME_PUBLIC_ORIGIN, centralLoginUrl } from "@/lib/central-auth";
import type { Lang } from "@/lib/i18n";

/**
 * Central-login href for rendering. The first render (server + hydration)
 * uses the production origin so markup matches; after mount it recomputes
 * with the real window origin, so Vercel preview/branch-alias deployments
 * return to themselves instead of production.
 */
export function useCentralLoginUrl(lang: Lang, returnPath: string): string {
  const [href, setHref] = useState(() =>
    centralLoginUrl(lang, returnPath, GAME_PUBLIC_ORIGIN)
  );
  useEffect(() => {
    setHref(centralLoginUrl(lang, returnPath));
  }, [lang, returnPath]);
  return href;
}
