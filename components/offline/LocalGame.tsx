"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import {
  ArrowLeft,
  ArrowRight,
  CheckCircle2,
  Crown,
  Home,
  Medal,
  Plus,
  RotateCcw,
  Smartphone,
  Trash2,
  Trophy,
  User,
  WifiOff,
  XCircle,
} from "lucide-react";
import {
  ALL_CATEGORY_IDS,
  DEFAULT_QUESTION_SECONDS,
  type CategorySelection,
} from "@/lib/game";
import { useLang } from "@/lib/i18n";
import {
  MAX_LOCAL_PLAYERS,
  MIN_LOCAL_PLAYERS,
  lifelineEliminations,
  prepareQuestions,
  readLocalPlayerNames,
  saveLocalPlayerNames,
  scoreAnswer,
  shuffleOptions,
  type OfflineAnswer,
  type PreparedQuestion,
} from "@/lib/offline";
import { usePhaseTimer } from "@/hooks/usePhaseTimer";
import { OfflineSetup } from "@/components/offline/OfflineSetup";
import { QuestionView } from "@/components/offline/QuestionView";

const LOCAL_REVEAL_MS = 10_000;

type LocalPhase = "setup" | "handoff" | "playing" | "reveal" | "finished";

interface LocalPlayer {
  name: string;
  score: number;
  correctCount: number;
  lifelineUsed: boolean;
}

