import {
  CATEGORY_LIST,
  RIDDLES,
  type Riddle,
  type RiddleCategory,
} from "@/data/riddles";

/** Legacy single-category value (old clients / landing links). */
export type CategoryFilter = "all" | RiddleCategory;
/** Categories switched on for a match — at least one, in bank order. */
export type CategorySelection = RiddleCategory[];

export const ALL_CATEGORY_IDS: CategorySelection = CATEGORY_LIST.map(
  (c) => c.id
);

/**
 * يحوّل أي قيمة قادمة من الواجهة/الخادم/رابط قديم إلى اختيار تصنيفات صالح:
 * مصفوفة تُنقّى من غير المعروف والمكرر، "all" تعني الكل، وتصنيف واحد
 * قديم يعني هو بس. القيمة الفاضية/غير الصالحة ترجع للاحتياطي (الكل).
 */
export function normalizeCategories(
  value: unknown,
  fallback: readonly RiddleCategory[] = ALL_CATEGORY_IDS
): CategorySelection {
  const pick = (ids: readonly unknown[]): CategorySelection =>
    ALL_CATEGORY_IDS.filter((id) => ids.includes(id));
  if (Array.isArray(value)) {
    const selected = pick(value);
    if (selected.length > 0) return selected;
  } else if (value === "all") {
    return [...ALL_CATEGORY_IDS];
  } else if (typeof value === "string") {
    const selected = pick([value]);
    if (selected.length > 0) return selected;
  }
  const safeFallback = pick(fallback);
  return safeFallback.length > 0 ? safeFallback : [...ALL_CATEGORY_IDS];
}

/** يشغّل/يقفل تصنيفاً — آخر تصنيف شغال ما يتقفلش. */
export function toggleCategory(
  selected: readonly RiddleCategory[],
  id: RiddleCategory
): CategorySelection {
  const current = normalizeCategories([...selected]);
  if (current.includes(id)) {
    return current.length > 1 ? current.filter((c) => c !== id) : current;
  }
  return normalizeCategories([...current, id]);
}

export function isAllCategories(
  selected: readonly RiddleCategory[]
): boolean {
  return normalizeCategories([...selected]).length === ALL_CATEGORY_IDS.length;
}

/** القيمة القديمة المفردة لعميل/خادم أقدم: الكل أو تصنيف واحد، وإلا "all". */
export function legacyCategoryFor(
  selected: readonly RiddleCategory[]
): CategoryFilter {
  const current = normalizeCategories([...selected]);
  if (current.length === 1) return current[0];
  return "all";
}
export type GamePhase = "lobby" | "playing" | "reveal" | "leaderboard";

export const ROUND_OPTIONS = [5, 10, 15] as const;
export const QUESTION_DURATION_MS = 15_000;
export const REVEAL_DURATION_MS = 4_000;
export const ROOM_CODE_LENGTH = 6;

/** خيارات وقت السؤال بالثواني (يختارها المضيف قبل بدء اللعبة) */
export const QUESTION_TIME_OPTIONS = [10, 15, 20, 30] as const;
export const DEFAULT_QUESTION_SECONDS = 15;

/** يحوّل أي قيمة قادمة من الإعدادات/الخادم إلى وقت سؤال صالح (الافتراضي 15) */
export function normalizeQuestionSeconds(value: unknown): number {
  const n =
    typeof value === "number"
      ? value
      : typeof value === "string"
        ? Number(value)
        : Number.NaN;
  return (QUESTION_TIME_OPTIONS as readonly number[]).includes(n)
    ? n
    : DEFAULT_QUESTION_SECONDS;
}

/** الحروف والأرقام المستخدمة لتوليد كود الغرفة (دون الحروف الملتبسة مثل O/0 وI/1) */
const ROOM_CODE_CHARS = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";

export const ARABIC_OPTION_LETTERS = ["أ", "ب", "ج", "د"] as const;
export const ENGLISH_OPTION_LETTERS = ["A", "B", "C", "D"] as const;

/** حروف الاختيارات حسب لغة الواجهة */
export function optionLetters(
  lang: "ar" | "en"
): readonly string[] {
  return lang === "en" ? ENGLISH_OPTION_LETTERS : ARABIC_OPTION_LETTERS;
}

export interface PresencePlayer {
  id: string;
  name: string;
  joinedAt: number;
  prefersHost: boolean;
  /** هل اللاعب متصل حالياً (نبضة حديثة) — يُستخدم في اللوبي ولوحة النتائج */
  isOnline?: boolean;
  /** صورة البروفايل الموحدة (profiles.avatar_seed) وقت الدخول */
  avatarSeed?: string | null;
  /** ضيف دخل بالـ QR من غير حساب */
  isGuest?: boolean;
}

