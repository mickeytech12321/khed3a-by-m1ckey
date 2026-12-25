import type { Riddle } from "@/data/riddles";
import {
  QUESTION_DURATION_MS,
  calculatePoints,
  drawSessionQuestions,
  getFilteredRiddles,
  pickTwoWrongOptionIndices,
  shuffleArray,
  type CategorySelection,
} from "@/lib/game";

/**
 * منطق اللعب الأوفلاين (فردي + نفس الجهاز).
 * كل شيء محلي بالكامل: لا Supabase ولا شبكة — يعمل حتى بدون إنترنت
 * بعد تحميل الصفحة مرة واحدة (مع الـ Service Worker).
 */

export interface PreparedQuestion {
  riddle: Riddle;
  /** الاختيارات بعد خلط ترتيبها لهذا اللاعب/الجولة (بالعربية — للمنطق فقط) */
  options: string[];
  /**
   * ترتيب الخلط: optionOrder[i] هو فهرس الاختيار الأصلي المعروض في الموضع i.
   * تُستخدم لعرض الاختيارات بلغة الواجهة الحالية دون كسر ترتيب الخلط.
   */
  optionOrder: number[];
  /** موضع الإجابة الصحيحة داخل الاختيارات المخلوطة */
  correctIndex: number;
}

export interface OfflineAnswer {
  optionIndex: number | null;
  isCorrect: boolean;
  elapsedMs: number;
  pointsEarned: number;
}

/**
 * سجل مؤقت لأسئلة الجلسة الحالية (فردي + نفس الجهاز): الأسئلة ما تتكررش
 * عبر «العب تاني» في نفس الجلسة، والسجل في الذاكرة بس ويتمسح مع تحديث
 * الصفحة أو قفلها. مش بيتسجل في أي حتة.
 */
let sessionPlayedIds: string[] = [];
let sessionLastDrawnIds: string[] = [];

/** يجهّز أسئلة مباراة أوفلاين: سحب من غير تكرار في الجلسة + خلط الاختيارات */
export function prepareQuestions(
  categories: CategorySelection,
  totalRounds: number,
  questionSeconds?: number
): PreparedQuestion[] {
  const pool = getFilteredRiddles(categories, questionSeconds);
  const count = Math.max(1, Math.min(totalRounds, pool.length));
  const { drawn, playedIds } = drawSessionQuestions(
    pool,
    count,
    sessionPlayedIds,
    sessionLastDrawnIds
  );
  sessionPlayedIds = playedIds;
  sessionLastDrawnIds = drawn.map((riddle) => riddle.id);
  return drawn.map((riddle) => shuffleOptions(riddle));
}

/** يخلط اختيارات سؤال واحد (يُستخدم في «نفس الجهاز» لكل لاعب على حدة) */
export function shuffleOptions(riddle: Riddle): PreparedQuestion {
  const order = shuffleArray(riddle.options.map((_, i) => i));
  return {
    riddle,
    options: order.map((i) => riddle.options[i]),
    optionOrder: order,
    correctIndex: order.indexOf(riddle.correctIndex),
  };
}

export function scoreAnswer(
  question: PreparedQuestion,
  optionIndex: number | null,
  elapsedMs: number,
  durationMs: number = QUESTION_DURATION_MS
): OfflineAnswer {
  const isCorrect = optionIndex !== null && optionIndex === question.correctIndex;
  return {
    optionIndex,
    isCorrect,
    elapsedMs,
    pointsEarned: calculatePoints(isCorrect, elapsedMs, durationMs),
  };
}

/** كارت الخدعة أوفلاين: يحذف اختيارين خاطئين من الاختيارات المخلوطة */
export function lifelineEliminations(
  question: PreparedQuestion,
  seed: string
): number[] {
  const view: Riddle = {
    ...question.riddle,
    options: question.options,
    correctIndex: question.correctIndex,
  };
  return pickTwoWrongOptionIndices(view, seed);
}

// ===== إحصائيات اللعب الفردي (محفوظة محلياً على الجهاز) =====

export interface SoloStats {
  gamesPlayed: number;
  bestScore: number;
  bestStreak: number;
  totalCorrect: number;
  totalAnswered: number;
  lastScore: number | null;
}

const SOLO_STATS_KEY = "khed3a_solo_stats_v1";

const EMPTY_STATS: SoloStats = {
  gamesPlayed: 0,
  bestScore: 0,
  bestStreak: 0,
  totalCorrect: 0,
  totalAnswered: 0,
  lastScore: null,
};

function safeLocalStorage(): Storage | null {
  if (typeof window === "undefined") return null;
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

export function readSoloStats(): SoloStats {
  const raw = safeLocalStorage()?.getItem(SOLO_STATS_KEY);
  if (!raw) return { ...EMPTY_STATS };
  try {
    const parsed = JSON.parse(raw) as Partial<SoloStats>;
    return {
      gamesPlayed: Number(parsed.gamesPlayed) || 0,
      bestScore: Number(parsed.bestScore) || 0,
      bestStreak: Number(parsed.bestStreak) || 0,
      totalCorrect: Number(parsed.totalCorrect) || 0,
      totalAnswered: Number(parsed.totalAnswered) || 0,
      lastScore:
        typeof parsed.lastScore === "number" ? parsed.lastScore : null,
    };
  } catch {
    return { ...EMPTY_STATS };
  }
}

export interface SoloGameResult {
  score: number;
  correct: number;
  answered: number;
  bestStreak: number;
}

/** يسجّل نتيجة مباراة فردية ويعيد الإحصائيات المحدّثة + هل كُسر الرقم القياسي */
export function recordSoloGame(result: SoloGameResult): {
  stats: SoloStats;
  isNewBest: boolean;
} {
  const prev = readSoloStats();
  const isNewBest = prev.gamesPlayed > 0 && result.score > prev.bestScore;
  const stats: SoloStats = {
    gamesPlayed: prev.gamesPlayed + 1,
    bestScore: Math.max(prev.bestScore, result.score),
    bestStreak: Math.max(prev.bestStreak, result.bestStreak),
    totalCorrect: prev.totalCorrect + result.correct,
    totalAnswered: prev.totalAnswered + result.answered,
    lastScore: result.score,
  };
  safeLocalStorage()?.setItem(SOLO_STATS_KEY, JSON.stringify(stats));
  return { stats, isNewBest };
}

// ===== أسماء لاعبي «نفس الجهاز» (تُحفظ لتسهيل المباراة التالية) =====

const LOCAL_PLAYERS_KEY = "khed3a_local_players_v1";
export const MAX_LOCAL_PLAYERS = 6;
export const MIN_LOCAL_PLAYERS = 2;

export function readLocalPlayerNames(): string[] {
  const raw = safeLocalStorage()?.getItem(LOCAL_PLAYERS_KEY);
  if (!raw) return ["", ""];
  try {
    const parsed = JSON.parse(raw) as unknown;
    if (Array.isArray(parsed)) {
      const names = parsed
        .filter((n): n is string => typeof n === "string")
        .slice(0, MAX_LOCAL_PLAYERS);
      return names.length >= MIN_LOCAL_PLAYERS ? names : ["", ""];
    }
  } catch {
    // تجاهل البيانات التالفة
  }
  return ["", ""];
}

export function saveLocalPlayerNames(names: string[]): void {
  safeLocalStorage()?.setItem(LOCAL_PLAYERS_KEY, JSON.stringify(names));
}
