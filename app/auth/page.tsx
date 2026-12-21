"use client";

import {
  Suspense,
  useCallback,
  useEffect,
  useRef,
  useState,
  type FormEvent,
} from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import Script from "next/script";
import { ArrowLeft, ArrowRight, Loader2, Lock, Mail } from "lucide-react";
import { Logo } from "@/components/ui/Logo";
import { LangToggle } from "@/components/ui/LangToggle";
import { Toast } from "@/components/ui/Toast";
import { useAuth } from "@/hooks/useAuth";
import {
  mapAuthError,
  resendConfirmation,
  safeNextPath,
  signInWithGoogle,
  signInWithPassword,
  signUpWithPassword,
} from "@/lib/auth";
import { useLang } from "@/lib/i18n";

const TURNSTILE_SITE_KEY = process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY ?? "";

interface TurnstileRenderOptions {
  sitekey: string;
  theme?: "light" | "dark" | "auto";
  language?: string;
  callback?: (token: string) => void;
  "expired-callback"?: () => void;
  "error-callback"?: () => void;
}

interface TurnstileApi {
  render: (container: HTMLElement, options: TurnstileRenderOptions) => string;
  reset: (widgetId?: string) => void;
  remove: (widgetId?: string) => void;
}

declare global {
  interface Window {
    turnstile?: TurnstileApi;
  }
}

function GoogleIcon() {
  return (
    <svg className="h-5 w-5" viewBox="0 0 24 24" aria-hidden="true">
      <path
        fill="#4285F4"
        d="M23.49 12.27c0-.79-.07-1.54-.19-2.27H12v4.51h6.47a5.53 5.53 0 0 1-2.4 3.58v3h3.86c2.26-2.09 3.56-5.17 3.56-8.82z"
      />
      <path
        fill="#34A853"
        d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.86-3c-1.08.72-2.45 1.16-4.07 1.16-3.13 0-5.78-2.11-6.73-4.96H1.29v3.09A11.99 11.99 0 0 0 12 24z"
      />
      <path
        fill="#FBBC05"
        d="M5.27 14.29A7.2 7.2 0 0 1 4.89 12c0-.8.14-1.57.38-2.29V6.62H1.29a12 12 0 0 0 0 10.76l3.98-3.09z"
      />
      <path
        fill="#EA4335"
        d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42A11.98 11.98 0 0 0 12 0 11.99 11.99 0 0 0 1.29 6.62l3.98 3.09C6.22 6.86 8.87 4.75 12 4.75z"
      />
    </svg>
  );
}

