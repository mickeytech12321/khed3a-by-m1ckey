"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { Session, User } from "@supabase/supabase-js";
import { translate, type Lang } from "@/lib/i18n";
import { stripFragmentSession } from "@/lib/central-auth";
import { centralHandoffReady, getSupabaseClient } from "@/lib/supabase";

export interface Profile {
  id: string;
  username: string | null;
  display_name: string | null;
  avatar_seed: string | null;
  preferred_language: string | null;
}

export interface UseAuthResult {
  user: User | null;
  session: Session | null;
  profile: Profile | null;
  loading: boolean;
  signOut: () => Promise<void>;
}

/** أفضل اسم عرض متاح للمستخدم: البروفايل، ثم بيانات جوجل، ثم الإيميل. */
export function displayNameFor(
  user: User | null,
  profile: Profile | null,
  lang: Lang = "ar"
): string {
  const fromProfile = profile?.display_name?.trim();
  if (fromProfile) return fromProfile.slice(0, 20);

  const meta: Record<string, unknown> = user?.user_metadata ?? {};
  const fullName =
    typeof meta.full_name === "string" ? meta.full_name.trim() : "";
  if (fullName) return fullName.slice(0, 20);

  const name = typeof meta.name === "string" ? meta.name.trim() : "";
  if (name) return name.slice(0, 20);

  const emailPrefix = user?.email?.split("@")[0]?.trim();
  if (emailPrefix) return emailPrefix.slice(0, 20);

  return translate(lang, "common.playerFallback");
}

export function useAuth(): UseAuthResult {
  const [user, setUser] = useState<User | null>(null);
  const [session, setSession] = useState<Session | null>(null);
  const [profile, setProfile] = useState<Profile | null>(null);
  const [loading, setLoading] = useState(true);

  const profileForUserRef = useRef<string | null>(null);

  useEffect(() => {
    const client = getSupabaseClient();
    if (!client) {
      setLoading(false);
      return;
    }

    let cancelled = false;
    let retryTimeout: ReturnType<typeof setTimeout> | null = null;

    const loadProfile = async (userId: string, isRetry: boolean) => {
      const { data } = await client
        .from("profiles")
        .select("id, username, display_name, avatar_seed, preferred_language")
        .eq("id", userId)
        .maybeSingle();

      if (cancelled || profileForUserRef.current !== userId) return;

      if (data) {
        setProfile(data as Profile);
        return;
      }

      // البروفايل يُنشأ بـ trigger عند التسجيل؛ قد يتأخر لحظة، فنعيد المحاولة مرة.
      if (!isRetry) {
        retryTimeout = setTimeout(() => {
          void loadProfile(userId, true);
        }, 800);
      } else {
        setProfile(null);
      }
    };

    const applySession = (nextSession: Session | null) => {
      if (cancelled) return;
      setSession(nextSession);
      setUser(nextSession?.user ?? null);
      setLoading(false);

      const nextUserId = nextSession?.user?.id ?? null;
      if (nextUserId !== profileForUserRef.current) {
        profileForUserRef.current = nextUserId;
        setProfile(null);
        if (nextUserId) {
          void loadProfile(nextUserId, false);
        }
      }
    };

    // Adopt a central-login fragment handoff (if any) before reading the
    // session, then re-strip tokens the Next router may have restored.
    void centralHandoffReady()
      .then(() => client.auth.getSession())
      .then(({ data }) => {
        stripFragmentSession();
        applySession(data.session);
      });

    const { data: subscription } = client.auth.onAuthStateChange(
      (_event, nextSession) => {
        applySession(nextSession);
      }
    );

    return () => {
      cancelled = true;
      if (retryTimeout) clearTimeout(retryTimeout);
      subscription.subscription.unsubscribe();
    };
  }, []);

  const signOut = useCallback(async () => {
    const client = getSupabaseClient();
    profileForUserRef.current = null;
    setProfile(null);
    setUser(null);
    setSession(null);
    if (client) {
      // Local only: signing out of Khed3a must not revoke the accounts
      // page session or the independent sessions of the other games.
      await client.auth.signOut({ scope: "local" });
    }
  }, []);

  return { user, session, profile, loading, signOut };
}