export interface RoomSettings {
  totalRounds: number;
  /** التصنيفات الشغالة (toggle) — واحد على الأقل */
  categories: CategorySelection;
  /** قيمة قديمة مفردة للتوافق مع عملاء/خادم أقدم */
  category?: CategoryFilter;
  /** وقت كل سؤال بالثواني: 10 أو 15 أو 20 أو 30 */
  questionSeconds: number;
}

export interface PlayerAnswer {
  optionIndex: number;
  elapsedMs: number;
  pointsEarned: number;
  isCorrect: boolean;
  /** إجابة مسجلة على الخادم ولم يحسب المضيف نقاطها بعد */
  pendingScore?: boolean;
}

/**
 * الحالة الكاملة للغرفة التي تتم مزامنتها عبر Supabase Broadcast
 */
export interface RoomState {
  roomCode: string;
  hostId: string | null;
  phase: GamePhase;
  settings: RoomSettings;
  /** معرفات الأسئلة بالترتيب الذي اختاره الـ Host */
  riddleIds: string[];
  /** رقم الجولة الحالية (يبدأ من 0) */
  currentRound: number;
  /** توقيت انتهاء المرحلة الحالية (بتوقيت الجهاز) — يُحسب محلياً أيضاً لتجنب فرق الساعات */
  phaseDurationMs: number;
  /** معرف متسلسل لكل انتقال مرحلة لضبط العداد بدقة */
  phaseToken: number;
  /** إجابات اللاعبين في الجولة الحالية: playerId -> PlayerAnswer */
  roundAnswers: Record<string, PlayerAnswer>;
  /** مجموع النقاط لكل لاعب: playerId -> totalScore */
  scores: Record<string, number>;
  /** آخر أسماء معروفة للاعبين (تبقى في لوحة النتائج حتى لو خرج أحدهم) */
  playerNames: Record<string, string>;
  /** اللاعبون الذين استخدموا ميزة "كارت الخدعة" طوال الجيم */
  lifelineUsedBy: string[];
}

export interface SyncRequestPayload {
  fromId: string;
}

export interface StateSyncPayload {
  state: RoomState;
}

export interface PlayerAnswerPayload {
  playerId: string;
  playerName: string;
  roundIndex: number;
  optionIndex: number;
  elapsedMs: number;
}

export interface UseLifelinePayload {
  playerId: string;
  roundIndex: number;
}

export interface UpdateSettingsPayload {
  settings: RoomSettings;
}

/** أقصى طول لرسالة شات الغرفة */
export const CHAT_MAX_LENGTH = 300;

/** ينضّف نص رسالة الشات: من غير رموز تحكم، ومتقصوص للحد الأقصى */
export function normalizeChatText(value: unknown): string {
  if (typeof value !== "string") return "";
  return value
    .replace(/[\u0000-\u001f\u007f]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, CHAT_MAX_LENGTH);
}

export function generateRoomCode(length = ROOM_CODE_LENGTH): string {
  let code = "";
  for (let i = 0; i < length; i++) {
    const idx = Math.floor(Math.random() * ROOM_CODE_CHARS.length);
    code += ROOM_CODE_CHARS[idx];
  }
  return code;
}

export function normalizeRoomCode(input: string): string {
  return input
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, "")
    .slice(0, ROOM_CODE_LENGTH);
}

export function createInitialRoomState(
  roomCode: string,
  hostId: string | null = null
): RoomState {
  return {
    roomCode: normalizeRoomCode(roomCode),
    hostId,
    phase: "lobby",
    settings: {
      totalRounds: 5,
      categories: [...ALL_CATEGORY_IDS],
      category: "all",
      questionSeconds: DEFAULT_QUESTION_SECONDS,
    },
    riddleIds: [],
    currentRound: 0,
    phaseDurationMs: 0,
    phaseToken: 0,
    roundAnswers: {},
    scores: {},
    playerNames: {},
    lifelineUsedBy: [],
  };
}

export function getFilteredRiddles(
  categories: readonly RiddleCategory[] | CategoryFilter,
  questionSeconds?: number
): Riddle[] {
  const selected = normalizeCategories(
    Array.isArray(categories) ? [...categories] : categories
  );
  const pool = isAllCategories(selected)
    ? RIDDLES
    : RIDDLES.filter((r) => selected.includes(r.category));
  // الجولات السريعة (10 ثواني) تستبعد الأسئلة الصعبة/الطويلة لو الباقي يكفي
  if (questionSeconds !== undefined && questionSeconds <= 10) {
    const easy = pool.filter((r) => !r.hard);
    if (easy.length >= 15) return easy;
  }
  return pool;
}

