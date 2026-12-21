"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import {
  ArrowLeft,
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
import { CATEGORY_LIST, RIDDLES } from "@/data/riddles";
import { ARABIC_OPTION_LETTERS, getFilteredRiddles } from "@/lib/game";
import { readSoloStats, type SoloStats } from "@/lib/offline";
import { Logo } from "@/components/ui/Logo";

interface LandingPageProps {
  /** كود غرفة قادم من رابط دعوة قديم (/?room=XXXX) */
  initialRoomCode?: string;
}

/** أسئلة التجربة السريعة في بطاقة العرض (من بنك الأسئلة نفسه) */
const DEMO_RIDDLE_IDS = ["logic-1", "detective-1", "pattern-1", "emoji-1"];

export function LandingPage({ initialRoomCode = "" }: LandingPageProps) {
  const [stats, setStats] = useState<SoloStats | null>(null);
  const [demoIndex, setDemoIndex] = useState(0);
  const [demoPick, setDemoPick] = useState<number | null>(null);

  useEffect(() => {
    setStats(readSoloStats());
  }, []);

  const demoRiddle =
    RIDDLES.find((r) => r.id === DEMO_RIDDLE_IDS[demoIndex]) ?? RIDDLES[0];
  const demoRevealed = demoPick !== null;

  const nextDemo = () => {
    setDemoIndex((i) => (i + 1) % DEMO_RIDDLE_IDS.length);
    setDemoPick(null);
  };

  return (
    <div className="flex flex-col gap-12 sm:gap-16">
      {/* ===== دعوة غرفة أونلاين (روابط قديمة) ===== */}
      {initialRoomCode && (
        <section className="animate-pop-in flex flex-col items-center justify-between gap-4 rounded-3xl border border-amber-400/30 bg-amber-400/10 p-5 text-center sm:flex-row sm:text-right">
          <div>
            <p className="text-sm font-extrabold text-amber-200">
              وصلك رابط دعوة لغرفة أونلاين!
            </p>
            <p className="mt-1 text-sm font-semibold text-slate-300">
              كود الغرفة:{" "}
              <span dir="ltr" className="font-mono font-black tracking-[0.25em] text-amber-300">
                {initialRoomCode}
              </span>
            </p>
          </div>
          <Link
            href={`/online?room=${initialRoomCode}`}
            className="inline-flex shrink-0 items-center gap-2 rounded-2xl bg-gradient-to-l from-violet-600 via-fuchsia-600 to-violet-600 px-6 py-3.5 text-sm font-black text-white shadow-xl shadow-violet-600/25 transition hover:brightness-110 active:scale-[0.98]"
          >
            <span>ادخل الغرفة</span>
            <ArrowLeft className="h-4 w-4" />
          </Link>
        </section>
      )}

      {/* ===== البطل (Hero) ===== */}
      <section className="khed3a-hero grid items-stretch gap-8 rounded-[2rem] p-5 sm:p-9 lg:grid-cols-12">
        <div className="flex flex-col justify-center gap-6 py-2 lg:col-span-7">
          <div className="flex flex-wrap items-center gap-2">
            <span className="inline-flex items-center gap-1.5 rounded-full border border-violet-500/30 bg-violet-500/10 px-3 py-1 text-xs font-semibold text-violet-200">
              <Zap className="h-3.5 w-3.5 text-amber-400" />
              <span>تحدي ألغاز جماعي سريع</span>
            </span>
            <span className="inline-flex items-center gap-1.5 rounded-full border border-emerald-500/30 bg-emerald-500/10 px-3 py-1 text-xs font-semibold text-emerald-200">
              <WifiOff className="h-3.5 w-3.5" />
              <span>فيه لعب أوفلاين من غير نت</span>
            </span>
          </div>

          <div className="flex justify-start">
            <Logo size="lg" />
          </div>

          <h1 className="text-3xl font-black leading-[1.2] tracking-tight text-white sm:text-5xl sm:leading-[1.15]">
            مين هيقع في الخدعة؟
          </h1>

          <p className="max-w-2xl text-base leading-relaxed text-slate-300 sm:text-lg">
            ألغاز سريعة وخدع ذكية، و15 ثانية بس لكل سؤال. العب لوحدك وكسّر
            أحسن نتيجة ليك، أو سلّم الموبايل لأصحابك على نفس الجهاز، أو اعمل
            غرفة أونلاين وتحداهم مباشرة.
          </p>

          <div className="flex flex-wrap items-center gap-3 pt-1">
            <Link
              href="#modes"
              className="inline-flex items-center gap-2 whitespace-nowrap rounded-xl bg-gradient-to-l from-violet-600 via-fuchsia-600 to-violet-600 px-6 py-3.5 text-sm font-extrabold text-white shadow-lg shadow-violet-600/25 transition hover:brightness-110 active:scale-[0.98] sm:text-base"
            >
              <span>ابدأ اللعب</span>
              <ArrowLeft className="h-4 w-4" />
            </Link>
            <Link
              href="/online"
              className="inline-flex items-center gap-2 whitespace-nowrap rounded-xl border border-white/15 bg-[#121629] px-6 py-3.5 text-sm font-extrabold text-slate-100 transition hover:bg-[#191f38] active:scale-[0.98] sm:text-base"
            >
              <Users className="h-4 w-4 text-fuchsia-400" />
              <span>العب أونلاين مع أصحابك</span>
            </Link>
          </div>

          {stats && stats.gamesPlayed > 0 && (
            <p className="inline-flex w-fit items-center gap-2 rounded-xl border border-amber-400/25 bg-amber-400/10 px-3 py-2 text-xs font-extrabold text-amber-200">
              <Trophy className="h-4 w-4" />
              <span>
                أحسن نتيجة ليك في اللعب الفردي: {stats.bestScore} نقطة — تقدر
                تكسرها؟
              </span>
            </p>
          )}
        </div>

        {/* بطاقة عرض تفاعلية: جرّب سؤال بنفسك */}
        <div className="flex flex-col justify-between gap-5 rounded-2xl border border-white/10 bg-[#121629]/90 p-5 shadow-2xl shadow-black/40 sm:p-6 lg:col-span-5">
          <div className="flex items-center justify-between border-b border-white/10 pb-3 text-xs text-slate-400">
            <span className="font-bold text-slate-200">جرّب سؤال على السريع</span>
            <span className="inline-flex items-center gap-1 font-bold">
              <Clock className="h-3.5 w-3.5 text-violet-300" />
              15 ثانية في اللعبة
            </span>
          </div>

          <div className="space-y-3">
            <p className="text-center text-base font-extrabold leading-relaxed text-white sm:text-lg">
              {demoRiddle.question}
            </p>
            <div className="grid grid-cols-1 gap-2">
              {demoRiddle.options.map((option, index) => {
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
                    className={`flex min-h-[52px] items-center gap-3 rounded-2xl border p-3 text-right text-sm font-bold transition duration-200 ${cls}`}
                  >
                    <span
                      className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-xl text-sm font-black ${badge}`}
                    >
                      {ARABIC_OPTION_LETTERS[index]}
                    </span>
                    <span className="flex-1 leading-snug">{option}</span>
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
                    ? "إجابة عبقرية!"
                    : "وقعت في الخدعة!"}
                </p>
                <p className="text-sm leading-relaxed text-slate-200">
                  {demoRiddle.explanation}
                </p>
                <button
                  type="button"
                  onClick={nextDemo}
                  className="mt-3 inline-flex cursor-pointer items-center gap-1.5 rounded-xl border border-white/15 bg-white/5 px-3 py-2 text-xs font-extrabold text-white transition hover:bg-white/10"
                >
                  <RotateCcw className="h-3.5 w-3.5" />
                  <span>جرّب سؤال تاني</span>
                </button>
              </div>
            )}
          </div>

          <div className="grid grid-cols-2 gap-3 border-t border-white/10 pt-4">
            <div className="space-y-1">
              <div className="flex items-center gap-1.5 text-xs font-extrabold text-amber-300">
                <Sparkles className="h-3.5 w-3.5" />
                <span>كارت الخدعة</span>
              </div>
              <p className="text-xs leading-relaxed text-slate-400">
                مرة واحدة في المباراة، احذف إجابتين غلط وخلي فرصتك النص بالنص.
              </p>
            </div>
            <div className="space-y-1">
              <div className="flex items-center gap-1.5 text-xs font-extrabold text-emerald-300">
                <Zap className="h-3.5 w-3.5" />
                <span>السرعة = نقاط</span>
              </div>
              <p className="text-xs leading-relaxed text-slate-400">
                الإجابة الصح بتديك من 500 لـ1000 نقطة على قد سرعتك.
              </p>
            </div>
          </div>
        </div>
      </section>

      {/* ===== أنماط اللعب ===== */}
      <section id="modes" className="scroll-mt-24 space-y-5">
        <div className="space-y-1.5">
          <h2 className="text-2xl font-black text-white sm:text-3xl">أنماط اللعب</h2>
          <p className="text-sm font-semibold text-slate-400 sm:text-base">
            اختار الطريقة اللي تناسب قعدتك — اتنين منهم بيشتغلوا من غير إنترنت خالص.
          </p>
        </div>

        <div className="grid gap-4 md:grid-cols-3">
          <Link
            href="/solo"
            className="group rounded-3xl border border-white/10 bg-[#121629]/85 p-6 shadow-xl shadow-black/30 transition hover:border-violet-400/50 hover:bg-[#161b34]"
          >
            <div className="mb-4 flex items-center justify-between">
              <span className="flex h-12 w-12 items-center justify-center rounded-2xl bg-gradient-to-br from-violet-500 to-fuchsia-500 text-white shadow-lg shadow-violet-500/25">
                <User className="h-6 w-6" />
              </span>
              <span className="inline-flex items-center gap-1 rounded-full border border-emerald-500/30 bg-emerald-500/10 px-2.5 py-1 text-[11px] font-extrabold text-emerald-200">
                <WifiOff className="h-3 w-3" />
                أوفلاين
              </span>
            </div>
            <h3 className="text-lg font-black text-white">اللعب الفردي</h3>
            <p className="mt-1.5 text-sm leading-relaxed text-slate-400">
              تحدى نفسك في جولات سريعة، اجمع نقاط على قد سرعتك، وكسّر أحسن
              نتيجة ليك. نتيجتك بتتحفظ على جهازك.
            </p>
            <span className="mt-4 inline-flex items-center gap-1.5 text-sm font-extrabold text-violet-300 transition group-hover:gap-2.5">
              <span>ابدأ التحدي</span>
              <ArrowLeft className="h-4 w-4" />
            </span>
          </Link>

          <Link
            href="/local"
            className="group rounded-3xl border border-white/10 bg-[#121629]/85 p-6 shadow-xl shadow-black/30 transition hover:border-fuchsia-400/50 hover:bg-[#161b34]"
          >
            <div className="mb-4 flex items-center justify-between">
              <span className="flex h-12 w-12 items-center justify-center rounded-2xl bg-gradient-to-br from-fuchsia-500 to-pink-500 text-white shadow-lg shadow-fuchsia-500/25">
                <Smartphone className="h-6 w-6" />
              </span>
              <span className="inline-flex items-center gap-1 rounded-full border border-emerald-500/30 bg-emerald-500/10 px-2.5 py-1 text-[11px] font-extrabold text-emerald-200">
                <WifiOff className="h-3 w-3" />
                أوفلاين
              </span>
            </div>
            <h3 className="text-lg font-black text-white">نفس الجهاز</h3>
            <p className="mt-1.5 text-sm leading-relaxed text-slate-400">
              من 2 لـ6 لاعبين على موبايل واحد: كل واحد يجاوب على نفس السؤال في
              دوره، وبعدين نكشف مين وقع في الخدعة.
            </p>
            <span className="mt-4 inline-flex items-center gap-1.5 text-sm font-extrabold text-fuchsia-300 transition group-hover:gap-2.5">
              <span>العبوا سوا</span>
              <ArrowLeft className="h-4 w-4" />
            </span>
          </Link>

          <Link
            href="/online"
            className="group rounded-3xl border border-white/10 bg-[#121629]/85 p-6 shadow-xl shadow-black/30 transition hover:border-amber-400/50 hover:bg-[#161b34]"
          >
            <div className="mb-4 flex items-center justify-between">
              <span className="flex h-12 w-12 items-center justify-center rounded-2xl bg-gradient-to-br from-amber-400 to-orange-500 text-slate-950 shadow-lg shadow-amber-500/25">
                <Users className="h-6 w-6" />
              </span>
              <span className="inline-flex items-center gap-1 rounded-full border border-amber-400/30 bg-amber-400/10 px-2.5 py-1 text-[11px] font-extrabold text-amber-200">
                <Zap className="h-3 w-3" />
                مباشر
              </span>
            </div>
            <h3 className="text-lg font-black text-white">أونلاين</h3>
            <p className="mt-1.5 text-sm leading-relaxed text-slate-400">
              اعمل غرفة بحسابك الموحّد وابعت الكود أو رابط الدعوة لأصحابك،
              والعبوا ضد بعض لحظة بلحظة من أي مكان.
            </p>
            <span className="mt-4 inline-flex items-center gap-1.5 text-sm font-extrabold text-amber-300 transition group-hover:gap-2.5">
              <span>اعمل غرفة</span>
              <ArrowLeft className="h-4 w-4" />
            </span>
          </Link>
        </div>
      </section>

      {/* ===== إزاي تلعب؟ ===== */}
      <section id="how" className="scroll-mt-24 space-y-5">
        <div className="space-y-1.5">
          <h2 className="text-2xl font-black text-white sm:text-3xl">إزاي تلعب؟</h2>
          <p className="text-sm font-semibold text-slate-400 sm:text-base">
            القواعد بسيطة، بس الأسئلة هي اللي فيها الخدعة.
          </p>
        </div>

        <div className="grid gap-4 sm:grid-cols-3">
          <div className="rounded-3xl border border-white/10 bg-[#121629]/85 p-6">
            <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-violet-500/20 text-base font-black text-violet-300">
              1
            </span>
            <h3 className="mt-3 text-base font-black text-white">اقرأ السؤال بسرعة</h3>
            <p className="mt-1 text-sm leading-relaxed text-slate-400">
              كل سؤال ليه 15 ثانية بس، والأسئلة مصممة تخدع اللي بيجاوب من غير
              ما يفكر.
            </p>
          </div>
          <div className="rounded-3xl border border-white/10 bg-[#121629]/85 p-6">
            <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-fuchsia-500/20 text-base font-black text-fuchsia-300">
              2
            </span>
            <h3 className="mt-3 text-base font-black text-white">اختار قبل ما الوقت يخلص</h3>
            <p className="mt-1 text-sm leading-relaxed text-slate-400">
              اختار إجابة واحدة من أربعة. محتار؟ استخدم كارت الخدعة مرة واحدة
              واحذف إجابتين غلط.
            </p>
          </div>
          <div className="rounded-3xl border border-white/10 bg-[#121629]/85 p-6">
            <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-amber-400/20 text-base font-black text-amber-300">
              3
            </span>
            <h3 className="mt-3 text-base font-black text-white">الأسرع يكسب أكتر</h3>
            <p className="mt-1 text-sm leading-relaxed text-slate-400">
              الصح السريع ياخد لحد 1000 نقطة، وبعد كل سؤال بنشرح لك الخدعة
              كانت فين.
            </p>
          </div>
        </div>
      </section>

      {/* ===== التصنيفات ===== */}
      <section id="categories" className="scroll-mt-24 space-y-5">
        <div className="space-y-1.5">
          <h2 className="text-2xl font-black text-white sm:text-3xl">تصنيفات الأسئلة</h2>
          <p className="text-sm font-semibold text-slate-400 sm:text-base">
            {RIDDLES.length} سؤال في 4 تصنيفات — دوس على أي تصنيف وابدأ بيه على طول.
          </p>
        </div>

        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {CATEGORY_LIST.map((item) => (
            <Link
              key={item.id}
              href={`/solo?category=${item.id}`}
              className="group rounded-3xl border border-white/10 bg-[#121629]/85 p-5 transition hover:border-violet-400/50 hover:bg-[#161b34]"
            >
              <span className="text-3xl" aria-hidden="true">
                {item.emoji}
              </span>
              <h3 className="mt-3 text-base font-black text-white">{item.label}</h3>
              <p className="mt-1 text-sm leading-relaxed text-slate-400">{item.description}</p>
              <p className="mt-3 inline-flex items-center gap-1.5 text-xs font-extrabold text-violet-300">
                <span>{getFilteredRiddles(item.id).length} سؤال</span>
                <ArrowLeft className="h-3.5 w-3.5 transition group-hover:-translate-x-0.5" />
              </p>
            </Link>
          ))}
        </div>
      </section>

      {/* ===== التذييل ===== */}
      <footer className="flex flex-col items-center gap-4 border-t border-white/5 pt-8 pb-2 text-center">
        <Logo size="sm" />
        <p className="max-w-md text-sm font-semibold leading-relaxed text-slate-400">
          خدعة — ألغاز سريعة وخدع ذكية تلعبها لوحدك أو مع أصحابك، أونلاين أو
          أوفلاين.
        </p>
        <div className="flex flex-wrap items-center justify-center gap-x-5 gap-y-2 text-sm font-bold text-slate-400">
          <Link href="/solo" className="transition hover:text-white">
            اللعب الفردي
          </Link>
          <Link href="/local" className="transition hover:text-white">
            نفس الجهاز
          </Link>
          <Link href="/online" className="transition hover:text-white">
            أونلاين
          </Link>
          <a
            href="https://by-m1ckey.vercel.app"
            target="_blank"
            rel="noreferrer"
            className="transition hover:text-white"
          >
            ألعاب ومشاريع M1ckey
          </a>
        </div>
      </footer>
    </div>
  );
}
