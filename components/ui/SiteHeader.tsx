"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { LogIn, LogOut, User, Users } from "lucide-react";
import { Logo } from "@/components/ui/Logo";
import { displayNameFor, useAuth } from "@/hooks/useAuth";

/** شريط علوي ثابت لصفحات اللعبة العامة (الصفحة الرئيسية وأنماط اللعب) */
export function SiteHeader() {
  const router = useRouter();
  const { user, profile, loading, signOut } = useAuth();

  const handleSignOut = async () => {
    await signOut();
    router.push("/");
  };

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

        <div className="flex shrink-0 items-center gap-2">
          {!loading && !user && (
            <Link
              href="/auth"
              className="inline-flex items-center gap-1.5 rounded-xl border border-white/15 bg-white/5 px-3.5 py-2.5 text-sm font-extrabold text-slate-100 transition hover:bg-white/10 active:scale-[0.98]"
            >
              <LogIn className="h-4 w-4 text-violet-300" />
              <span>دخول</span>
            </Link>
          )}

          {!loading && user && (
            <>
              <span className="inline-flex max-w-[9rem] items-center gap-1.5 rounded-xl border border-violet-500/30 bg-violet-500/10 px-3 py-2.5 text-sm font-extrabold text-violet-100 sm:max-w-[12rem]">
                <User className="h-4 w-4 shrink-0 text-violet-300" />
                <span className="truncate">
                  {displayNameFor(user, profile)}
                </span>
              </span>
              <button
                type="button"
                onClick={() => void handleSignOut()}
                className="inline-flex cursor-pointer items-center gap-1.5 rounded-xl border border-white/15 bg-white/5 px-3.5 py-2.5 text-sm font-extrabold text-slate-200 transition hover:border-rose-400/30 hover:bg-rose-500/10 hover:text-rose-200 active:scale-[0.98]"
              >
                <LogOut className="h-4 w-4" />
                <span>خروج</span>
              </button>
            </>
          )}

          <Link
            href="/online"
            className="inline-flex shrink-0 items-center gap-2 rounded-xl bg-gradient-to-l from-violet-600 via-fuchsia-600 to-violet-600 px-4 py-2.5 text-sm font-extrabold text-white shadow-lg shadow-violet-600/25 transition hover:brightness-110 active:scale-[0.98]"
          >
            <Users className="h-4 w-4" />
            <span>العب أونلاين</span>
          </Link>
        </div>
      </div>
    </header>
  );
}
