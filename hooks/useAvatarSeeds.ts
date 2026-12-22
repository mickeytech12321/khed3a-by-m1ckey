"use client";

import { useEffect, useMemo, useState } from "react";
import { getSupabaseClient } from "@/lib/supabase";

/**
 * Shared profile-picture seeds by user id, fetched client-side from
 * `profiles.avatar_seed` (Question Roulette pilot pattern — no room
 * protocol change). The room snapshot already carries a join-time seed;
 * this refreshes it and covers players who left before the results.
 * Results are cached per id for the tab session.
 */

const cache = new Map<string, string | null>();

export function useAvatarSeeds(
  userIds: string[]
): Record<string, string | null> {
  const idsKey = useMemo(
    () => [...new Set(userIds.filter(Boolean))].sort().join(","),
    [userIds]
  );
  const [seeds, setSeeds] = useState<Record<string, string | null>>({});

  useEffect(() => {
    if (!idsKey) return;
    const ids = idsKey.split(",");
    const known: Record<string, string | null> = {};
    const missing: string[] = [];
    for (const id of ids) {
      if (cache.has(id)) known[id] = cache.get(id) ?? null;
      else missing.push(id);
    }
    if (Object.keys(known).length) {
      setSeeds((prev) => ({ ...prev, ...known }));
    }
    if (!missing.length) return;

    const client = getSupabaseClient();
    if (!client) return;
    let cancelled = false;
    void client
      .from("profiles")
      .select("id, avatar_seed")
      .in("id", missing)
      .then(({ data }) => {
        if (cancelled || !data) return;
        const fetched: Record<string, string | null> = {};
        for (const row of data as { id: string; avatar_seed: string | null }[]) {
          cache.set(row.id, row.avatar_seed ?? null);
          fetched[row.id] = row.avatar_seed ?? null;
        }
        // Ids with no profile row: remember the miss so we don't refetch.
        for (const id of missing) {
          if (!(id in fetched)) cache.set(id, null);
        }
        setSeeds((prev) => ({ ...prev, ...fetched }));
      });
    return () => {
      cancelled = true;
    };
  }, [idsKey]);

  return seeds;
}
