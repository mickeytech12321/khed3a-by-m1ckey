"use client";

import type { ReactNode } from "react";
import { Layers, ListOrdered, Play, Timer } from "lucide-react";
import { CATEGORY_LIST, categoryText } from "@/data/riddles";
import {
  QUESTION_TIME_OPTIONS,
  ROUND_OPTIONS,
  getFilteredRiddles,
  type CategoryFilter,
} from "@/lib/game";
import { useLang } from "@/lib/i18n";

interface OfflineSetupProps {
  rounds: number;
  onRoundsChange: (rounds: number) => void;
  category: CategoryFilter;
  onCategoryChange: (category: CategoryFilter) => void;
  questionSeconds: number;
  onQuestionSecondsChange: (seconds: number) => void;
  onStart: () => void;
  startLabel: string;
  startDisabled?: boolean;
  /** حقول إضافية فوق الإعدادات (أسماء اللاعبين مثلاً) */
  children?: ReactNode;
}

/** إعدادات مباراة أوفلاين: عدد الجولات + وقت السؤال + التصنيف (نفس خيارات الأونلاين) */
export function OfflineSetup({
  rounds,
  onRoundsChange,
  category,
  onCategoryChange,
  questionSeconds,
  onQuestionSecondsChange,
  onStart,
  startLabel,
  startDisabled = false,
  children,
}: OfflineSetupProps) {
  const { lang, t } = useLang();
  const available = getFilteredRiddles(category).length;
  const effectiveRounds = Math.min(rounds, available);

  return (
    <section className="animate-pop-in w-full rounded-3xl border border-white/10 bg-[#121629]/85 p-5 shadow-2xl shadow-black/40 backdrop-blur-xl sm:p-7">
      <div className="space-y-6">
        {children}

        {/* عدد الجولات */}
        <div className="space-y-2.5">
          <span className="flex items-center gap-2 text-sm font-bold text-slate-200">
            <ListOrdered className="h-4 w-4 text-violet-400" />
            <span>{t("setup.rounds")}</span>
          </span>
          <div
            className="grid grid-cols-3 gap-2"
            role="radiogroup"
            aria-label={t("setup.rounds")}
          >
            {ROUND_OPTIONS.map((option) => {
              const disabled = option > available;
              const selected = rounds === option;
              return (
                <button
                  key={option}
                  type="button"
                  role="radio"
                  aria-checked={selected}
                  disabled={disabled}
                  onClick={() => onRoundsChange(option)}
                  className={`rounded-2xl border px-3 py-3 text-sm font-extrabold transition ${
                    selected
                      ? "border-violet-400 bg-violet-500/20 text-white shadow-lg shadow-violet-500/15"
                      : disabled
                        ? "cursor-not-allowed border-white/5 bg-white/[0.02] text-slate-600"
                        : "cursor-pointer border-white/10 bg-white/[0.04] text-slate-300 hover:border-violet-400/50 hover:bg-white/[0.07]"
                  }`}
                >
                  {t("setup.roundsButton", { count: option })}
                </button>
              );
            })}
          </div>
          {effectiveRounds < rounds && (
            <p className="text-xs font-semibold text-amber-300">
              {t("setup.availableWarning", {
                available,
                effective: effectiveRounds,
              })}
            </p>
          )}
        </div>

        {/* وقت السؤال */}
        <div className="space-y-2.5">
          <span className="flex items-center gap-2 text-sm font-bold text-slate-200">
            <Timer className="h-4 w-4 text-violet-400" />
            <span>{t("setup.questionTime")}</span>
          </span>
          <div
            className="grid grid-cols-4 gap-2"
            role="radiogroup"
            aria-label={t("setup.questionTime")}
          >
            {QUESTION_TIME_OPTIONS.map((seconds) => {
              const selected = questionSeconds === seconds;
              return (
                <button
                  key={seconds}
                  type="button"
                  role="radio"
                  aria-checked={selected}
                  onClick={() => onQuestionSecondsChange(seconds)}
                  className={`min-h-[44px] rounded-2xl border px-3 py-3 text-sm font-extrabold transition ${
                    selected
                      ? "border-violet-400 bg-violet-500/20 text-white shadow-lg shadow-violet-500/15"
                      : "cursor-pointer border-white/10 bg-white/[0.04] text-slate-300 hover:border-violet-400/50 hover:bg-white/[0.07]"
                  }`}
                >
                  {seconds}
                  {t("common.secondsShort")}
                </button>
              );
            })}
          </div>
        </div>

        {/* التصنيف */}
        <div className="space-y-2.5">
          <span className="flex items-center gap-2 text-sm font-bold text-slate-200">
            <Layers className="h-4 w-4 text-violet-400" />
            <span>{t("setup.category")}</span>
          </span>
          <div
            className="grid grid-cols-2 gap-2 sm:grid-cols-3"
            role="radiogroup"
            aria-label={t("setup.category")}
          >
            <button
              type="button"
              role="radio"
              aria-checked={category === "all"}
              onClick={() => onCategoryChange("all")}
              className={`rounded-2xl border px-3 py-3 text-start text-sm font-extrabold transition ${
                category === "all"
                  ? "border-violet-400 bg-violet-500/20 text-white shadow-lg shadow-violet-500/15"
                  : "cursor-pointer border-white/10 bg-white/[0.04] text-slate-300 hover:border-violet-400/50 hover:bg-white/[0.07]"
              }`}
            >
              <span className="block">🎲 {t("setup.categoryAll")}</span>
              <span className="mt-0.5 block text-[11px] font-semibold text-slate-400">
                {t("setup.categoryAllSub")}
              </span>
            </button>
            {CATEGORY_LIST.map((item) => {
              const selected = category === item.id;
              const catText = categoryText(item, lang);
              return (
                <button
                  key={item.id}
                  type="button"
                  role="radio"
                  aria-checked={selected}
                  onClick={() => onCategoryChange(item.id)}
                  className={`rounded-2xl border px-3 py-3 text-start text-sm font-extrabold transition ${
                    selected
                      ? "border-violet-400 bg-violet-500/20 text-white shadow-lg shadow-violet-500/15"
                      : "cursor-pointer border-white/10 bg-white/[0.04] text-slate-300 hover:border-violet-400/50 hover:bg-white/[0.07]"
                  }`}
                >
                  <span className="block">
                    {item.emoji} {catText.shortLabel}
                  </span>
                  <span className="mt-0.5 block text-[11px] font-semibold text-slate-400">
                    {catText.description}
                  </span>
                </button>
              );
            })}
          </div>
        </div>

        <button
          type="button"
          disabled={startDisabled}
          onClick={onStart}
          className="flex w-full cursor-pointer items-center justify-center gap-2 rounded-2xl bg-gradient-to-l from-violet-600 via-fuchsia-600 to-violet-600 px-6 py-4 text-base font-black text-white shadow-xl shadow-violet-600/25 transition hover:brightness-110 active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-50"
        >
          <Play className="h-5 w-5" />
          <span>{startLabel}</span>
        </button>
      </div>
    </section>
  );
}
