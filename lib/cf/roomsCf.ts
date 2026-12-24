import {
  legacyCategoryFor,
  normalizeCategories,
  normalizeQuestionSeconds,
  normalizeRoomCode,
  type RoomSettings,
} from "@/lib/game";
import type { CreateRoomResult, JoinRoomResult } from "@/lib/rooms";
import { getSupabaseClient } from "@/lib/supabase";
import { getKhed3aWorkerUrl } from "@/lib/cf/transport";

/**
 * طبقة غرف خدعة عبر Cloudflare Durable Objects.
 * نفس توقيعات lib/rooms.ts حتى تبقى الواجهات كما هي؛ roomId هنا هو كود
 * الغرفة نفسه. الأخطاء تحمل نفس نصوص الخادم القديم حتى تعمل mapRoomError.
 */

async function accessToken(): Promise<string> {
  const client = getSupabaseClient();
  if (!client) throw new Error("Supabase is not configured");
  const { data } = await client.auth.getSession();
  const token = data.session?.access_token;
  if (!token) throw new Error("Account required");
  return token;
}

async function workerJson(
  path: string,
  init: RequestInit
): Promise<Record<string, unknown>> {
  const res = await fetch(`${getKhed3aWorkerUrl()}${path}`, init);
  const data = (await res.json().catch(() => ({}))) as Record<
    string,
    unknown
  >;
  if (!res.ok) {
    throw new Error(
      typeof data.error === "string" ? data.error : "Room not found"
    );
  }
  return data;
}

export async function createRoomCf(
  displayName: string,
  config: RoomSettings
): Promise<CreateRoomResult> {
  const token = await accessToken();
  const data = await workerJson("/rooms", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      displayName,
      config: {
        totalRounds: config.totalRounds,
        categories: normalizeCategories(config.categories),
        category: legacyCategoryFor(config.categories),
        questionSeconds: normalizeQuestionSeconds(config.questionSeconds),
      },
      bankOrigin: window.location.origin,
    }),
  });
  const code = String(data.code ?? "");
  return {
    roomId: code,
    code,
    status: "lobby",
    stateVersion: 0,
    realtimeEpoch: 0,
  };
}

export async function joinRoomCf(
  code: string,
  displayName: string
): Promise<JoinRoomResult> {
  const token = await accessToken();
  const normalized = normalizeRoomCode(code);
  const data = await workerJson(`/rooms/${normalized}/meta`, {
    method: "GET",
    headers: { Authorization: `Bearer ${token}` },
  });
  return {
    roomId: normalized,
    code: normalized,
    status: typeof data.status === "string" ? data.status : "lobby",
    rejoined: data.isMember === true,
    stateVersion: 0,
    realtimeEpoch: 0,
  };
}

export interface InviteResult {
  invite: string;
  expiresAt: number;
  roomExpiresAt: number;
  maxJoins: number;
  joinsUsed: number;
}

export interface GuestJoinResult {
  guestId: string;
  guestToken: string;
  displayName: string;
  avatarSeed: string;
}

/** Host-only signed guest invite for the QR + copy-link (same link).
 * Reuses the current invite unless regenerate is set; regenerating or
 * revoking invalidates every previously shared QR immediately. */
export async function createInviteCf(
  code: string,
  regenerate = false
): Promise<InviteResult> {
  const token = await accessToken();
  const normalized = normalizeRoomCode(code);
  const data = await workerJson(`/rooms/${normalized}/invite`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ regenerate }),
  });
  return {
    invite: String(data.invite ?? ""),
    expiresAt: Number(data.expiresAt ?? 0),
    roomExpiresAt: Number(data.roomExpiresAt ?? 0),
    maxJoins: Number(data.maxJoins ?? 0),
    joinsUsed: Number(data.joinsUsed ?? 0),
  };
}

export async function revokeInviteCf(code: string): Promise<void> {
  const token = await accessToken();
  const normalized = normalizeRoomCode(code);
  await workerJson(`/rooms/${normalized}/invite/revoke`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({}),
  });
}

/** Guest join: signed invite + name/avatar + Turnstile, no account.
 * Errors carry the worker error code (invite-revoked, captcha-failed,
 * kicked, ...) for mapRoomError. */
export async function guestJoinCf(
  code: string,
  input: {
    /** Signed QR invite; omitted for code-only guest join (typed code). */
    invite?: string;
    name: string;
    avatarSeed: string;
    turnstileToken: string;
    deviceId: string;
  }
): Promise<GuestJoinResult> {
  const normalized = normalizeRoomCode(code);
  const data = await workerJson(`/rooms/${normalized}/guest-join`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(input),
  });
  return {
    guestId: String(data.guestId ?? ""),
    guestToken: String(data.guestToken ?? ""),
    displayName: String(data.displayName ?? input.name),
    avatarSeed: String(data.avatarSeed ?? input.avatarSeed),
  };
}
