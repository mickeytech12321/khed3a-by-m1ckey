"use client";

import type { ReactNode } from "react";
import { CheckCircle2, Clock, Sparkles, Trophy, XCircle } from "lucide-react";
import { CATEGORY_MAP, categoryText, riddleText } from "@/data/riddles";
import {
  QUESTION_DURATION_MS,
  REVEAL_DURATION_MS,
  optionLetters,
} from "@/lib/game";
import { useLang } from "@/lib/i18n";
import type { OfflineAnswer, PreparedQuestion } from "@/lib/offline";

interface QuestionViewProps {
  question: PreparedQuestion;
  currentRound: number;
  totalRounds: number;
  remainingMs: number;
  phase: "playing" | "reveal";
  score: number;
  answer: OfflineAnswer | null;
  lifelineUsed: boolean;
  eliminatedOptionIndices: number[];
  onSubmitAnswer: (optionIndex: number) => void;
  onUseLifeline: () => void;
  /** شارة إضافية في الشريط العلوي (اسم اللاعب الحالي مثلاً) */
  headerExtra?: ReactNode;
  /** إظهار بانر نتيجتك الشخصية عند الكشف (يُخفى في كشف «نفس الجهاز» الجماعي) */
  showPersonalResult?: boolean;
  /** محتوى أسفل الشرح عند الكشف (زر التالي / نتائج اللاعبين) */
  revealFooter?: ReactNode;
  /** نص حالة العداد أثناء اللعب */
  playingStatusLabel?: string;
  /** مدة مرحلة الكشف (الافتراضي مثل الأونلاين) */
  revealDurationMs?: number;
  /** مدة مرحلة السؤال بالمللي ثانية (من إعدادات المباراة) */
  questionDurationMs?: number;
}

/**
 * عرض السؤال الأوفلاين — نفس لغة تصميم شاشة اللعب الأونلاين
 * (الألوان والبطاقات نفسها) لكن بلا أي اعتماد على الشبكة.
 */
export function QuestionView({
  question,
  currentRound,
  totalRounds,
  remainingMs,
  phase,
  score,
  answer,
  lifelineUsed,
  eliminatedOptionIndices,
  onSubmitAnswer,
  onUseLifeline,
  headerExtra,
  showPersonalResult = true,
  revealFooter,
  playingStatusLabel,
  revealDurationMs = REVEAL_DURATION_MS,
  questionDurationMs = QUESTION_DURATION_MS,
}: QuestionViewProps) {
  const { lang, t } = useLang();
  const isReveal = phase === "reveal";
  const text = riddleText(question.riddle, lang);
  const letters = optionLetters(lang);
  const category = CATEGORY_MAP[question.riddle.category];

  const totalDuration = isReveal ? revealDurationMs : questionDurationMs;
  const progressPercent = Math.max(
    0,
    Math.min(100, (remainingMs / totalDuration) * 100)
  );
  const secondsLeft = Math.ceil(remainingMs / 1000);
  const isUrgent = !isReveal && secondsLeft <= 5 && secondsLeft > 0;
  const isLastRound = currentRound + 1 >= totalRounds;

  const timerColor = isReveal
    ? "from-violet-500 to-fuchsia-500"
    : secondsLeft <= 4
      ? "from-rose-500 to-red-500"
      : secondsLeft <= 8
        ? "from-amber-400 to-orange-500"
        : "from-emerald-400 to-teal-400";

  const canUseLifeline = !isReveal && !answer && !lifelineUsed;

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
            <span>{category.emoji}</span>
            <span>{categoryText(category, lang).shortLabel}</span>
          </span>
          {headerExtra}
        </div>

        <span className="inline-flex items-center gap-1.5 rounded-xl border border-amber-400/25 bg-amber-400/10 px-3 py-1.5 text-xs font-extrabold text-amber-300 sm:text-sm">
          <Trophy className="h-3.5 w-3.5" />
          <span>{score}</span>
        </span>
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
                : (playingStatusLabel ?? t("common.timeLeft"))}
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

      {/* بطاقة السؤال */}
      <section className="animate-pop-in rounded-3xl border border-white/10 bg-[#121629]/90 p-5 shadow-2xl shadow-black/40 sm:p-7">
        <h1 dir="auto" className="text-center text-lg font-extrabold leading-relaxed text-white sm:text-2xl sm:leading-relaxed">
          {text.question}
        </h1>
      </section>

      {/* زر كارت الخدعة */}
      {!isReveal && (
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
            <span>
              {lifelineUsed ? t("common.lifelineUsed") : t("common.lifeline")}
            </span>
          </button>
        </div>
      )}

      {/* الاختيارات الأربعة */}
      <section className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        {question.optionOrder.map((_, index) => {
          const option = text.options[question.optionOrder[index]];
          const isEliminated =
            !isReveal && eliminatedOptionIndices.includes(index);
          const isSelected = answer?.optionIndex === index;
          const isCorrect = index === question.correctIndex;

          let cardClass =
            "border-white/10 bg-[#14192e] text-slate-100 hover:border-violet-400/60 hover:bg-[#1a203b] cursor-pointer active:scale-[0.98]";
          let badgeClass = "bg-white/10 text-slate-200";
          let statusIcon: ReactNode = null;

          if (isReveal) {
            if (isCorrect) {
              cardClass =
                "border-emerald-400/80 bg-emerald-500/15 text-emerald-100 shadow-lg shadow-emerald-500/10";
              badgeClass = "bg-emerald-500 text-slate-950";
              statusIcon = (
                <CheckCircle2 className="h-5 w-5 shrink-0 text-emerald-400" />
              );
            } else if (isSelected && showPersonalResult) {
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
          } else if (answer) {
            cardClass =
              "border-white/5 bg-[#111526] text-slate-400 opacity-70 cursor-default";
            badgeClass = "bg-white/5 text-slate-400";
          }

          return (
            <button
              key={index}
              type="button"
              disabled={isReveal || isEliminated || Boolean(answer)}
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

      {/* الشرح والنتيجة بعد الإجابة */}
      {isReveal && (
        <section
          className={`animate-pop-in rounded-3xl border p-5 shadow-xl ${
            showPersonalResult && answer?.isCorrect
              ? "border-emerald-500/35 bg-emerald-500/10"
              : showPersonalResult
                ? "border-rose-500/35 bg-rose-500/10"
                : "border-violet-500/35 bg-violet-500/10"
          }`}
        >
          {showPersonalResult && (
            <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
              <h2
                className={`text-base font-black sm:text-lg ${
                  answer?.isCorrect ? "text-emerald-300" : "text-rose-300"
                }`}
              >
                {answer && answer.optionIndex !== null
                  ? answer.isCorrect
                    ? t("common.correct")
                    : t("common.wrong")
                  : t("common.timeUp")}
              </h2>
              <span
                className={`rounded-full px-3 py-1 text-xs font-black ${
                  answer?.isCorrect
                    ? "bg-emerald-500/20 text-emerald-200"
                    : "bg-white/10 text-slate-300"
                }`}
              >
                {answer?.isCorrect
                  ? t("common.plusPoints", { points: answer.pointsEarned })
                  : t("common.zeroPoints")}
              </span>
            </div>
          )}
          <p dir="auto" className="text-sm leading-relaxed text-slate-200">
            {text.explanation}
          </p>
          {revealFooter}
        </section>
      )}
    </div>
  );
}
