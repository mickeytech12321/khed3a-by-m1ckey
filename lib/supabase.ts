import { createClient, type SupabaseClient } from "@supabase/supabase-js";

const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL ?? "";
const supabaseAnonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ?? "";

export const SUPABASE_URL = supabaseUrl;
export const SUPABASE_ANON_KEY = supabaseAnonKey;

export const isSupabaseConfigured =
  Boolean(supabaseUrl) &&
  Boolean(supabaseAnonKey) &&
  !supabaseUrl.includes("your-project-id") &&
  !supabaseAnonKey.includes("your-anon-public-key");

/**
 * موضوع Broadcast الخاص بالغرفة: `khed3a-room:{roomId}:{epoch}`.
 * يتغيّر الـ epoch عند أي تغيير في العضوية أو المضيف، فيعيد العميل الاشتراك.
 */
export function getRoomTopicName(roomId: string, epoch: number): string {
  return `khed3a-room:${roomId}:${epoch}`;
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
  }

  return cachedClient;
}

export const supabase = getSupabaseClient();
