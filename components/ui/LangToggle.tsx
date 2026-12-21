"use client";

import { Languages } from "lucide-react";
import { useLang } from "@/lib/i18n";

/** زر تبديل اللغة (عربي/EN) — مدمج ويظهر على الموبايل أيضاً */
export function LangToggle({ className = "" }: { className?: string }) {
  const { lang, toggleLang, t } = useLang();
  const isArabic = lang === "ar";

  return (
    <button
      type="button"
      onClick={toggleLang}
      aria-label={t(isArabic ? "nav.switchToEnglish" : "nav.switchToArabic")}
      title={t(isArabic ? "nav.switchToEnglish" : "nav.switchToArabic")}
      className={`inline-flex shrink-0 cursor-pointer items-center gap-1.5 rounded-xl border border-white/15 bg-white/5 px-2.5 py-2.5 text-xs font-extrabold text-slate-100 transition hover:bg-white/10 active:scale-[0.98] ${className}`}
    >
      <Languages className="h-4 w-4 text-violet-300" />
      <span>{isArabic ? "EN" : "عربي"}</span>
    </button>
  );
}
