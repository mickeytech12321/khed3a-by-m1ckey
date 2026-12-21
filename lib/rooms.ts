import {
  createInitialRoomState,
  normalizeQuestionSeconds,
  normalizeRoomCode,
  type CategoryFilter,
  type GamePhase,
  type PlayerAnswer,
  type RoomSettings,
  type RoomState,
} from "@/lib/game";
import { translate, type Lang } from "@/lib/i18n";
import { getSupabaseClient } from "@/lib/supabase";

/**
 * طبقة الوصول لغرف خدعة المحفوظة في قاعدة البيانات.
 * كل العمليات تمر عبر RPCs على الخادم؛ الجداول للقراءة فقط (RLS).
 * الدوال هنا ترمي Error برسالة الخادم الأصلية، والواجهة تترجمها عبر mapRoomError.
 */

export interface RoomMember {
  user_id: string;
  display_name: string;
  role: "host" | "guest";
  connection_status: string;
  score: number;
  joined_at: string;
  last_seen_at: string;
  avatar_seed: string | null;
}

export interface RoomRecord {
  id: string;
  code: string;
  host_id: string;
  status: string;
  config: unknown;
  state: unknown;
  state_version: number;
  realtime_epoch: number;
  phase_started_at: string | null;
  max_players: number;
  expires_at: string;
}

export interface RoomSnapshot {
  room: RoomRecord;
  members: RoomMember[];
  me: {
    user_id: string;
    role: "host" | "guest" | null;
  };
  serverNow: string;
}

export interface CreateRoomResult {
  roomId: string;
  code: string;
  status: string;
  stateVersion: number;
  realtimeEpoch: number;
}

export interface JoinRoomResult {
  roomId: string;
  code: string;
  status: string;
  rejoined: boolean;
  stateVersion: number;
  realtimeEpoch: number;
}

export interface RoomVersionInfo {
  stateVersion: number;
  realtimeEpoch: number;
  hostId: string;
  status: string;
}

export type PushStateResult =
  | { ok: true; stateVersion: number; realtimeEpoch: number }
  | {
      ok: false;
      conflict: true;
      stateVersion: number;
      realtimeEpoch: number;
      state: unknown;
    };

export interface SubmitAnswerResult {
  ok: true;
  stateVersion: number;
  answeredCount: number;
  memberCount: number;
}

export interface UseLifelineResult {
  ok: true;
  stateVersion: number;
}

export interface LeaveRoomResult {
  action: "left" | "promoted" | "closed";
  newHostId?: string;
}

async function callRpc<T>(
  fn: string,
  args: Record<string, unknown>
): Promise<T> {
  const client = getSupabaseClient();
  if (!client) {
    throw new Error("Supabase is not configured");
  }
  const { data, error } = await client.rpc(fn, args);
  if (error) {
    throw new Error(error.message);
  }
  return data as unknown as T;
}

export async function createRoom(
  displayName: string,
  config: RoomSettings
): Promise<CreateRoomResult> {
  return callRpc<CreateRoomResult>("khed3a_create_room", {
    p_display_name: displayName,
    p_config: {
      totalRounds: config.totalRounds,
      category: config.category,
      questionSeconds: normalizeQuestionSeconds(config.questionSeconds),
    },
  });
}

export async function joinRoom(
  code: string,
  displayName: string
): Promise<JoinRoomResult> {
  return callRpc<JoinRoomResult>("khed3a_join_room", {
    p_code: normalizeRoomCode(code),
    p_display_name: displayName,
  });
}

export async function readRoom(roomId: string): Promise<RoomSnapshot | null> {
  const data = await callRpc<RoomSnapshot | null>("khed3a_read_room", {
    p_room_id: roomId,
  });
  return data ?? null;
}

export async function readRoomVersion(
  roomId: string
): Promise<RoomVersionInfo | null> {
  const data = await callRpc<RoomVersionInfo | null>(
    "khed3a_read_room_version",
    { p_room_id: roomId }
  );
  return data ?? null;
}

export async function pushState(
  roomId: string,
  state: RoomState,
  expectedVersion: number
): Promise<PushStateResult> {
  return callRpc<PushStateResult>("khed3a_push_state", {
    p_room_id: roomId,
    p_state: state,
    p_expected_version: expectedVersion,
  });
}

export async function submitAnswer(
  roomId: string,
  roundIndex: number,
  optionIndex: number,
  elapsedMs: number
): Promise<SubmitAnswerResult> {
  return callRpc<SubmitAnswerResult>("khed3a_submit_answer", {
    p_room_id: roomId,
    p_round_index: roundIndex,
    p_option_index: optionIndex,
    p_elapsed_ms: elapsedMs,
  });
}

export async function useLifelineRpc(
  roomId: string,
  roundIndex: number
): Promise<UseLifelineResult> {
  return callRpc<UseLifelineResult>("khed3a_use_lifeline", {
    p_room_id: roomId,
    p_round_index: roundIndex,
  });
}

export async function leaveRoom(roomId: string): Promise<LeaveRoomResult> {
  return callRpc<LeaveRoomResult>("khed3a_leave_room", {
    p_room_id: roomId,
  });
}

export async function heartbeat(
  roomId: string
): Promise<RoomVersionInfo | null> {
  const data = await callRpc<RoomVersionInfo | null>("khed3a_heartbeat", {
    p_room_id: roomId,
  });
  return data ?? null;
}

// ---------------------------------------------------------------------------
// تحويل حالة الغرفة القادمة من الخادم (jsonb) إلى RoomState آمنة
// ---------------------------------------------------------------------------

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function asFiniteNumber(value: unknown, fallback: number): number {
  return typeof value === "number" && Number.isFinite(value) ? value : fallback;
}