export function shuffleArray<T>(items: T[]): T[] {
  const copy = [...items];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

/**
 * سحب أسئلة من غير تكرار جوه نفس الجلسة (Mickey: السؤال المتكرر إجابته
 * لحظية ومش عادل). playedIds سجل مؤقت بترتيب اللعب من الأقدم للأحدث،
 * وlastDrawnIds أسئلة آخر ماتش. الأولوية: أسئلة ما اتلعبتش خالص، وبعدين
 * الأقدم لعبًا، وأسئلة آخر ماتش آخر اختيار. السجل بيعيش في الجلسة بس.
 */
export function drawSessionQuestions<T extends { id: string }>(
  pool: readonly T[],
  count: number,
  playedIds: readonly string[],
  lastDrawnIds: readonly string[] = []
): { drawn: T[]; playedIds: string[] } {
  const want = Math.max(0, Math.min(count, pool.length));
  const playedSet = new Set(playedIds);
  const lastSet = new Set(lastDrawnIds);
  const byId = new Map(pool.map((item) => [item.id, item]));
  const fresh = shuffleArray(pool.filter((item) => !playedSet.has(item.id)));
  const playedInPool = playedIds.filter(
    (id, index) => byId.has(id) && playedIds.indexOf(id) === index
  );
  const olderFirst = playedInPool
    .filter((id) => !lastSet.has(id))
    .map((id) => byId.get(id) as T);
  const lastMatch = playedInPool
    .filter((id) => lastSet.has(id))
    .map((id) => byId.get(id) as T);
  const drawn = shuffleArray(
    [...fresh, ...olderFirst, ...lastMatch].slice(0, want)
  );
  const drawnIds = drawn.map((item) => item.id);
  const drawnSet = new Set(drawnIds);
  return {
    drawn,
    playedIds: [
      ...playedIds.filter((id) => !drawnSet.has(id)),
      ...drawnIds,
    ].slice(-2000),
  };
}

export function getRiddleById(id: string | undefined): Riddle | null {
  if (!id) return null;
  return RIDDLES.find((r) => r.id === id) ?? null;
}

/**
 * حساب النقاط بناءً على صحة الإجابة وسرعتها:
 * - إجابة خاطئة: 0 نقطة
 * - إجابة صحيحة: 500 نقطة أساسية + حتى 500 نقطة إضافية للسرعة (الإجمالي 500 إلى 1000)
 * تُقاس السرعة نسبةً إلى مدة السؤال المختارة (durationMs).
 */
export function calculatePoints(
  isCorrect: boolean,
  elapsedMs: number,
  durationMs: number = QUESTION_DURATION_MS
): number {
  if (!isCorrect) return 0;
  const duration = durationMs > 0 ? durationMs : QUESTION_DURATION_MS;
  const clamped = Math.max(0, Math.min(duration, elapsedMs));
  const speedRatio = 1 - clamped / duration;
  return Math.round(500 + 500 * speedRatio);
}

/**
 * يختار إجابتين خاطئتين بشكل ثابت لكل لاعب وسؤال لإخفائهما عند استخدام "كارت الخدعة"
 */
export function pickTwoWrongOptionIndices(
  riddle: Riddle,
  seed: string
): number[] {
  const wrongIndices = riddle.options
    .map((_, idx) => idx)
    .filter((idx) => idx !== riddle.correctIndex);

  let hash = 0;
  for (let i = 0; i < seed.length; i++) {
    hash = (hash * 31 + seed.charCodeAt(i)) >>> 0;
  }

  const ordered = [...wrongIndices];
  for (let i = ordered.length - 1; i > 0; i--) {
    hash = (hash * 1664525 + 1013904223) >>> 0;
    const j = hash % (i + 1);
    [ordered[i], ordered[j]] = [ordered[j], ordered[i]];
  }

  return ordered.slice(0, 2);
}

export function formatRoomShareUrl(roomCode: string): string {
  if (typeof window === "undefined") return `/room/${roomCode}?join=${roomCode}`;
  return `${window.location.origin}/room/${roomCode}?join=${roomCode}`;
}

export function resolveHostId(
  players: PresencePlayer[],
  currentHostId: string | null
): string | null {
  if (players.length === 0) return null;

  if (currentHostId && players.some((p) => p.id === currentHostId)) {
    return currentHostId;
  }

  const hostCandidates = players.filter((p) => p.prefersHost);
  const pool = hostCandidates.length > 0 ? hostCandidates : players;

  const sorted = [...pool].sort((a, b) => {
    if (a.joinedAt !== b.joinedAt) return a.joinedAt - b.joinedAt;
    return a.id.localeCompare(b.id);
  });

  return sorted[0]?.id ?? null;
}
