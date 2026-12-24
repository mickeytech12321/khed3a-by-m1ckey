import {
  createInitialRoomState,
  legacyCategoryFor,
  normalizeCategories,
  normalizeQuestionSeconds,
  normalizeRoomCode,
  type GamePhase,
  type PlayerAnswer,
  type RoomSettings,
  type RoomState,
} from "@/lib/game";
import { translate, type Lang } from "@/lib/i18n";

/**
 * أنواع غرف خدعة المشتركة وتحليل الحالة وترجمة الأخطاء.
 * النقل الفعلي عبر Cloudflare Durable Objects في lib/cf/roomsCf.ts
 * و hooks/useCfGameRoom.ts؛ مسار RPCs القديم أُزيل في تنظيف 2026-12-21.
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

function parseSettings(value: unknown, fallback: RoomSettings): RoomSettings {
  if (!isRecord(value)) return fallback;
  const totalRounds = asNonNegativeInt(value.totalRounds, fallback.totalRounds);
  // الشكل الجديد categories[]، والقديم category مفردة من خادم/عميل أقدم.
  const categories = normalizeCategories(
    value.categories ?? value.category,
    fallback.categories
  );
  return {
    totalRounds: totalRounds > 0 ? totalRounds : fallback.totalRounds,
    categories,
    category: legacyCategoryFor(categories),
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

  // Worker error codes (guest join / kick / invite).
  if (message === "kicked" || message === "banned" || message === "guest-banned") {
    return translate(lang, "error.room.banned");
  }
  if (message === "invite-invalid") {
    return translate(lang, "error.room.inviteInvalid");
  }
  if (message === "invite-revoked") {
    return translate(lang, "error.room.inviteRevoked");
  }
  if (message === "invite-expired") {
    return translate(lang, "error.room.inviteExpired");
  }
  if (message === "captcha-failed") {
    return translate(lang, "error.room.captchaFailed");
  }
  if (message === "name-invalid") {
    return translate(lang, "error.room.nameInvalid");
  }
  if (message === "name-blocked") {
    return translate(lang, "error.room.nameBlocked");
  }
  if (message === "rate-limited") {
    return translate(lang, "error.room.rateLimited");
  }
  if (message === "room-unavailable") {
    return translate(lang, "error.room.unavailable");
  }
  if (message === "room-not-found") {
    return translate(lang, "error.room.notFound");
  }
  if (message === "room-full") {
    return translate(lang, "error.room.full");
  }
  if (message === "room-expired") {
    return translate(lang, "error.room.expired");
  }
  if (message === "room-closed") {
    return translate(lang, "error.room.closed");
  }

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
