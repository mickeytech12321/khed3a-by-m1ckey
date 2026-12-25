import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import {
  consumeFragmentSession,
  handoffRetryUrl,
  redeemFragmentHandoff,
} from "@/lib/central-auth";

const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL ?? "";
const supabaseAnonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ?? "";

export const SUPABASE_URL = supabaseUrl;
export const SUPABASE_ANON_KEY = supabaseAnonKey;

export const isSupabaseConfigured =
  Boolean(supabaseUrl) &&
  Boolean(supabaseAnonKey) &&
  !supabaseUrl.includes("your-project-id") &&
  !supabaseAnonKey.includes("your-anon-public-key");

let cachedClient: SupabaseClient | null = null;
let centralHandoff: Promise<void> | null = null;
let handoffError: { retryUrl: string } | null = null;

/**
 * Set when a central-login handoff arrived but failed — signed-claim
 * verification or verifyOtp itself. HandoffErrorBanner reads this after
 * centralHandoffReady() resolves and offers a retry through the accounts
 * page that returns to the same path/query (room code preserved).
 */
export function centralHandoffError(): { retryUrl: string } | null {
  return handoffError;
}

/**
 * Resolves once a central-login fragment handoff (if any) has been redeemed
 * via auth.verifyOtp(). useAuth awaits
 * this before reading the session,
 * so a player bouncing back from the accounts page never flashes the
 * signed-out state.
 */
export function centralHandoffReady(): Promise<void> {
  return centralHandoff ?? Promise.resolve();
}

export function getSupabaseClient(): SupabaseClient | null {
  if (!cachedClient) {
    // Central-login handoff: strip the login params the accounts page put
    // in the URL fragment before anything else can read them, then redeem.
    const handedOff =
      typeof window !== "undefined" ? consumeFragmentSession() : null;
    if (!isSupabaseConfigured) {
      if (handedOff && typeof window !== "undefined") {
        handoffError = { retryUrl: handoffRetryUrl(window.location.href) };
        centralHandoff = Promise.resolve();
      }
      return null;
    }
    cachedClient = createClient(supabaseUrl, supabaseAnonKey, {
      auth: {
        flowType: "pkce",
        detectSessionInUrl: true,
        persistSession: true,
        autoRefreshToken: true,
      },
      realtime: {
        params: {
          eventsPerSecond: 10,
        },
      },
    });
    if (handedOff) {
      const client = cachedClient;
      const retryUrl = handoffRetryUrl(window.location.href);
      // Verify the signed claim first; only then mint a session that
      // belongs to Khed3a only, so refresh-token rotation here cannot
      // revoke the accounts page / other games. Any failure (claim or
      // verifyOtp error) surfaces via centralHandoffError().
      centralHandoff = redeemFragmentHandoff(handedOff, (args) =>
        client.auth.verifyOtp(args)
      )
        .then((result) => {
          if (!result.ok) handoffError = { retryUrl };
        })
        .catch(() => {
          handoffError = { retryUrl };
        });
    }
  }

  return cachedClient;
}

export const supabase = getSupabaseClient();