export function LocalGame() {
  const { lang, t } = useLang();
  const ForwardIcon = lang === "ar" ? ArrowLeft : ArrowRight;
  const [phase, setPhase] = useState<LocalPhase>("setup");
  const [rounds, setRounds] = useState(5);
  const [categories, setCategories] =
    useState<CategorySelection>(() => [...ALL_CATEGORY_IDS]);
  const [questionSeconds, setQuestionSeconds] = useState(
    DEFAULT_QUESTION_SECONDS
  );
  const questionDurationMs = questionSeconds * 1000;
  const [names, setNames] = useState<string[]>(["", ""]);

  const [players, setPlayers] = useState<LocalPlayer[]>([]);
  const [baseQuestions, setBaseQuestions] = useState<PreparedQuestion[]>([]);
  const [currentRound, setCurrentRound] = useState(0);
  const [currentPlayer, setCurrentPlayer] = useState(0);
  const [playerView, setPlayerView] = useState<PreparedQuestion | null>(null);
  const [revealView, setRevealView] = useState<PreparedQuestion | null>(null);
  const [roundAnswers, setRoundAnswers] = useState<Record<number, OfflineAnswer>>({});
  const [eliminated, setEliminated] = useState<number[]>([]);
  const questionStartedAtRef = useRef(0);

  useEffect(() => {
    setNames(readLocalPlayerNames());
  }, []);

  const startGame = useCallback(() => {
    const finalNames = names.map(
      (n, i) => n.trim() || t("local.playerPlaceholder", { n: i + 1 })
    );
    saveLocalPlayerNames(finalNames);
    setPlayers(
      finalNames.map((name) => ({
        name,
        score: 0,
        correctCount: 0,
        lifelineUsed: false,
      }))
    );
    setBaseQuestions(prepareQuestions(categories, rounds, questionSeconds));
    setCurrentRound(0);
    setCurrentPlayer(0);
    setRoundAnswers({});
    setEliminated([]);
    setPhase("handoff");
  }, [names, categories, rounds, questionSeconds, t]);

  const beginTurn = useCallback(() => {
    const base = baseQuestions[currentRound];
    if (!base) return;
    // خلط الاختيارات من جديد لكل لاعب حتى لا ينسخ موضع إجابة من قبله
    setPlayerView(shuffleOptions(base.riddle));
    setEliminated([]);
    questionStartedAtRef.current = Date.now();
    setPhase("playing");
  }, [baseQuestions, currentRound]);

  const finishTurn = useCallback(
    (optionIndex: number | null) => {
      if (!playerView || phase !== "playing") return;
      const elapsed = Date.now() - questionStartedAtRef.current;
      const result = scoreAnswer(
        playerView,
        optionIndex,
        elapsed,
        questionDurationMs
      );

      setRoundAnswers((prev) => ({ ...prev, [currentPlayer]: result }));
      setPlayers((prev) =>
        prev.map((p, i) =>
          i === currentPlayer
            ? {
                ...p,
                score: p.score + result.pointsEarned,
                correctCount: p.correctCount + (result.isCorrect ? 1 : 0),
              }
            : p
        )
      );

      if (currentPlayer + 1 < players.length) {
        setCurrentPlayer((p) => p + 1);
        setPhase("handoff");
      } else {
        const base = baseQuestions[currentRound];
        setRevealView(base ? shuffleOptions(base.riddle) : playerView);
        setPhase("reveal");
      }
    },
    [
      playerView,
      phase,
      currentPlayer,
      players.length,
      baseQuestions,
      currentRound,
      questionDurationMs,
    ]
  );

  const advanceRound = useCallback(() => {
    if (currentRound + 1 >= baseQuestions.length) {
      setPhase("finished");
      return;
    }
    setCurrentRound((r) => r + 1);
    setCurrentPlayer(0);
    setRoundAnswers({});
    setPhase("handoff");
  }, [currentRound, baseQuestions.length]);

  const playingRemaining = usePhaseTimer(
    questionDurationMs,
    phase === "playing",
    () => finishTurn(null),
    `${currentRound}-${currentPlayer}`
  );
  const revealRemaining = usePhaseTimer(
    LOCAL_REVEAL_MS,
    phase === "reveal",
    advanceRound,
    currentRound
  );

  const useLifeline = () => {
    if (!playerView || phase !== "playing") return;
    const player = players[currentPlayer];
    if (!player || player.lifelineUsed) return;
    setEliminated(
      lifelineEliminations(playerView, `local-${currentPlayer}-${playerView.riddle.id}`)
    );
    setPlayers((prev) =>
      prev.map((p, i) => (i === currentPlayer ? { ...p, lifelineUsed: true } : p))
    );
  };

  const leaderboard = useMemo(
    () =>
      players
        .map((p, i) => ({ ...p, index: i }))
        .sort((a, b) => b.score - a.score || b.correctCount - a.correctCount),
    [players]
  );

  const updateName = (index: number, value: string) =>
    setNames((prev) => prev.map((n, i) => (i === index ? value.slice(0, 20) : n)));

  if (phase === "setup") {
    return (
      <div className="flex flex-1 flex-col items-center gap-6 py-2">
        <header className="animate-fade-up flex flex-col items-center gap-2 text-center">
          <span className="inline-flex items-center gap-1.5 rounded-full border border-emerald-500/30 bg-emerald-500/10 px-3 py-1 text-xs font-semibold text-emerald-200">
            <WifiOff className="h-3.5 w-3.5" />
            <span>{t("common.worksOffline")}</span>
          </span>
          <h1 className="text-3xl font-black text-white sm:text-4xl">
            {t("local.title")}
          </h1>
          <p className="max-w-md text-sm leading-relaxed text-slate-400 sm:text-base">
            {t("local.subtitle")}
          </p>
        </header>

        <div className="w-full max-w-md">
          <OfflineSetup
            rounds={rounds}
            onRoundsChange={setRounds}
            categories={categories}
            onCategoriesChange={setCategories}
            questionSeconds={questionSeconds}
            onQuestionSecondsChange={setQuestionSeconds}
            onStart={startGame}
            startLabel={t("local.start")}
          >
            <div className="space-y-2.5">
              <span className="flex items-center gap-2 text-sm font-bold text-slate-200">
                <User className="h-4 w-4 text-violet-400" />
                <span>{t("local.playersCount", { count: names.length })}</span>
              </span>
              <div className="space-y-2">
                {names.map((name, i) => (
                  <div key={i} className="flex items-center gap-2">
                    <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-white/10 text-sm font-black text-slate-200">
                      {i + 1}
                    </span>
                    <input
                      type="text"
                      maxLength={20}
                      value={name}
                      onChange={(e) => updateName(i, e.target.value)}
                      placeholder={t("local.playerPlaceholder", { n: i + 1 })}
                      className="w-full rounded-2xl border border-white/10 bg-[#0d1122] px-4 py-3 text-sm font-bold text-white placeholder:text-slate-500 focus:border-violet-400/60 focus:outline-none"
                    />
                    {names.length > MIN_LOCAL_PLAYERS && (
                      <button
                        type="button"
                        aria-label={t("local.deletePlayer", { n: i + 1 })}
                        onClick={() =>
                          setNames((prev) => prev.filter((_, j) => j !== i))
                        }
                        className="flex h-10 w-10 shrink-0 cursor-pointer items-center justify-center rounded-xl border border-white/10 bg-white/[0.04] text-slate-400 transition hover:border-rose-400/50 hover:text-rose-300"
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    )}
                  </div>
                ))}
              </div>
              {names.length < MAX_LOCAL_PLAYERS && (
                <button
                  type="button"
                  onClick={() => setNames((prev) => [...prev, ""])}
                  className="inline-flex cursor-pointer items-center gap-1.5 rounded-xl border border-dashed border-white/20 px-3 py-2 text-xs font-extrabold text-slate-300 transition hover:border-violet-400/60 hover:text-white"
                >
                  <Plus className="h-4 w-4" />
                  <span>{t("local.addPlayer")}</span>
                </button>
              )}
            </div>
          </OfflineSetup>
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

  if (phase === "handoff") {
    const player = players[currentPlayer];
    return (
      <div className="animate-fade-up flex flex-1 flex-col items-center justify-center gap-6 py-4 text-center">
        <span className="rounded-xl border border-white/10 bg-[#121629] px-3 py-1.5 text-xs font-extrabold text-white sm:text-sm">
          {t("common.roundOf", {
            current: currentRound + 1,
            total: baseQuestions.length,
          })}
        </span>
        <div className="animate-pop-in flex h-20 w-20 items-center justify-center rounded-3xl bg-gradient-to-br from-violet-500 via-fuchsia-500 to-amber-400 shadow-lg shadow-violet-500/25 ring-1 ring-white/20">
          <Smartphone className="h-10 w-10 text-white" strokeWidth={2.2} />
        </div>
        <div className="space-y-2">
          <h1 className="text-2xl font-black text-white sm:text-3xl">
            {t("local.passPhone", { name: player?.name ?? "" })}
          </h1>
          <p className="text-sm font-semibold text-slate-400">
            {currentPlayer === 0 ? t("local.firstTurn") : t("local.nextTurn")}
          </p>
        </div>
        <button
          type="button"
          onClick={beginTurn}
          className="w-full max-w-sm cursor-pointer rounded-2xl bg-gradient-to-l from-violet-600 via-fuchsia-600 to-violet-600 px-6 py-4 text-base font-black text-white shadow-xl shadow-violet-600/25 transition hover:brightness-110 active:scale-[0.98]"
        >
          {t("local.imReady", { name: player?.name ?? "" })}
        </button>
      </div>
    );
  }

  if (phase === "finished") {
    const winner = leaderboard[0];
    return (
      <div className="animate-fade-up flex flex-1 flex-col gap-6 py-2">
        <section className="animate-pop-in relative overflow-hidden rounded-3xl border border-amber-400/30 bg-gradient-to-br from-amber-500/15 via-[#171a33] to-violet-600/15 p-6 text-center shadow-2xl shadow-black/40">
          <div className="mx-auto mb-3 flex h-16 w-16 items-center justify-center rounded-2xl bg-gradient-to-br from-amber-300 to-amber-500 text-slate-950 shadow-lg shadow-amber-500/30">
            <Trophy className="h-9 w-9" strokeWidth={2.2} />
          </div>
          <p className="text-xs font-bold tracking-wide text-amber-300">
            {t("leaderboard.finalResults")}
          </p>
          {winner && (
            <>
              <h1 className="mt-1 text-2xl font-black text-white sm:text-3xl">{winner.name}</h1>
              <p className="mt-1 text-sm font-bold text-amber-200/90">
                {t("leaderboard.champion", { score: winner.score })}
              </p>
            </>
          )}
        </section>

        <section className="rounded-3xl border border-white/10 bg-[#121629]/90 p-5 shadow-lg">
          <h2 className="mb-4 text-base font-extrabold text-white">
            {t("leaderboard.ranking")}
          </h2>
          <ul className="space-y-2.5">
            {leaderboard.map((entry, rank) => (
              <li
                key={entry.index}
                className={`flex items-center justify-between gap-3 rounded-2xl border px-4 py-3 ${
                  rank === 0
                    ? "border-amber-400/40 bg-amber-400/10"
                    : rank === 1
                      ? "border-slate-300/30 bg-slate-300/5"
                      : rank === 2
                        ? "border-orange-400/30 bg-orange-400/5"
                        : "border-white/5 bg-white/[0.03]"
                }`}
              >
                <span className="flex items-center gap-2.5 font-extrabold text-white">
                  {rank === 0 ? (
                    <Crown className="h-5 w-5 text-amber-300" />
                  ) : rank < 3 ? (
                    <Medal className="h-5 w-5 text-slate-300" />
                  ) : (
                    <span className="flex h-5 w-5 items-center justify-center text-sm font-black text-slate-400">
                      {rank + 1}
                    </span>
                  )}
                  <span>{entry.name}</span>
                  <span className="text-xs font-bold text-slate-400">
                    {t("local.correctCount", { count: entry.correctCount })}
                  </span>
                </span>
                <span className="font-black text-amber-300">{entry.score}</span>
              </li>
            ))}
          </ul>
        </section>

        <div className="flex flex-col gap-2.5">
          <button
            type="button"
            onClick={startGame}
            className="flex w-full cursor-pointer items-center justify-center gap-2 rounded-2xl bg-gradient-to-l from-violet-600 via-fuchsia-600 to-violet-600 px-6 py-4 text-base font-black text-white shadow-xl shadow-violet-600/25 transition hover:brightness-110 active:scale-[0.98]"
          >
            <RotateCcw className="h-5 w-5" />
            <span>{t("local.playAgain")}</span>
          </button>
          <button
            type="button"
            onClick={() => setPhase("setup")}
            className="w-full cursor-pointer rounded-2xl border border-white/10 bg-white/5 py-3 text-sm font-bold text-white transition hover:bg-white/10"
          >
            {t("local.changePlayers")}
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

  if (phase === "reveal" && revealView) {
    const isLastRound = currentRound + 1 >= baseQuestions.length;
    return (
      <QuestionView
        question={revealView}
        currentRound={currentRound}
        totalRounds={baseQuestions.length}
        remainingMs={revealRemaining}
        phase="reveal"
        score={players[currentPlayer]?.score ?? 0}
        answer={null}
        lifelineUsed
        eliminatedOptionIndices={[]}
        onSubmitAnswer={() => undefined}
        onUseLifeline={() => undefined}
        showPersonalResult={false}
        revealDurationMs={LOCAL_REVEAL_MS}
        questionDurationMs={questionDurationMs}
        revealFooter={
          <div className="mt-4 space-y-3">
            <ul className="space-y-2">
              {players.map((player, i) => {
                const ans = roundAnswers[i];
                return (
                  <li
                    key={i}
                    className="flex items-center justify-between gap-3 rounded-2xl border border-white/10 bg-[#0d1122]/70 px-4 py-2.5 text-sm"
                  >
                    <span className="flex items-center gap-2 font-extrabold text-white">
                      {ans?.isCorrect ? (
                        <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-400" />
                      ) : (
                        <XCircle className="h-4 w-4 shrink-0 text-rose-400" />
                      )}
                      <span>{player.name}</span>
                      <span className="text-xs font-bold text-slate-400">
                        {ans && ans.optionIndex !== null
                          ? ans.isCorrect
                            ? t("local.answerCorrect")
                            : t("local.answerWrong")
                          : t("local.answerTimeout")}
                      </span>
                    </span>
                    <span className="flex items-center gap-2 font-black">
                      <span className={ans?.isCorrect ? "text-emerald-300" : "text-slate-500"}>
                        +{ans?.pointsEarned ?? 0}
                      </span>
                      <span className="text-amber-300">{player.score}</span>
                    </span>
                  </li>
                );
              })}
            </ul>
            <button
              type="button"
              onClick={advanceRound}
              className="flex w-full cursor-pointer items-center justify-center gap-2 rounded-2xl bg-gradient-to-l from-violet-600 via-fuchsia-600 to-violet-600 px-5 py-3 text-sm font-black text-white shadow-lg shadow-violet-600/25 transition hover:brightness-110 active:scale-[0.98]"
            >
              <span>
                {isLastRound ? t("local.seeResults") : t("local.nextRound")}
              </span>
              <ForwardIcon className="h-4 w-4" />
            </button>
          </div>
        }
      />
    );
  }

  if (phase === "playing" && playerView) {
    const player = players[currentPlayer];
    return (
      <QuestionView
        question={playerView}
        currentRound={currentRound}
        totalRounds={baseQuestions.length}
        remainingMs={playingRemaining}
        phase="playing"
        score={player?.score ?? 0}
        answer={null}
        lifelineUsed={player?.lifelineUsed ?? false}
        eliminatedOptionIndices={eliminated}
        onSubmitAnswer={(i) => finishTurn(i)}
        onUseLifeline={useLifeline}
        questionDurationMs={questionDurationMs}
        playingStatusLabel={t("local.turnLabel", {
          name: player?.name ?? "",
        })}
        headerExtra={
          <span className="inline-flex items-center gap-1.5 rounded-xl border border-fuchsia-500/30 bg-fuchsia-500/10 px-2.5 py-1.5 text-xs font-extrabold text-fuchsia-200">
            <User className="h-3.5 w-3.5" />
            <span>{player?.name}</span>
          </span>
        }
      />
    );
  }

  return null;
}
