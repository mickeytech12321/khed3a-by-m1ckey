"use client";

import Link from "next/link";
import { Users } from "lucide-react";
import { Logo } from "@/components/ui/Logo";

/** شريط علوي ثابت لصفحات اللعبة العامة (الصفحة الرئيسية وأنماط اللعب) */
export function SiteHeader() {
  return (
    <header className="sticky top-0 z-40 -mx-4 mb-6 border-b border-white/5 bg-[#090b14]/85 px-4 backdrop-blur-xl sm:-mx-6 sm:px-6">
      <div className="mx-auto flex h-16 w-full max-w-6xl items-center justify-between gap-3">
        <Link href="/" aria-label="خدعة — الصفحة الرئيسية" className="shrink-0">
          <Logo size="sm" />
        </Link>

        <nav className="hidden items-center gap-6 text-sm font-bold text-slate-300 md:flex" aria-label="أقسام اللعبة">
          <Link href="/#modes" className="transition hover:text-white">
            أنماط اللعب
          </Link>
          <Link href="/#how" className="transition hover:text-white">
            إزاي تلعب؟
          </Link>
          <Link href="/#categories" className="transition hover:text-white">
            التصنيفات
          </Link>
          <Link href="/solo" className="transition hover:text-white">
            اللعب الفردي
          </Link>
          <Link href="/local" className="transition hover:text-white">
            نفس الجهاز
          </Link>
        </nav>

        <Link
          href="/online"
          className="inline-flex shrink-0 items-center gap-2 rounded-xl bg-gradient-to-l from-violet-600 via-fuchsia-600 to-violet-600 px-4 py-2.5 text-sm font-extrabold text-white shadow-lg shadow-violet-600/25 transition hover:brightness-110 active:scale-[0.98]"
        >
          <Users className="h-4 w-4" />
          <span>العب أونلاين</span>
        </Link>
      </div>
    </header>
  );
}
