"use client";

import {
  Check,
  CheckCircle2,
  Clock,
  Hourglass,
  LogOut,
  Sparkles,
  Trophy,
  Users,
  WifiOff,
  XCircle,
} from "lucide-react";
import {
  CATEGORY_LIST,
  CATEGORY_MAP,
  categoryText,
  riddleText,
  type Riddle,
} from "@/data/riddles";
import {
  QUESTION_DURATION_MS,
  REVEAL_DURATION_MS,
  optionLetters,
  type GamePhase,
  type PlayerAnswer,
  type PresencePlayer,
} from "@/lib/game";
import { useLang } from "@/lib/i18n";
import { LangToggle } from "@/components/ui/LangToggle";
import { PlayerAvatar } from "@/components/PlayerAvatar";
import { useAvatarSeeds } from "@/hooks/useAvatarSeeds";

interface GameScreenProps {
  phase: GamePhase;
  riddle: Riddle;
  currentRound: number;
  totalRounds: number;
  remainingMs: number;
  /** مدة مرحلة السؤال الحالية بالمللي ثانية (من حالة الغرفة) */
  phaseDurationMs: number;
  myScore: number;
  myAnswer: PlayerAnswer | null;
  answeredCount: number;
  totalPlayers: number;
  /** اللاعبون وحالة إجابتهم في الجولة الحالية */
  players: PresencePlayer[];
  answeredPlayerIds: string[];
  myId: string;
  hasUsedLifeline: boolean;
  eliminatedOptionIndices: number[];
  onSubmitAnswer: (optionIndex: number) => void;
  onUseLifeline: () => void;
  onLeave?: () => void;
}