function AuthForm() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const { user, loading: authLoading } = useAuth();
  const { lang, t } = useLang();

  const next = safeNextPath(searchParams.get("next"));
  const initialMode = searchParams.get("mode") === "signup" ? "signup" : "signin";

  const [mode, setMode] = useState<"signin" | "signup">(initialMode);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<"submit" | "google" | "resend" | null>(
    null
  );
  const [confirmationSent, setConfirmationSent] = useState(false);
  const [resent, setResent] = useState(false);

  // حالة Turnstile: التوكن أحادي الاستخدام، فيُعاد ضبط الودجت بعد كل محاولة.
  const [captchaToken, setCaptchaToken] = useState<string | null>(null);
  const [scriptReady, setScriptReady] = useState(false);
  const captchaContainerRef = useRef<HTMLDivElement | null>(null);
  const captchaWidgetIdRef = useRef<string | null>(null);
  const captchaLangRef = useRef<string | null>(null);
  const emailAuthAvailable = Boolean(TURNSTILE_SITE_KEY);

  const renderCaptcha = useCallback(() => {
    if (!TURNSTILE_SITE_KEY) return;
    const turnstile = window.turnstile;
    const container = captchaContainerRef.current;
    if (!turnstile || !container || captchaWidgetIdRef.current) return;
    const language = lang === "en" ? "en" : "ar";
    captchaWidgetIdRef.current = turnstile.render(container, {
      sitekey: TURNSTILE_SITE_KEY,
      theme: "dark",
      language,
      callback: (token: string) => setCaptchaToken(token),
      "expired-callback": () => setCaptchaToken(null),
      "error-callback": () => setCaptchaToken(null),
    });
    captchaLangRef.current = language;
  }, [lang]);

  const setCaptchaContainer = useCallback((el: HTMLDivElement | null) => {
    captchaContainerRef.current = el;
    if (!el && captchaWidgetIdRef.current) {
      window.turnstile?.remove(captchaWidgetIdRef.current);
      captchaWidgetIdRef.current = null;
      captchaLangRef.current = null;
    }
  }, []);

  // رسم الودجت عند جاهزية السكربت والحاوية (مع إعادة محاولة دورية احتياطاً).
  useEffect(() => {
    if (!emailAuthAvailable) return;
    const desiredLanguage = lang === "en" ? "en" : "ar";
    if (
      captchaWidgetIdRef.current &&
      captchaLangRef.current !== desiredLanguage
    ) {
      window.turnstile?.remove(captchaWidgetIdRef.current);
      captchaWidgetIdRef.current = null;
      captchaLangRef.current = null;
      setCaptchaToken(null);
    }
    renderCaptcha();
    const interval = setInterval(() => {
      if (captchaWidgetIdRef.current) {
        clearInterval(interval);
        return;
      }
      renderCaptcha();
    }, 250);
    return () => clearInterval(interval);
  }, [emailAuthAvailable, renderCaptcha, scriptReady, confirmationSent, lang]);

  const resetCaptcha = useCallback(() => {
    setCaptchaToken(null);
    if (captchaWidgetIdRef.current && window.turnstile) {
      window.turnstile.reset(captchaWidgetIdRef.current);
    }
  }, []);

  // مسجل دخول بالفعل؟ كمّل على طول للي كان رايح له.
  useEffect(() => {
    if (!authLoading && user) {
      router.replace(next);
    }
  }, [authLoading, user, next, router]);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);

    const trimmedEmail = email.trim();
    if (!trimmedEmail) {
      setError(t("auth.emailRequired"));
      return;
    }
    if (mode === "signup" && password.length < 8) {
      setError(t("auth.passwordHint"));
      return;
    }
    if (!password) {
      setError(t("auth.passwordRequired"));
      return;
    }
    if (!captchaToken) {
      setError(t("auth.waitSecurity"));
      return;
    }

    setBusy("submit");
    try {
      if (mode === "signin") {
        await signInWithPassword(trimmedEmail, password, captchaToken);
        router.replace(next);
        return;
      }

      const data = await signUpWithPassword(
        trimmedEmail,
        password,
        next,
        captchaToken
      );
      if (data.session) {
        router.replace(next);
        return;
      }
      // حساب مسجل ومؤكد من قبل: Supabase يرجّع مستخدماً بلا هويات بدل خطأ صريح.
      if (data.user && (data.user.identities?.length ?? 0) === 0) {
        setError(t("auth.emailRegistered"));
        setMode("signin");
        return;
      }
      setConfirmationSent(true);
    } catch (err) {
      setError(mapAuthError(err, lang));
    } finally {
      // التوكن أحادي الاستخدام: إعادة ضبط الودجت بعد أي محاولة.
      resetCaptcha();
      setBusy(null);
    }
  };

  const handleGoogle = async () => {
    setError(null);
    setBusy("google");
    try {
      await signInWithGoogle(next);
    } catch (err) {
      setError(mapAuthError(err, lang));
      setBusy(null);
    }
  };

  const handleResend = async () => {
    if (!captchaToken) {
      setError(t("auth.waitSecurity"));
      return;
    }
    setError(null);
    setBusy("resend");
    try {
      await resendConfirmation(email.trim(), next, captchaToken);
      setResent(true);
    } catch (err) {
      setError(mapAuthError(err, lang));
    } finally {
      resetCaptcha();
      setBusy(null);
    }
  };

  const inputClass =
    "w-full rounded-2xl border border-white/10 bg-[#0c1020] px-4 py-3.5 text-base font-semibold text-white placeholder:text-slate-500 transition focus:border-violet-500 focus:outline-none focus:ring-2 focus:ring-violet-500/30";

  const captchaBlock = emailAuthAvailable ? (
    <div className="space-y-2">
      <div ref={setCaptchaContainer} className="flex justify-center" />
      {!captchaToken && (
        <p className="text-center text-xs font-semibold text-slate-500">
          {t("auth.checkingSecurity")}
        </p>
      )}
    </div>
  ) : null;

  const googleButton = (
    <button
      type="button"
      disabled={busy !== null || authLoading}
      onClick={() => void handleGoogle()}
      className="flex w-full cursor-pointer items-center justify-center gap-2.5 rounded-2xl bg-white px-5 py-3.5 text-base font-extrabold text-slate-900 shadow-lg shadow-black/20 transition hover:bg-slate-100 active:scale-[0.99] disabled:cursor-not-allowed disabled:opacity-60"
    >
      {busy === "google" ? (
        <Loader2 className="h-5 w-5 animate-spin" />
      ) : (
        <GoogleIcon />
      )}
      <span>{t("auth.google")}</span>
    </button>
  );

  const BackIcon = lang === "ar" ? ArrowRight : ArrowLeft;

  return (
    <div className="flex flex-1 flex-col items-center justify-center gap-6 py-4 sm:py-8">
      {emailAuthAvailable && (
        <Script
          src="https://challenges.cloudflare.com/turnstile/v0/api.js"
          strategy="afterInteractive"
          onLoad={() => setScriptReady(true)}
        />
      )}

      <header className="animate-fade-up flex flex-col items-center gap-3">
        <Logo size="lg" subtitle={lang === "ar"} />
        {lang === "en" && <p className="mt-1 max-w-sm text-center text-sm text-slate-400 sm:text-base">{t("common.tagline")}</p>}
      </header>

      <div className="flex w-full max-w-md justify-end"><LangToggle /></div>

      <section className="animate-pop-in w-full max-w-md rounded-3xl border border-white/10 bg-[#121629]/85 p-5 shadow-2xl shadow-black/40 backdrop-blur-xl sm:p-7">
        {confirmationSent ? (
          <div className="space-y-4">
            <Toast
              variant="success"
              message={t("auth.confirmSent")}
            />
            <p className="text-sm leading-relaxed text-slate-300">
              {t("auth.confirmBefore")}{" "}
              <span dir="ltr" className="font-bold text-white">
                {email.trim()}
              </span>{" "}
              {t("auth.confirmAfter")}
            </p>
            {error && <Toast variant="error" message={error} />}
            {resent && (
              <Toast variant="info" message={t("auth.resent")} />
            )}
            {captchaBlock}
            <button
              type="button"
              disabled={busy !== null || !captchaToken}
              onClick={() => void handleResend()}
              className="flex w-full cursor-pointer items-center justify-center gap-2 rounded-2xl border border-white/15 bg-white/5 px-5 py-3.5 text-base font-bold text-white transition hover:bg-white/10 active:scale-[0.99] disabled:cursor-not-allowed disabled:opacity-60"
            >
              {busy === "resend" && (
                <Loader2 className="h-5 w-5 animate-spin" />
              )}
              <span>{t("auth.resend")}</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setConfirmationSent(false);
                setMode("signin");
              }}
              className="w-full cursor-pointer text-center text-sm font-bold text-violet-300 transition hover:text-violet-200"
            >
              {t("auth.confirmedSignIn")}
            </button>
          </div>
        ) : !emailAuthAvailable ? (
          <div className="space-y-5">
            <Toast
              variant="info"
              message={t("auth.emailUnavailable")}
            />
            {error && <Toast variant="error" message={error} />}
            {googleButton}
            <p className="text-center text-xs font-semibold leading-relaxed text-slate-500">
              {t("auth.oneAccount")}
            </p>
          </div>
        ) : (
          <div className="space-y-5">
            {/* تبويبات الدخول / الحساب الجديد */}
            <div className="grid grid-cols-2 gap-1.5 rounded-2xl border border-white/10 bg-[#0c1020] p-1.5">
              <button
                type="button"
                onClick={() => {
                  setMode("signin");
                  setError(null);
                }}
                className={`cursor-pointer rounded-xl py-2.5 text-sm font-extrabold transition ${
                  mode === "signin"
                    ? "bg-gradient-to-l from-violet-600 to-fuchsia-600 text-white shadow-lg shadow-violet-600/25"
                    : "text-slate-400 hover:text-white"
                }`}
              >
                {t("auth.tabSignIn")}
              </button>
              <button
                type="button"
                onClick={() => {
                  setMode("signup");
                  setError(null);
                }}
                className={`cursor-pointer rounded-xl py-2.5 text-sm font-extrabold transition ${
                  mode === "signup"
                    ? "bg-gradient-to-l from-violet-600 to-fuchsia-600 text-white shadow-lg shadow-violet-600/25"
                    : "text-slate-400 hover:text-white"
                }`}
              >
                {t("auth.tabSignUp")}
              </button>
            </div>

            <form onSubmit={(e) => void handleSubmit(e)} className="space-y-4">
              <div className="space-y-2">
                <label
                  htmlFor="auth-email"
                  className="flex items-center gap-2 text-sm font-bold text-slate-200"
                >
                  <Mail className="h-4 w-4 text-violet-400" />
                  <span>{t("auth.email")}</span>
                </label>
                <input
                  id="auth-email"
                  type="email"
                  dir="ltr"
                  autoComplete="email"
                  value={email}
                  onChange={(e) => {
                    setEmail(e.target.value);
                    if (error) setError(null);
                  }}
                  placeholder="you@example.com"
                  className={`${inputClass} text-left`}
                />
              </div>

              <div className="space-y-2">
                <label
                  htmlFor="auth-password"
                  className="flex items-center gap-2 text-sm font-bold text-slate-200"
                >
                  <Lock className="h-4 w-4 text-violet-400" />
                  <span>{t("auth.password")}</span>
                </label>
                <input
                  id="auth-password"
                  type="password"
                  dir="ltr"
                  autoComplete={
                    mode === "signup" ? "new-password" : "current-password"
                  }
                  minLength={mode === "signup" ? 8 : undefined}
                  value={password}
                  onChange={(e) => {
                    setPassword(e.target.value);
                    if (error) setError(null);
                  }}
                  placeholder="••••••••"
                  className={`${inputClass} text-left`}
                />
                {mode === "signup" && (
                  <p className="text-xs font-semibold text-slate-500">
                    {t("auth.passwordHint")}
                  </p>
                )}
              </div>

              {error && <Toast variant="error" message={error} />}

              {captchaBlock}

              <button
                type="submit"
                disabled={busy !== null || authLoading || !captchaToken}
                className="flex w-full cursor-pointer items-center justify-center gap-2.5 rounded-2xl bg-gradient-to-l from-violet-600 via-fuchsia-600 to-violet-600 bg-[length:200%_100%] px-5 py-4 text-base font-extrabold text-white shadow-lg shadow-violet-600/25 transition duration-200 hover:bg-right hover:shadow-violet-600/40 active:scale-[0.99] disabled:cursor-not-allowed disabled:opacity-60"
              >
                {busy === "submit" && (
                  <Loader2 className="h-5 w-5 animate-spin" />
                )}
                <span>
                  {mode === "signin" ? t("auth.submitSignIn") : t("auth.submitSignUp")}
                </span>
              </button>
            </form>

            <div className="flex items-center gap-3 text-xs font-semibold text-slate-500">
              <span className="h-px flex-1 bg-white/10" />
              <span>{t("auth.or")}</span>
              <span className="h-px flex-1 bg-white/10" />
            </div>

            {googleButton}

            <p className="text-center text-xs font-semibold leading-relaxed text-slate-500">
              {t("auth.oneAccount")}
            </p>
          </div>
        )}
      </section>

      <Link
        href="/"
        className="inline-flex items-center gap-1.5 text-sm font-bold text-slate-400 transition hover:text-white"
      >
        <BackIcon className="h-4 w-4" />
        <span>{t("common.backHome")}</span>
      </Link>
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
      <AuthForm />
    </Suspense>
  );
}
