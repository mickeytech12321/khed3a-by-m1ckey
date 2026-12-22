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
 * Resolves once a central-login fragment handoff (if any) has been adopted
 * via auth.setSession(). useAuth awaits this before reading the session,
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
    // Central-login handoff: strip the tokens the accounts page put in the
    // URL fragment before anything else can read them, then adopt them.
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
      centralHandoff = cachedClient.auth
        .setSession(handedOff)
        .then(() => undefined)
        .catch(() => undefined);
    }
  }

  return cachedClient;
}

export const supabase = getSupabaseClient();
