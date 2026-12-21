"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import {
  ArrowLeft,
  ArrowRight,
  CheckCircle2,
  Clock,
  RotateCcw,
  Smartphone,
  Sparkles,
  Trophy,
  User,
  Users,
  WifiOff,
  XCircle,
  Zap,
} from "lucide-react";
import { CATEGORY_LIST, RIDDLES, categoryText, riddleText } from "@/data/riddles";
import { getFilteredRiddles, optionLetters } from "@/lib/game";
import { useLang } from "@/lib/i18n";
import { readSoloStats, type SoloStats } from "@/lib/offline";
import { Logo } from "@/components/ui/Logo";

interface LandingPageProps {
  /** كود غرفة قادم من رابط دعوة قديم (/?room=XXXX) */
  initialRoomCode?: string;
}

/** أسئلة التجربة السريعة في بطاقة العرض (من بنك الأسئلة نفسه) */
const DEMO_RIDDLE_IDS = ["logic-1", "detective-1", "pattern-1", "emoji-1"];

export function LandingPage({ initialRoomCode = "" }: LandingPageProps) {
  const { lang, t } = useLang();
  const ForwardIcon = lang === "ar" ? ArrowLeft : ArrowRight;
  const [stats, setStats] = useState<SoloStats | null>(null);
  const [demoIndex, setDemoIndex] = useState(0);
  const [demoPick, setDemoPick] = useState<number | null>(null);

  useEffect(() => {
    setStats(readSoloStats());
  }, []);

  const demoRiddle =
    RIDDLES.find((r) => r.id === DEMO_RIDDLE_IDS[demoIndex]) ?? RIDDLES[0];
  const demoText = riddleText(demoRiddle, lang);
  const demoRevealed = demoPick !== null;

  const nextDemo = () => {
    setDemoIndex((i) => (i + 1) % DEMO_RIDDLE_IDS.length);
    setDemoPick(null);
  };

  return (
    <div className="flex flex-col gap-10 sm:gap-16">
      {/* ===== دعوة غرفة أونلاين (روابط قديمة) ===== */}
      {initialRoomCode && (
        <section className="animate-pop-in flex flex-col items-center justify-between gap-4 rounded-3xl border border-amber-400/30 bg-amber-400/10 p-5 text-center sm:flex-row sm:text-start">
          <div>
            <p className="text-sm font-extrabold text-amber-200">
              {t("landing.inviteTitle")}
            </p>
            <p className="mt-1 text-sm font-semibold text-slate-300">
              {t("landing.inviteCode")}{" "}
              <span dir="ltr" className="font-mono font-black tracking-[0.25em] text-amber-300">
                {initialRoomCode}
              </span>
            </p>
          </div>
          <Link
            href={`/online?room=${initialRoomCode}`}
            className="inline-flex w-full shrink-0 items-center justify-center gap-2 rounded-2xl bg-gradient-to-l from-violet-600 via-fuchsia-600 to-violet-600 px-6 py-3.5 text-sm font-black text-white shadow-xl shadow-violet-600/25 transition hover:brightness-110 active:scale-[0.98] sm:w-auto"
          >
            <span>{t("landing.enterRoom")}</span>
            <ForwardIcon className="h-4 w-4" />
          </Link>
        </section>
      )}

      {/* ===== البطل (Hero) ===== */}
      <section className="khed3a-hero grid items-stretch gap-6 rounded-[2rem] p-5 sm:gap-8 sm:p-9 lg:grid-cols-12">
        <div className="flex flex-col justify-center gap-6 py-2 lg:col-span-7">
          <div className="flex flex-wrap items-center gap-2">
            <span className="inline-flex items-center gap-1.5 rounded-full border border-violet-500/30 bg-violet-500/10 px-3 py-1 text-xs font-semibold text-violet-200">
              <Zap className="h-3.5 w-3.5 text-amber-400" />
              <span>{t("landing.badgeFast")}</span>
            </span>
            <span className="inline-flex items-center gap-1.5 rounded-full border border-emerald-500/30 bg-emerald-500/10 px-3 py-1 text-xs font-semibold text-emerald-200">
              <WifiOff className="h-3.5 w-3.5" />
              <span>{t("landing.badgeOffline")}</span>
            </span>
          </div>

          <div className="flex justify-start">
            <Logo size="lg" />
          </div>

          <h1 className="text-3xl font-black leading-[1.2] tracking-tight text-white sm:text-5xl sm:leading-[1.15]">
            {t("landing.heroTitle")}
          </h1>

          <p className="max-w-2xl text-base leading-relaxed text-slate-300 sm:text-lg">
            {t("landing.heroText")}
          </p>

          <div className="flex flex-col gap-3 pt-1 sm:flex-row sm:flex-wrap sm:items-center">
            <Link
              href="#modes"
              className="inline-flex w-full items-center justify-center gap-2 whitespace-nowrap rounded-xl bg-gradient-to-l from-violet-600 via-fuchsia-600 to-violet-600 px-6 py-3.5 text-sm font-extrabold text-white shadow-lg shadow-violet-600/25 transition hover:brightness-110 active:scale-[0.98] sm:w-auto sm:text-base"
            >
              <span>{t("landing.startPlaying")}</span>
              <ForwardIcon className="h-4 w-4" />
            </Link>
            <Link
              href="/online"
              className="inline-flex w-full items-center justify-center gap-2 whitespace-nowrap rounded-xl border border-white/15 bg-[#121629] px-6 py-3.5 text-sm font-extrabold text-slate-100 transition hover:bg-[#191f38] active:scale-[0.98] sm:w-auto sm:text-base"
            >
              <Users className="h-4 w-4 text-fuchsia-400" />
              <span>{t("landing.playOnlineFriends")}</span>
            </Link>
          </div>

          {stats && stats.gamesPlayed > 0 && (
            <p className="inline-flex w-fit items-center gap-2 rounded-xl border border-amber-400/25 bg-amber-400/10 px-3 py-2 text-xs font-extrabold text-amber-200">
              <Trophy className="h-4 w-4" />
              <span>{t("landing.bestScore", { score: stats.bestScore })}</span>
            </p>
          )}
        </div>

        {/* بطاقة عرض تفاعلية: جرّب سؤال بنفسك */}
        <div className="flex flex-col justify-between gap-5 rounded-2xl border border-white/10 bg-[#121629] p-5 shadow-2xl shadow-black/40 sm:p-6 lg:col-span-5">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/10 pb-3 text-xs text-slate-400">
            <span className="font-bold text-slate-200">{t("landing.demoTitle")}</span>
            <span className="inline-flex items-center gap-1 font-bold">
              <Clock className="h-3.5 w-3.5 text-violet-300" />
              {t("landing.demoTime")}
            </span>
          </div>

          <div className="space-y-3">
            <p dir="auto" className="text-center text-base font-extrabold leading-relaxed text-white sm:text-lg">
              {demoText.question}
            </p>
            <div className="grid grid-cols-1 gap-2">
              {demoText.options.map((option, index) => {
                const isCorrect = index === demoRiddle.correctIndex;
                const isPicked = demoPick === index;
                let cls =
                  "border-white/10 bg-[#14192e] text-slate-100 hover:border-violet-400/60 hover:bg-[#1a203b] cursor-pointer active:scale-[0.98]";
                let badge = "bg-white/10 text-slate-200";
                if (demoRevealed) {
                  if (isCorrect) {
                    cls = "border-emerald-400/80 bg-emerald-500/15 text-emerald-100";
                    badge = "bg-emerald-500 text-slate-950";
                  } else if (isPicked) {
                    cls = "border-rose-400/80 bg-rose-500/15 text-rose-100";
                    badge = "bg-rose-500 text-white";
                  } else {
                    cls = "border-white/5 bg-[#101324] text-slate-500 opacity-60";
                    badge = "bg-white/5 text-slate-500";
                  }
                }
                return (
                  <button
                    key={index}
                    type="button"
                    disabled={demoRevealed}
                    onClick={() => setDemoPick(index)}
                    className={`flex min-h-[52px] items-center gap-3 rounded-2xl border p-3 text-start text-sm font-bold transition duration-200 ${cls}`}
                  >
                    <span
                      className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-xl text-sm font-black ${badge}`}
                    >
                      {optionLetters(lang)[index]}
                    </span>
                    <span dir="auto" className="flex-1 leading-snug">{option}</span>
                    {demoRevealed && isCorrect && (
                      <CheckCircle2 className="h-5 w-5 shrink-0 text-emerald-400" />
                    )}
                    {demoRevealed && isPicked && !isCorrect && (
                      <XCircle className="h-5 w-5 shrink-0 text-rose-400" />
                    )}
                  </button>
                );
              })}
            </div>

            {demoRevealed && (
              <div
                className={`animate-pop-in rounded-2xl border p-4 ${
                  demoPick === demoRiddle.correctIndex
                    ? "border-emerald-500/35 bg-emerald-500/10"
                    : "border-rose-500/35 bg-rose-500/10"
                }`}
              >
                <p
                  className={`mb-1 text-sm font-black ${
                    demoPick === demoRiddle.correctIndex
                      ? "text-emerald-300"
                      : "text-rose-300"
                  }`}
                >
                  {demoPick === demoRiddle.correctIndex
                    ? t("common.correct")
                    : t("common.wrong")}
                </p>
                <p dir="auto" className="text-sm leading-relaxed text-slate-200">
                  {demoText.explanation}
                </p>
                <button
                  type="button"
                  onClick={nextDemo}
                  className="mt-3 inline-flex min-h-[44px] cursor-pointer items-center gap-1.5 rounded-xl border border-white/15 bg-white/5 px-3.5 py-2 text-xs font-extrabold text-white transition hover:bg-white/10"
                >
                  <RotateCcw className="h-3.5 w-3.5" />
                  <span>{t("landing.demoNext")}</span>
                </button>
              </div>
            )}
          </div>

          <div className="grid grid-cols-1 gap-3 border-t border-white/10 pt-4 min-[480px]:grid-cols-2">
            <div className="space-y-1">
              <div className="flex items-center gap-1.5 text-xs font-extrabold text-amber-300">
                <Sparkles className="h-3.5 w-3.5" />
                <span>{t("landing.lifelineTitle")}</span>
              </div>
              <p className="text-xs leading-relaxed text-slate-400">
                {t("landing.lifelineText")}
              </p>
            </div>
            <div className="space-y-1">
              <div className="flex items-center gap-1.5 text-xs font-extrabold text-emerald-300">
                <Zap className="h-3.5 w-3.5" />
                <span>{t("landing.speedTitle")}</span>
              </div>
              <p className="text-xs leading-relaxed text-slate-400">
                {t("landing.speedText")}
              </p>
            </div>
          </div>
        </div>
      </section>

      {/* ===== أنماط اللعب ===== */}
      <section id="modes" className="khed3a-lazy-section scroll-mt-24 space-y-5">
        <div className="space-y-1.5">
          <h2 className="text-2xl font-black text-white sm:text-3xl">{t("landing.modesTitle")}</h2>
          <p className="text-sm font-semibold text-slate-400 sm:text-base">
            {t("landing.modesSubtitle")}
          </p>
        </div>

        <div className="grid gap-4 md:grid-cols-3">
          <Link
            href="/solo"
            className="group rounded-3xl border border-white/10 bg-[#121629] p-5 shadow-xl shadow-black/30 transition-colors hover:border-violet-400/50 hover:bg-[#161b34] sm:p-6"
          >
            <div className="mb-4 flex items-center justify-between">
              <span className="flex h-12 w-12 items-center justify-center rounded-2xl bg-gradient-to-br from-violet-500 to-fuchsia-500 text-white shadow-lg shadow-violet-500/25">
                <User className="h-6 w-6" />
              </span>
              <span className="inline-flex items-center gap-1 rounded-full border border-emerald-500/30 bg-emerald-500/10 px-2.5 py-1 text-[11px] font-extrabold text-emerald-200">
                <WifiOff className="h-3 w-3" />
                {t("landing.offlineBadge")}
              </span>
            </div>
            <h3 className="text-lg font-black text-white">{t("landing.soloTitle")}</h3>
            <p className="mt-1.5 text-sm leading-relaxed text-slate-400">
              {t("landing.soloText")}
            </p>
            <span className="mt-4 inline-flex items-center gap-1.5 text-sm font-extrabold text-violet-300 transition group-hover:gap-2.5">
              <span>{t("landing.soloCta")}</span>
              <ForwardIcon className="h-4 w-4" />
            </span>
          </Link>

          <Link
            href="/local"
            className="group rounded-3xl border border-white/10 bg-[#121629] p-5 shadow-xl shadow-black/30 transition-colors hover:border-fuchsia-400/50 hover:bg-[#161b34] sm:p-6"
          >
            <div className="mb-4 flex items-center justify-between">
              <span className="flex h-12 w-12 items-center justify-center rounded-2xl bg-gradient-to-br from-fuchsia-500 to-pink-500 text-white shadow-lg shadow-fuchsia-500/25">
                <Smartphone className="h-6 w-6" />
              </span>
              <span className="inline-flex items-center gap-1 rounded-full border border-emerald-500/30 bg-emerald-500/10 px-2.5 py-1 text-[11px] font-extrabold text-emerald-200">
                <WifiOff className="h-3 w-3" />
                {t("landing.offlineBadge")}
              </span>
            </div>
            <h3 className="text-lg font-black text-white">{t("landing.localTitle")}</h3>
            <p className="mt-1.5 text-sm leading-relaxed text-slate-400">
              {t("landing.localText")}
            </p>
            <span className="mt-4 inline-flex items-center gap-1.5 text-sm font-extrabold text-fuchsia-300 transition group-hover:gap-2.5">
              <span>{t("landing.localCta")}</span>
              <ForwardIcon className="h-4 w-4" />
            </span>
          </Link>

          <Link
            href="/online"
            className="group rounded-3xl border border-white/10 bg-[#121629] p-5 shadow-xl shadow-black/30 transition-colors hover:border-amber-400/50 hover:bg-[#161b34] sm:p-6"
          >
            <div className="mb-4 flex items-center justify-between">
              <span className="flex h-12 w-12 items-center justify-center rounded-2xl bg-gradient-to-br from-amber-400 to-orange-500 text-slate-950 shadow-lg shadow-amber-500/25">
                <Users className="h-6 w-6" />
              </span>
              <span className="inline-flex items-center gap-1 rounded-full border border-amber-400/30 bg-amber-400/10 px-2.5 py-1 text-[11px] font-extrabold text-amber-200">
                <Zap className="h-3 w-3" />
                {t("landing.liveBadge")}
              </span>
            </div>
            <h3 className="text-lg font-black text-white">{t("landing.onlineTitle")}</h3>
            <p className="mt-1.5 text-sm leading-relaxed text-slate-400">
              {t("landing.onlineText")}
            </p>
            <span className="mt-4 inline-flex items-center gap-1.5 text-sm font-extrabold text-amber-300 transition group-hover:gap-2.5">
              <span>{t("landing.onlineCta")}</span>
              <ForwardIcon className="h-4 w-4" />
            </span>
          </Link>
        </div>
      </section>

      {/* ===== إزاي تلعب؟ ===== */}
      <section id="how" className="khed3a-lazy-section scroll-mt-24 space-y-5">
        <div className="space-y-1.5">
          <h2 className="text-2xl font-black text-white sm:text-3xl">{t("landing.howTitle")}</h2>
          <p className="text-sm font-semibold text-slate-400 sm:text-base">
            {t("landing.howSubtitle")}
          </p>
        </div>

        <div className="grid gap-4 sm:grid-cols-3">
          <div className="rounded-3xl border border-white/10 bg-[#121629] p-5 sm:p-6">
            <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-violet-500/20 text-base font-black text-violet-300">
              1
            </span>
            <h3 className="mt-3 text-base font-black text-white">{t("landing.step1Title")}</h3>
            <p className="mt-1 text-sm leading-relaxed text-slate-400">
              {t("landing.step1Text")}
            </p>
          </div>
          <div className="rounded-3xl border border-white/10 bg-[#121629] p-5 sm:p-6">
            <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-fuchsia-500/20 text-base font-black text-fuchsia-300">
              2
            </span>
            <h3 className="mt-3 text-base font-black text-white">{t("landing.step2Title")}</h3>
            <p className="mt-1 text-sm leading-relaxed text-slate-400">
              {t("landing.step2Text")}
            </p>
          </div>
          <div className="rounded-3xl border border-white/10 bg-[#121629] p-5 sm:p-6">
            <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-amber-400/20 text-base font-black text-amber-300">
              3
            </span>
            <h3 className="mt-3 text-base font-black text-white">{t("landing.step3Title")}</h3>
            <p className="mt-1 text-sm leading-relaxed text-slate-400">
              {t("landing.step3Text")}
            </p>
          </div>
        </div>
      </section>

      {/* ===== التصنيفات ===== */}
      <section id="categories" className="khed3a-lazy-section scroll-mt-24 space-y-5">
        <div className="space-y-1.5">
          <h2 className="text-2xl font-black text-white sm:text-3xl">{t("landing.categoriesTitle")}</h2>
          <p className="text-sm font-semibold text-slate-400 sm:text-base">
            {t("landing.categoriesSubtitle", { count: RIDDLES.length })}
          </p>
        </div>

        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {CATEGORY_LIST.map((item) => {
            const cat = categoryText(item, lang);
            return (
              <Link
                key={item.id}
                href={`/solo?category=${item.id}`}
                className="group rounded-3xl border border-white/10 bg-[#121629] p-5 transition-colors hover:border-violet-400/50 hover:bg-[#161b34]"
              >
                <span className="text-3xl" aria-hidden="true">
                  {item.emoji}
                </span>
                <h3 className="mt-3 text-base font-black text-white">{cat.label}</h3>
                <p className="mt-1 text-sm leading-relaxed text-slate-400">{cat.description}</p>
                <p className="mt-3 inline-flex items-center gap-1.5 text-xs font-extrabold text-violet-300">
                  <span>{t("landing.categoryQuestions", { count: getFilteredRiddles(item.id).length })}</span>
                  <ForwardIcon
                    className={`h-3.5 w-3.5 transition ${lang === "ar" ? "group-hover:-translate-x-0.5" : "group-hover:translate-x-0.5"}`}
                  />
                </p>
              </Link>
            );
          })}
        </div>
      </section>

      {/* ===== التذييل ===== */}
      <footer className="flex flex-col items-center gap-4 border-t border-white/5 pt-8 pb-2 text-center">
        <Logo size="sm" />
        <p className="max-w-md text-sm font-semibold leading-relaxed text-slate-400">
          {t("landing.footerText")}
        </p>
        <div className="flex flex-wrap items-center justify-center gap-x-5 gap-y-2 text-sm font-bold text-slate-400">
          <Link href="/solo" className="transition hover:text-white">
            {t("nav.solo")}
          </Link>
          <Link href="/local" className="transition hover:text-white">
            {t("nav.local")}
          </Link>
          <Link href="/online" className="transition hover:text-white">
            {t("nav.playOnline")}
          </Link>
          <a
            href="https://by-m1ckey.vercel.app"
            target="_blank"
            rel="noreferrer"
            className="transition hover:text-white"
          >
            {t("landing.footerByMickey")}
          </a>
        </div>
      </footer>
    </div>
  );
}