export function GameScreen({
  phase,
  riddle,
  currentRound,
  totalRounds,
  remainingMs,
  phaseDurationMs,
  myScore,
  myAnswer,
  answeredCount,
  totalPlayers,
  players,
  answeredPlayerIds,
  myId,
  hasUsedLifeline,
  eliminatedOptionIndices,
  onSubmitAnswer,
  onUseLifeline,
  onLeave,
}: GameScreenProps) {
  const { lang, t } = useLang();
  const isReveal = phase === "reveal";
  const categoryMeta = CATEGORY_MAP[riddle.category] ?? CATEGORY_LIST[0];
  const category = categoryText(categoryMeta, lang);
  const text = riddleText(riddle, lang);
  const letters = optionLetters(lang);

  const totalDuration = isReveal
    ? REVEAL_DURATION_MS
    : phaseDurationMs > 0
      ? phaseDurationMs
      : QUESTION_DURATION_MS;
  const progressPercent = Math.max(
    0,
    Math.min(100, (remainingMs / totalDuration) * 100)
  );
  const secondsLeft = Math.ceil(remainingMs / 1000);
  const isUrgent = !isReveal && secondsLeft <= 5 && secondsLeft > 0;

  const timerColor = isReveal
    ? "from-violet-500 to-fuchsia-500"
    : secondsLeft <= 4
      ? "from-rose-500 to-red-500"
      : secondsLeft <= 8
        ? "from-amber-400 to-orange-500"
        : "from-emerald-400 to-teal-400";

  const avatarSeeds = useAvatarSeeds(players.map((player) => player.id));
  const answeredSet = new Set(answeredPlayerIds);
  const canUseLifeline = !isReveal && !myAnswer && !hasUsedLifeline;
  const isLastRound = currentRound + 1 >= totalRounds;

  return (
    <div className="animate-fade-up flex flex-1 flex-col gap-4 sm:gap-5">
      {/* شريط المعلومات العلوي */}
      <header className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <span className="rounded-xl border border-white/10 bg-[#121629] px-3 py-1.5 text-xs font-extrabold text-white sm:text-sm">
            {t("common.roundOf", {
              current: currentRound + 1,
              total: totalRounds,
            })}
          </span>
          <span className="inline-flex items-center gap-1 rounded-xl border border-white/10 bg-white/[0.04] px-2.5 py-1.5 text-xs font-bold text-slate-200">
            <span>{categoryMeta.emoji}</span>
            <span>{category.shortLabel}</span>
          </span>
        </div>

        <div className="flex items-center gap-2">
          <span
            className="inline-flex items-center gap-1.5 rounded-xl border border-white/10 bg-white/[0.04] px-2.5 py-1.5 text-xs font-bold text-slate-300"
            aria-label={t("game.answeredAria")}
          >
            <Users className="h-3.5 w-3.5 text-violet-400" />
            <span>
              {answeredCount}/{totalPlayers}
            </span>
          </span>
          <span className="inline-flex items-center gap-1.5 rounded-xl border border-amber-400/25 bg-amber-400/10 px-3 py-1.5 text-xs font-extrabold text-amber-300 sm:text-sm">
            <Trophy className="h-3.5 w-3.5" />
            <span>{myScore}</span>
          </span>
          <LangToggle />
          {onLeave && (
            <button
              type="button"
              onClick={onLeave}
              className="inline-flex cursor-pointer items-center gap-1.5 rounded-xl border border-white/10 bg-white/[0.04] px-2.5 py-1.5 text-xs font-bold text-slate-300 transition hover:border-rose-400/40 hover:text-rose-300"
            >
              <LogOut className="h-3.5 w-3.5" />
              {t("game.leave")}
            </button>
          )}
        </div>
      </header>

      {/* عداد الوقت */}
      <div className="space-y-2">
        <div className="flex items-center justify-between text-xs font-bold">
          <span className="flex items-center gap-1.5 text-slate-300">
            <Clock
              className={`h-4 w-4 ${isUrgent ? "animate-pulse text-rose-400" : "text-slate-400"}`}
            />
            <span>
              {isReveal
                ? isLastRound
                  ? t("common.showingFinal")
                  : t("common.nextRoundSoon")
                : myAnswer
                  ? t("game.waitingOthers")
                  : t("common.timeLeft")}
            </span>
          </span>
          <span
            className={`font-mono text-base font-black ${
              isUrgent ? "scale-110 text-rose-400 transition" : "text-white"
            }`}
          >
            {secondsLeft}
            {t("common.secondsShort")}
          </span>
        </div>

        <div className="h-2.5 w-full overflow-hidden rounded-full bg-white/10">
          <div
            className={`h-full rounded-full bg-gradient-to-l ${timerColor} transition-[width] duration-100 ease-linear`}
            style={{ width: `${progressPercent}%` }}
          />
        </div>
      </div>

      {/* مين جاوب ومين لسه */}
      {players.length > 0 && (
        <section
          aria-label={t("game.whoAnswered")}
          className="rounded-2xl border border-white/10 bg-white/[0.03] px-3 py-2.5"
        >
          <p className="mb-2 flex items-center gap-1.5 text-xs font-extrabold text-slate-300">
            <Users className="h-3.5 w-3.5 text-violet-400" />
            <span>{t("game.whoAnswered")}</span>
            <span className="text-slate-500">
              {answeredCount}/{totalPlayers}
            </span>
          </p>
          <ul className="flex flex-wrap gap-1.5">
            {players.map((player) => {
              const answered = answeredSet.has(player.id);
              const offline = !player.isOnline;
              return (
                <li
                  key={player.id}
                  className={`inline-flex items-center gap-1.5 rounded-full border py-1 pe-2.5 ps-1 text-xs font-bold transition ${
                    answered
                      ? "border-emerald-400/50 bg-emerald-500/15 text-emerald-200"
                      : offline
                        ? "border-white/5 bg-white/[0.02] text-slate-500 opacity-60"
                        : "border-amber-400/40 bg-amber-500/10 text-amber-200"
                  }`}
                >
                  <PlayerAvatar
                    name={player.name}
                    seed={avatarSeeds[player.id] ?? player.avatarSeed}
                    className="h-6 w-6 text-[10px]"
                  />
                  <span>
                    {player.id === myId ? t("game.you") : player.name}
                  </span>
                  {answered ? (
                    <span className="inline-flex items-center gap-0.5">
                      <Check className="h-3.5 w-3.5" />
                      {t("game.answered")}
                    </span>
                  ) : offline ? (
                    <span className="inline-flex items-center gap-0.5">
                      <WifiOff className="h-3.5 w-3.5" />
                      {t("lobby.disconnected")}
                    </span>
                  ) : isReveal ? (
                    <span>{t("game.didntAnswer")}</span>
                  ) : (
                    <span className="inline-flex items-center gap-0.5">
                      <Hourglass className="h-3.5 w-3.5" />
                      {t("game.notYet")}
                    </span>
                  )}
                </li>
              );
            })}
          </ul>
        </section>
      )}

      {/* بطاقة السؤال */}
      <section className="animate-pop-in rounded-3xl border border-white/10 bg-[#121629]/90 p-5 shadow-2xl shadow-black/40 sm:p-7">
        <h1 dir="auto" className="text-center text-lg font-extrabold leading-relaxed text-white sm:text-2xl sm:leading-relaxed">
          {text.question}
        </h1>
      </section>

      {/* زر كارت الخدعة (Lifeline) */}
      <div className="flex justify-center">
        <button
          type="button"
          disabled={!canUseLifeline}
          onClick={onUseLifeline}
          className={`inline-flex min-h-[44px] items-center gap-2 rounded-2xl border px-4 py-2.5 text-xs font-extrabold transition sm:text-sm ${
            canUseLifeline
              ? "cursor-pointer border-amber-400/50 bg-gradient-to-l from-amber-500/20 to-yellow-500/10 text-amber-200 shadow-lg shadow-amber-500/10 hover:border-amber-300 hover:bg-amber-400/25 active:scale-95"
              : "cursor-not-allowed border-white/10 bg-white/[0.03] text-slate-500"
          }`}
        >
          <Sparkles className="h-4 w-4" />
          <span>{hasUsedLifeline ? t("common.lifelineUsed") : t("common.lifeline")}</span>
        </button>
      </div>

      {/* الاختيارات الأربعة */}
      <section className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        {text.options.map((option, index) => {
          const isEliminated =
            !isReveal && eliminatedOptionIndices.includes(index);
          const isSelected = myAnswer?.optionIndex === index;
          const isCorrect = index === riddle.correctIndex;

          let cardClass =
            "border-white/10 bg-[#14192e] text-slate-100 hover:border-violet-400/60 hover:bg-[#1a203b] cursor-pointer active:scale-[0.98]";
          let badgeClass = "bg-white/10 text-slate-200";
          let statusIcon: React.ReactNode = null;

          if (isReveal) {
            if (isCorrect) {
              cardClass =
                "border-emerald-400/80 bg-emerald-500/15 text-emerald-100 shadow-lg shadow-emerald-500/10";
              badgeClass = "bg-emerald-500 text-slate-950";
              statusIcon = (
                <CheckCircle2 className="h-5 w-5 shrink-0 text-emerald-400" />
              );
            } else if (isSelected && !isCorrect) {
              cardClass = "border-rose-400/80 bg-rose-500/15 text-rose-100";
              badgeClass = "bg-rose-500 text-white";
              statusIcon = (
                <XCircle className="h-5 w-5 shrink-0 text-rose-400" />
              );
            } else {
              cardClass = "border-white/5 bg-[#101324] text-slate-500 opacity-60";
              badgeClass = "bg-white/5 text-slate-500";
            }
          } else if (isEliminated) {
            cardClass =
              "border-white/5 bg-[#0e1120] text-slate-600 line-through opacity-40 cursor-not-allowed";
            badgeClass = "bg-white/5 text-slate-600";
          } else if (isSelected) {
            cardClass =
              "border-violet-400 bg-violet-500/20 text-white shadow-lg shadow-violet-500/15 cursor-default";
            badgeClass = "bg-violet-500 text-white";
          } else if (myAnswer) {
            cardClass =
              "border-white/5 bg-[#111526] text-slate-400 opacity-70 cursor-default";
            badgeClass = "bg-white/5 text-slate-400";
          }

          return (
            <button
              key={index}
              type="button"
              disabled={isReveal || isEliminated || Boolean(myAnswer)}
              onClick={() => onSubmitAnswer(index)}
              className={`flex min-h-[64px] items-center gap-3 rounded-2xl border p-4 text-start text-sm font-bold transition duration-200 sm:text-base ${cardClass}`}
            >
              <span
                className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-xl text-sm font-black transition ${badgeClass}`}
              >
                {letters[index]}
              </span>
              <span dir="auto" className="flex-1 leading-snug">{option}</span>
              {statusIcon}
            </button>
          );
        })}
      </section>

      {/* بطاقة النتيجة والشرح بعد انتهاء الوقت أو إجابة الكل */}
      {isReveal && (
        <section
          className={`animate-pop-in rounded-3xl border p-5 shadow-xl ${
            myAnswer?.isCorrect
              ? "border-emerald-500/35 bg-emerald-500/10"
              : "border-rose-500/35 bg-rose-500/10"
          }`}
        >
          <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
            <h2
              className={`text-base font-black sm:text-lg ${
                myAnswer?.isCorrect ? "text-emerald-300" : "text-rose-300"
              }`}
            >
              {myAnswer
                ? myAnswer.isCorrect
                  ? t("common.correct")
                  : t("common.wrong")
                : t("common.timeUp")}
            </h2>
            <span
              className={`rounded-full px-3 py-1 text-xs font-black ${
                myAnswer?.isCorrect
                  ? "bg-emerald-500/20 text-emerald-200"
                  : "bg-white/10 text-slate-300"
              }`}
            >
              {myAnswer?.isCorrect
                ? t("common.plusPoints", { points: myAnswer.pointsEarned })
                : t("common.zeroPoints")}
            </span>
          </div>
          <p dir="auto" className="text-sm leading-relaxed text-slate-200">
            {text.explanation}
          </p>
        </section>
      )}
    </div>
  );
}