function asNonNegativeInt(value: unknown, fallback: number): number {
  const n = asFiniteNumber(value, fallback);
  return Math.max(0, Math.floor(n));
}

function asString(value: unknown, fallback: string): string {
  return typeof value === "string" ? value : fallback;
}

const PHASES: readonly GamePhase[] = [
  "lobby",
  "playing",
  "reveal",
  "leaderboard",
];

const CATEGORIES: readonly CategoryFilter[] = [
  "all",
  "logic",
  "pattern",
  "detective",
  "emoji",
];

function parseSettings(value: unknown, fallback: RoomSettings): RoomSettings {
  if (!isRecord(value)) return fallback;
  const totalRounds = asNonNegativeInt(value.totalRounds, fallback.totalRounds);
  const category = CATEGORIES.includes(value.category as CategoryFilter)
    ? (value.category as CategoryFilter)
    : fallback.category;
  return {
    totalRounds: totalRounds > 0 ? totalRounds : fallback.totalRounds,
    category,
    questionSeconds: normalizeQuestionSeconds(value.questionSeconds),
  };
}

function parseStringArray(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return value.filter((item): item is string => typeof item === "string");
}

function parseStringRecord(value: unknown): Record<string, string> {
  if (!isRecord(value)) return {};
  const out: Record<string, string> = {};
  for (const [key, entry] of Object.entries(value)) {
    if (typeof entry === "string") out[key] = entry;
  }
  return out;
}

function parseNumberRecord(value: unknown): Record<string, number> {
  if (!isRecord(value)) return {};
  const out: Record<string, number> = {};
  for (const [key, entry] of Object.entries(value)) {
    if (typeof entry === "number" && Number.isFinite(entry)) {
      out[key] = entry;
    }
  }
  return out;
}

function parseRoundAnswers(
  value: unknown
): Record<string, PlayerAnswer> {
  if (!isRecord(value)) return {};
  const out: Record<string, PlayerAnswer> = {};
  for (const [key, entry] of Object.entries(value)) {
    if (!isRecord(entry)) continue;
    const answer: PlayerAnswer = {
      optionIndex: asNonNegativeInt(entry.optionIndex, 0),
      elapsedMs: asNonNegativeInt(entry.elapsedMs, 0),
      pointsEarned: asFiniteNumber(entry.pointsEarned, 0),
      isCorrect: entry.isCorrect === true,
    };
    if (entry.pendingScore === true) {
      answer.pendingScore = true;
    }
    out[key] = answer;
  }
  return out;
}

/**
 * يبني RoomState كاملة فوق القيم الافتراضية، متجاهلاً أي قيم غير صالحة
 * في الـ json القادم من الخادم حتى لا تنكسر الواجهة أبداً.
 */
export function parseRoomState(
  json: unknown,
  fallbackRoomCode = ""
): RoomState {
  const defaults = createInitialRoomState(fallbackRoomCode, null);
  if (!isRecord(json)) return defaults;

  const phase = PHASES.includes(json.phase as GamePhase)
    ? (json.phase as GamePhase)
    : defaults.phase;

  return {
    roomCode: normalizeRoomCode(
      asString(json.roomCode, defaults.roomCode || fallbackRoomCode)
    ),
    hostId: typeof json.hostId === "string" ? json.hostId : null,
    phase,
    settings: parseSettings(json.settings, defaults.settings),
    riddleIds: parseStringArray(json.riddleIds),
    currentRound: asNonNegativeInt(json.currentRound, defaults.currentRound),
    phaseDurationMs: asNonNegativeInt(
      json.phaseDurationMs,
      defaults.phaseDurationMs
    ),
    phaseToken: asNonNegativeInt(json.phaseToken, defaults.phaseToken),
    roundAnswers: parseRoundAnswers(json.roundAnswers),
    scores: parseNumberRecord(json.scores),
    playerNames: parseStringRecord(json.playerNames),
    lifelineUsedBy: parseStringArray(json.lifelineUsedBy),
  };
}

// ---------------------------------------------------------------------------
// ترجمة أخطاء الخادم إلى رسائل عربية للمستخدم
// ---------------------------------------------------------------------------

function errorMessageOf(err: unknown): string {
  if (err instanceof Error) return err.message;
  if (typeof err === "string") return err;
  if (isRecord(err) && typeof err.message === "string") return err.message;
  return "";
}

export function mapRoomError(err: unknown, lang: Lang = "ar"): string {
  const message = errorMessageOf(err);

  if (message.includes("Room not found")) {
    return translate(lang, "error.room.notFound");
  }
  if (message.includes("Room is full")) {
    return translate(lang, "error.room.full");
  }
  if (message.includes("expired")) {
    return translate(lang, "error.room.expired");
  }
  if (message.includes("no longer active")) {
    return translate(lang, "error.room.closed");
  }
  if (message.includes("Account required")) {
    return translate(lang, "error.room.accountRequired");
  }
  if (message.includes("Only the host")) {
    return translate(lang, "error.room.hostOnly");
  }
  if (message.includes("Already answered")) {
    return translate(lang, "error.room.alreadyAnswered");
  }
  if (
    message.includes("Round already closed") ||
    message.includes("Round is not accepting answers")
  ) {
    return translate(lang, "error.room.roundClosed");
  }
  if (message.includes("Lifeline already used")) {
    return translate(lang, "error.room.lifelineUsed");
  }
  return translate(lang, "error.room.generic");
}
