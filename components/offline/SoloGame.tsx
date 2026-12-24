"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import {
  ArrowLeft,
  ArrowRight,
  CheckCircle2,
  Flame,
  Home,
  RotateCcw,
  Target,
  Trophy,
  WifiOff,
} from "lucide-react";
import {
  ALL_CATEGORY_IDS,
  DEFAULT_QUESTION_SECONDS,
  REVEAL_DURATION_MS,
  normalizeCategories,
  type CategorySelection,
} from "@/lib/game";
import { useLang } from "@/lib/i18n";
import {
  lifelineEliminations,
  prepareQuestions,
  readSoloStats,
  recordSoloGame,
  scoreAnswer,
  type OfflineAnswer,
  type PreparedQuestion,
  type SoloStats,
} from "@/lib/offline";
import { usePhaseTimer } from "@/hooks/usePhaseTimer";
import { OfflineSetup } from "@/components/offline/OfflineSetup";
import { QuestionView } from "@/components/offline/QuestionView";

type SoloPhase = "setup" | "playing" | "reveal" | "finished";

export function SoloGame({
  initialCategories = ALL_CATEGORY_IDS,
}: {
  initialCategories?: CategorySelection;
}) {
  const { lang, t } = useLang();
  const ForwardIcon = lang === "ar" ? ArrowLeft : ArrowRight;
  const [phase, setPhase] = useState<SoloPhase>("setup");
  const [rounds, setRounds] = useState(10);
  const [categories, setCategories] = useState<CategorySelection>(() =>
    normalizeCategories(initialCategories)
  );
  const [questionSeconds, setQuestionSeconds] = useState(
    DEFAULT_QUESTION_SECONDS
  );
  const questionDurationMs = questionSeconds * 1000;

  const [questions, setQuestions] = useState<PreparedQuestion[]>([]);
  const [currentRound, setCurrentRound] = useState(0);
  const [answer, setAnswer] = useState<OfflineAnswer | null>(null);
  const [score, setScore] = useState(0);
  const [correctCount, setCorrectCount] = useState(0);
  const [streak, setStreak] = useState(0);
  const [bestStreak, setBestStreak] = useState(0);
  const [lifelineUsed, setLifelineUsed] = useState(false);
  const [eliminated, setEliminated] = useState<number[]>([]);

  const [stats, setStats] = useState<SoloStats | null>(null);
  const [isNewBest, setIsNewBest] = useState(false);
  const recordedRef = useRef(false);
  const questionStartedAtRef = useRef(0);

  useEffect(() => {
    setStats(readSoloStats());
  }, []);

  const question = questions[currentRound] ?? null;

  const startGame = useCallback(() => {
    const prepared = prepareQuestions(categories, rounds, questionSeconds);
    setQuestions(prepared);
    setCurrentRound(0);
    setAnswer(null);
    setScore(0);
    setCorrectCount(0);
    setStreak(0);
    setBestStreak(0);
    setLifelineUsed(false);
    setEliminated([]);
    setIsNewBest(false);
    recordedRef.current = false;
    questionStartedAtRef.current = Date.now();
    setPhase("playing");
  }, [categories, rounds, questionSeconds]);

  const finishQuestion = useCallback(
    (optionIndex: number | null) => {
      if (!question || answer) return;
      const elapsed = Date.now() - questionStartedAtRef.current;
      const result = scoreAnswer(
        question,
        optionIndex,
        elapsed,
        questionDurationMs
      );
      setAnswer(result);
      setScore((s) => s + result.pointsEarned);
      if (result.isCorrect) {
        setCorrectCount((c) => c + 1);
        setStreak((s) => {
          const next = s + 1;
          setBestStreak((b) => Math.max(b, next));
          return next;
        });
      } else {
        setStreak(0);
      }
      setPhase("reveal");
    },
    [question, answer, questionDurationMs]
  );

  const advance = useCallback(() => {
    if (currentRound + 1 >= questions.length) {
      setPhase("finished");
      return;
    }
    setCurrentRound((r) => r + 1);
    setAnswer(null);
    setEliminated([]);
    questionStartedAtRef.current = Date.now();
    setPhase("playing");
  }, [currentRound, questions.length]);

  // تسجيل النتيجة مرة واحدة عند انتهاء المباراة
  useEffect(() => {
    if (phase !== "finished" || recordedRef.current) return;
    recordedRef.current = true;
    const { stats: updated, isNewBest: newBest } = recordSoloGame({
      score,
      correct: correctCount,
      answered: questions.length,
      bestStreak,
    });
    setStats(updated);
    setIsNewBest(newBest);
  }, [phase, score, correctCount, questions.length, bestStreak]);

  const playingRemaining = usePhaseTimer(
    questionDurationMs,
    phase === "playing",
    () => finishQuestion(null),
    currentRound
  );
  const revealRemaining = usePhaseTimer(
    REVEAL_DURATION_MS,
    phase === "reveal",
    advance,
    currentRound
  );

  const useLifeline = () => {
    if (!question || lifelineUsed || answer) return;
    setEliminated(lifelineEliminations(question, `solo-${question.riddle.id}`));
    setLifelineUsed(true);
  };

  const accuracy = useMemo(() => {
    if (!questions.length) return 0;
    return Math.round((correctCount / questions.length) * 100);
  }, [correctCount, questions.length]);

  if (phase === "setup") {
    return (
      <div className="flex flex-1 flex-col items-center gap-6 py-2">
        <header className="animate-fade-up flex flex-col items-center gap-2 text-center">
          <span className="inline-flex items-center gap-1.5 rounded-full border border-emerald-500/30 bg-emerald-500/10 px-3 py-1 text-xs font-semibold text-emerald-200">
            <WifiOff className="h-3.5 w-3.5" />
            <span>{t("common.worksOffline")}</span>
          </span>
          <h1 className="text-3xl font-black text-white sm:text-4xl">
            {t("solo.title")}
          </h1>
          <p className="max-w-md text-sm leading-relaxed text-slate-400 sm:text-base">
            {t("solo.subtitle")}
          </p>
        </header>

        {stats && stats.gamesPlayed > 0 && (
          <section className="animate-pop-in grid w-full max-w-md grid-cols-3 gap-2">
            <div className="rounded-2xl border border-amber-400/25 bg-amber-400/10 p-3 text-center">
              <Trophy className="mx-auto mb-1 h-4 w-4 text-amber-300" />
              <p className="text-lg font-black text-white">{stats.bestScore}</p>
              <p className="text-[11px] font-bold text-slate-400">
                {t("solo.bestScore")}
              </p>
            </div>
            <div className="rounded-2xl border border-white/10 bg-white/[0.04] p-3 text-center">
              <Flame className="mx-auto mb-1 h-4 w-4 text-orange-400" />
              <p className="text-lg font-black text-white">{stats.bestStreak}</p>
              <p className="text-[11px] font-bold text-slate-400">
                {t("solo.bestStreak")}
              </p>
            </div>
            <div className="rounded-2xl border border-white/10 bg-white/[0.04] p-3 text-center">
              <Target className="mx-auto mb-1 h-4 w-4 text-violet-300" />
              <p className="text-lg font-black text-white">
                {stats.totalAnswered > 0
                  ? Math.round((stats.totalCorrect / stats.totalAnswered) * 100)
                  : 0}
                {t("common.percent")}
              </p>
              <p className="text-[11px] font-bold text-slate-400">
                {t("solo.accuracy")}
              </p>
            </div>
          </section>
        )}

        <div className="w-full max-w-md">
          <OfflineSetup
            rounds={rounds}
            onRoundsChange={setRounds}
            categories={categories}
            onCategoriesChange={setCategories}
            questionSeconds={questionSeconds}
            onQuestionSecondsChange={setQuestionSeconds}
            onStart={startGame}
            startLabel={t("solo.start")}
          />
        </div>

        <Link
          href="/"
          className="inline-flex items-center gap-1.5 text-sm font-bold text-slate-400 transition hover:text-white"
        >
          <Home className="h-4 w-4" />
          <span>{t("common.backHome")}</span>
        </Link>
      </div>
    );
  }

  if (phase === "finished") {
    return (
      <div className="animate-fade-up flex flex-1 flex-col items-center gap-6 py-2">
        <section className="animate-pop-in relative w-full max-w-md overflow-hidden rounded-3xl border border-amber-400/30 bg-gradient-to-br from-amber-500/15 via-[#171a33] to-violet-600/15 p-6 text-center shadow-2xl shadow-black/40">
          <div className="mx-auto mb-3 flex h-16 w-16 items-center justify-center rounded-2xl bg-gradient-to-br from-amber-300 to-amber-500 text-slate-950 shadow-lg shadow-amber-500/30">
            <Trophy className="h-9 w-9" strokeWidth={2.2} />
          </div>
          <p className="text-xs font-bold tracking-wide text-amber-300">
            {t("solo.finalScore")}
          </p>
          <h1 className="mt-1 text-4xl font-black text-white">
            {t("common.points", { points: score })}
          </h1>
          {isNewBest ? (
            <p className="mt-2 inline-flex items-center gap-1.5 rounded-full bg-emerald-500/20 px-3 py-1 text-xs font-black text-emerald-200">
              <CheckCircle2 className="h-3.5 w-3.5" />
              {t("solo.newRecord")}
            </p>
          ) : (
            stats && (
              <p className="mt-2 text-sm font-bold text-slate-300">
                {t("solo.bestScoreIs", { score: stats.bestScore })}
              </p>
            )
          )}
        </section>

        <section className="grid w-full max-w-md grid-cols-3 gap-2">
          <div className="rounded-2xl border border-white/10 bg-[#121629]/90 p-3 text-center">
            <p className="text-lg font-black text-white">
              {correctCount}/{questions.length}
            </p>
            <p className="text-[11px] font-bold text-slate-400">
              {t("solo.correctAnswers")}
            </p>
          </div>
          <div className="rounded-2xl border border-white/10 bg-[#121629]/90 p-3 text-center">
            <p className="text-lg font-black text-white">
              {accuracy}
              {t("common.percent")}
            </p>
            <p className="text-[11px] font-bold text-slate-400">
              {t("solo.accuracy")}
            </p>
          </div>
          <div className="rounded-2xl border border-white/10 bg-[#121629]/90 p-3 text-center">
            <p className="text-lg font-black text-white">{bestStreak}</p>
            <p className="text-[11px] font-bold text-slate-400">
              {t("solo.longestStreak")}
            </p>
          </div>
        </section>

        <div className="flex w-full max-w-md flex-col gap-2.5">
          <button
            type="button"
            onClick={startGame}
            className="flex w-full cursor-pointer items-center justify-center gap-2 rounded-2xl bg-gradient-to-l from-violet-600 via-fuchsia-600 to-violet-600 px-6 py-4 text-base font-black text-white shadow-xl shadow-violet-600/25 transition hover:brightness-110 active:scale-[0.98]"
          >
            <RotateCcw className="h-5 w-5" />
            <span>{t("solo.playAgain")}</span>
          </button>
          <button
            type="button"
            onClick={() => setPhase("setup")}
            className="w-full cursor-pointer rounded-2xl border border-white/10 bg-white/5 py-3 text-sm font-bold text-white transition hover:bg-white/10"
          >
            {t("solo.changeSettings")}
          </button>
          <Link
            href="/"
            className="inline-flex items-center justify-center gap-1.5 py-1 text-sm font-bold text-slate-400 transition hover:text-white"
          >
            <Home className="h-4 w-4" />
            <span>{t("common.home")}</span>
          </Link>
        </div>
      </div>
    );
  }

  if (!question) return null;

  const isLastRound = currentRound + 1 >= questions.length;

  return (
    <QuestionView
      question={question}
      currentRound={currentRound}
      totalRounds={questions.length}
      remainingMs={phase === "reveal" ? revealRemaining : playingRemaining}
      phase={phase === "reveal" ? "reveal" : "playing"}
      score={score}
      answer={answer}
      lifelineUsed={lifelineUsed}
      eliminatedOptionIndices={eliminated}
      onSubmitAnswer={(i) => finishQuestion(i)}
      onUseLifeline={useLifeline}
      questionDurationMs={questionDurationMs}
      headerExtra={
        streak >= 2 ? (
          <span className="inline-flex items-center gap-1 rounded-xl border border-orange-400/30 bg-orange-400/10 px-2.5 py-1.5 text-xs font-extrabold text-orange-300">
            <Flame className="h-3.5 w-3.5" />
            <span>{t("solo.streakChip", { streak })}</span>
          </span>
        ) : undefined
      }
      revealFooter={
        <button
          type="button"
          onClick={advance}
          className="mt-4 flex w-full cursor-pointer items-center justify-center gap-2 rounded-2xl bg-gradient-to-l from-violet-600 via-fuchsia-600 to-violet-600 px-5 py-3 text-sm font-black text-white shadow-lg shadow-violet-600/25 transition hover:brightness-110 active:scale-[0.98]"
        >
          <span>{isLastRound ? t("solo.seeResult") : t("solo.nextQuestion")}</span>
          <ForwardIcon className="h-4 w-4" />
        </button>
      }
    />
  );
}
