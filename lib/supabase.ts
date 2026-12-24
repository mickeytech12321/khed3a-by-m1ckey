import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { consumeFragmentSession } from "@/lib/central-auth";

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

/**
 * Resolves once a central-login fragment handoff (if any) has been redeemed
 * via auth.verifyOtp() (legacy fallback: auth.setSession()). useAuth awaits
 * this before reading the session,
 * so a player bouncing back from the accounts page never flashes the
 * signed-out state.
 */
export function centralHandoffReady(): Promise<void> {
  return centralHandoff ?? Promise.resolve();
}

export function getSupabaseClient(): SupabaseClient | null {
  if (!isSupabaseConfigured) {
    return null;
  }

  if (!cachedClient) {
    // Central-login handoff: strip the login params the accounts page put
    // in the URL fragment before anything else can read them, then redeem.
    const handedOff =
      typeof window !== "undefined" ? consumeFragmentSession() : null;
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
      centralHandoff = (async () => {
        if (handedOff.kind === "token_hash") {
          // Mint a session that belongs to Khed3a only, so refresh-token
          // rotation here cannot revoke the accounts page / other games.
          await client.auth.verifyOtp({
            token_hash: handedOff.token_hash,
            type: handedOff.type,
          });
        } else {
          // Temporary legacy fallback: adopt the shared session as before.
          await client.auth.setSession({
            access_token: handedOff.access_token,
            refresh_token: handedOff.refresh_token,
          });
        }
      })().catch(() => undefined);
    }
  }

  return cachedClient;
}

export const supabase = getSupabaseClient();
