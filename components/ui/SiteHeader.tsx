"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { LogIn, LogOut, Menu, Users, X } from "lucide-react";
import { Logo } from "@/components/ui/Logo";
import { LangToggle } from "@/components/ui/LangToggle";
import { PlayerAvatar } from "@/components/PlayerAvatar";
import { displayNameFor, useAuth } from "@/hooks/useAuth";
import { useCentralLoginUrl } from "@/lib/use-central-login-url";
import { useLang, type DictKey } from "@/lib/i18n";

const NAV_LINKS: { href: string; labelKey: DictKey }[] = [
  { href: "/#modes", labelKey: "nav.modes" },
  { href: "/#how", labelKey: "nav.how" },
  { href: "/#categories", labelKey: "nav.categories" },
  { href: "/solo", labelKey: "nav.solo" },
  { href: "/local", labelKey: "nav.local" },
];

/** شريط علوي ثابت لصفحات اللعبة العامة (الصفحة الرئيسية وأنماط اللعب) */
export function SiteHeader() {
  const router = useRouter();
  const pathname = usePathname();
  const { user, profile, loading, signOut } = useAuth();
  const { lang, t } = useLang();
  const [menuOpen, setMenuOpen] = useState(false);
  // Central sign-in returns to the page the player is on (never /auth).
  const returnPath =
    pathname && !pathname.startsWith("/auth") ? pathname : "/online";
  const centralHref = useCentralLoginUrl(lang, returnPath);

  // إغلاق قائمة الموبايل عند تغيّر الصفحة
  useEffect(() => {
    setMenuOpen(false);
  }, [pathname]);

  const handleSignOut = async () => {
    setMenuOpen(false);
    await signOut();
    router.push("/");
  };

  const authActions = (
    <>
      {!loading && !user && (
        <a
          href={centralHref}
          onClick={() => setMenuOpen(false)}
          className="inline-flex items-center gap-1.5 rounded-xl border border-white/15 bg-white/5 px-3.5 py-2.5 text-sm font-extrabold text-slate-100 transition hover:bg-white/10 active:scale-[0.98]"
        >
          <LogIn className="h-4 w-4 text-violet-300" />
          <span>{t("nav.signIn")}</span>
        </a>
      )}

      {!loading && user && (
        <>
          <span className="inline-flex max-w-[9rem] items-center gap-1.5 rounded-xl border border-violet-500/30 bg-violet-500/10 px-3 py-2.5 text-sm font-extrabold text-violet-100 sm:max-w-[12rem]">
            <PlayerAvatar
              name={displayNameFor(user, profile, lang)}
              seed={profile?.avatar_seed}
              className="h-6 w-6 text-[10px]"
            />
            <span className="truncate">
              {displayNameFor(user, profile, lang)}
            </span>
          </span>
          <button
            type="button"
            onClick={() => void handleSignOut()}
            className="inline-flex cursor-pointer items-center gap-1.5 rounded-xl border border-white/15 bg-white/5 px-3.5 py-2.5 text-sm font-extrabold text-slate-200 transition hover:border-rose-400/30 hover:bg-rose-500/10 hover:text-rose-200 active:scale-[0.98]"
          >
            <LogOut className="h-4 w-4" />
            <span>{t("nav.signOut")}</span>
          </button>
        </>
      )}
    </>
  );

  return (
    <header className="sticky top-0 z-40 -mx-4 mb-6 border-b border-white/5 bg-[#090b14]/85 px-4 backdrop-blur-xl sm:-mx-6 sm:px-6">
      <div className="mx-auto flex h-16 w-full max-w-6xl items-center justify-between gap-2 sm:gap-3">
        <Link href="/" aria-label={t("nav.homeAria")} className="shrink-0">
          <Logo size="sm" />
        </Link>

        <nav
          className="hidden items-center gap-6 text-sm font-bold text-slate-300 md:flex"
          aria-label={t("nav.sectionsAria")}
        >
          {NAV_LINKS.map((link) => (
            <Link
              key={link.href}
              href={link.href}
              className="transition hover:text-white"
            >
              {t(link.labelKey)}
            </Link>
          ))}
        </nav>

        <div className="flex shrink-0 items-center gap-2">
          {/* إجراءات الحساب في الشريط (من sm فأعلى؛ على الموبايل داخل القائمة) */}
          <div className="hidden items-center gap-2 sm:flex">{authActions}</div>

          <LangToggle />

          <Link
            href="/online"
            aria-label={t("nav.playOnline")}
            className="inline-flex shrink-0 items-center gap-2 rounded-xl bg-gradient-to-l from-violet-600 via-fuchsia-600 to-violet-600 px-3 py-2.5 text-sm font-extrabold text-white shadow-lg shadow-violet-600/25 transition hover:brightness-110 active:scale-[0.98] sm:px-4"
          >
            <Users className="h-4 w-4" />
            <span className="hidden min-[420px]:inline">
              {t("nav.playOnline")}
            </span>
          </Link>

          <button
            type="button"
            onClick={() => setMenuOpen((open) => !open)}
            aria-expanded={menuOpen}
            aria-label={t(menuOpen ? "nav.closeMenu" : "nav.openMenu")}
            className="inline-flex shrink-0 cursor-pointer items-center justify-center rounded-xl border border-white/15 bg-white/5 p-2.5 text-slate-100 transition hover:bg-white/10 active:scale-[0.98] md:hidden"
          >
            {menuOpen ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
          </button>
        </div>
      </div>

      {/* قائمة الموبايل المنسدلة */}
      {menuOpen && (
        <div className="animate-fade-up border-t border-white/5 py-3 md:hidden">
          <nav
            className="mx-auto flex w-full max-w-6xl flex-col"
            aria-label={t("nav.sectionsAria")}
          >
            {NAV_LINKS.map((link) => (
              <Link
                key={link.href}
                href={link.href}
                onClick={() => setMenuOpen(false)}
                className="rounded-xl px-3 py-3 text-sm font-extrabold text-slate-200 transition hover:bg-white/5 hover:text-white"
              >
                {t(link.labelKey)}
              </Link>
            ))}

            <div className="mt-2 flex flex-wrap items-center gap-2 border-t border-white/5 px-3 pt-3">
              {authActions}
              <Link
                href="/online"
                onClick={() => setMenuOpen(false)}
                className="inline-flex items-center gap-2 rounded-xl bg-gradient-to-l from-violet-600 via-fuchsia-600 to-violet-600 px-4 py-2.5 text-sm font-extrabold text-white shadow-lg shadow-violet-600/25 transition hover:brightness-110 active:scale-[0.98]"
              >
                <Users className="h-4 w-4" />
                <span>{t("nav.playOnline")}</span>
              </Link>
            </div>
          </nav>
        </div>
      )}
    </header>
  );
}
