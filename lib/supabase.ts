import { createClient, type SupabaseClient } from "@supabase/supabase-js";

const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL ?? "";
const supabaseAnonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ?? "";

export const isSupabaseConfigured =
  Boolean(supabaseUrl) &&
  Boolean(supabaseAnonKey) &&
  !supabaseUrl.includes("your-project-id") &&
  !supabaseAnonKey.includes("your-anon-public-key");

export const CHANNEL_PREFIX = "khed3a:room-";

export function getRoomChannelName(roomCode: string): string {
  return `${CHANNEL_PREFIX}${roomCode.trim().toUpperCase()}`;
}

let cachedClient: SupabaseClient | null = null;

/**
 * يعيد عميل Supabase بشكل آمن دون التسبب في تعطل البناء (build)
 * إذا لم تكن متغيرات البيئة مضافة بعد.
 */
export function getSupabaseClient(): SupabaseClient | null {
  if (!isSupabaseConfigured) {
    return null;
  }

  if (!cachedClient) {
    cachedClient = createClient(supabaseUrl, supabaseAnonKey, {
      realtime: {
        params: {
          eventsPerSecond: 10,
        },
      },
    });
  }

  return cachedClient;
}

export const supabase = getSupabaseClient();
