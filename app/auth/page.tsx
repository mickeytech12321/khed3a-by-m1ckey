"use client";

/**
 * No in-game login form: sign-in lives on the central accounts page.
 * This route only forwards old /auth links (preserving ?next=) there.
 */
import { Suspense, useEffect } from "react";
import { useSearchParams } from "next/navigation";
import { Loader2, LogIn } from "lucide-react";
import { Logo } from "@/components/ui/Logo";
import { LangToggle } from "@/components/ui/LangToggle";
import { safeNextPath } from "@/lib/auth";
import { centralLoginUrl } from "@/lib/central-auth";
import { useLang } from "@/lib/i18n";
import { useCentralLoginUrl } from "@/lib/use-central-login-url";

function AuthRedirect() {
  const { lang, t } = useLang();
  const searchParams = useSearchParams();
  const next = safeNextPath(searchParams.get("next"));
  const target = useCentralLoginUrl(lang, next);

  useEffect(() => {
    window.location.replace(centralLoginUrl(lang, next));
  }, [lang, next]);

  return (
    <div className="flex flex-1 flex-col items-center justify-center gap-6">
      <div className="flex items-center gap-3">
        <Logo size="sm" />
        <LangToggle />
      </div>
      <section className="animate-pop-in w-full max-w-md rounded-3xl border border-white/10 bg-[#121629]/85 p-6 text-center shadow-2xl shadow-black/40 backdrop-blur-xl sm:p-7">
        <div className="space-y-4">
          <h1 className="text-xl font-black text-white">
            {t("auth.centralTitle")}
          </h1>
          <p className="text-sm leading-relaxed text-slate-300">
            {t("auth.centralText")}
          </p>
          <p className="flex items-center justify-center gap-2 text-sm font-bold text-violet-200">
            <Loader2 className="h-4 w-4 animate-spin" />
            <span>{t("auth.redirectingCentral")}</span>
          </p>
          <a
            href={target}
            className="flex w-full items-center justify-center gap-2.5 rounded-2xl bg-gradient-to-l from-violet-600 via-fuchsia-600 to-violet-600 px-5 py-4 text-base font-extrabold text-white shadow-lg shadow-violet-600/25 transition hover:brightness-110 active:scale-[0.99]"
          >
            <LogIn className="h-5 w-5" />
            <span>{t("auth.goSignIn")}</span>
          </a>
          <p className="text-xs font-semibold text-slate-400">
            {t("auth.oneAccount")}
          </p>
        </div>
      </section>
    </div>
  );
}

export default function AuthPage() {
  return (
    <Suspense
      fallback={
        <div className="flex flex-1 items-center justify-center">
          <Loader2 className="h-8 w-8 animate-spin text-violet-400" />
        </div>
      }
    >
      <AuthRedirect />
    </Suspense>
  );
}
