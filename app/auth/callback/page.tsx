"use client";

/**
 * Legacy email-confirmation callback for old links. New sign-ins happen
 * on the central accounts page; this route only finishes an old
 * confirmation/OAuth code exchange and lands on `next`.
 */

import { Suspense, useEffect, useRef, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { Loader2 } from "lucide-react";
import { Logo } from "@/components/ui/Logo";
import { LangToggle } from "@/components/ui/LangToggle";
import { Toast } from "@/components/ui/Toast";
import { safeNextPath } from "@/lib/auth";
import { useLang } from "@/lib/i18n";
import { getSupabaseClient } from "@/lib/supabase";

function CallbackInner() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const ranRef = useRef(false);
  const [failed, setFailed] = useState(false);
  const { t } = useLang();

  const next = safeNextPath(searchParams.get("next"));

  useEffect(() => {
    if (ranRef.current) return;
    ranRef.current = true;

    void (async () => {
      const client = getSupabaseClient();
      if (!client) {
        setFailed(true);
        return;
      }

      // detectSessionInUrl قد يكون بدّل الكود بالفعل، فنتحقق من الجلسة أولاً.
      const { data: existing } = await client.auth.getSession();
      if (existing.session) {
        router.replace(next);
        return;
      }

      // روابط الإيميل بصيغة token_hash (تأكيد حساب / رابط دخول).
      const tokenHash = searchParams.get("token_hash");
      const otpType = searchParams.get("type");
      if (tokenHash && otpType) {
        const { data: verified, error } = await client.auth.verifyOtp({
          token_hash: tokenHash,
          type: otpType as "signup" | "magiclink" | "recovery" | "email_change" | "invite",
        });
        if (!error && verified.session) {
          router.replace(next);
          return;
        }
        const { data: retry } = await client.auth.getSession();
        if (retry.session) {
          router.replace(next);
          return;
        }
      }

      const code = searchParams.get("code");
      if (code) {
        const { data: exchanged, error } =
          await client.auth.exchangeCodeForSession(code);
        if (!error && exchanged.session) {
          router.replace(next);
          return;
        }
        // سباق محتمل مع detectSessionInUrl: تحقق أخير قبل إعلان الفشل.
        const { data: retry } = await client.auth.getSession();
        if (retry.session) {
          router.replace(next);
          return;
        }
      }

      setFailed(true);
    })();
  }, [next, router, searchParams]);

  if (failed) {
    return (
      <div className="flex flex-1 flex-col items-center justify-center gap-5 text-center">
        <div className="flex items-center gap-3"><Logo size="sm" /><LangToggle /></div>
        <div className="w-full max-w-md space-y-4">
          <Toast
            variant="error"
            message={t("auth.linkInvalid")}
          />
          <button
            type="button"
            onClick={() =>
              router.replace(`/auth?next=${encodeURIComponent(next)}`)
            }
            className="w-full cursor-pointer rounded-2xl bg-gradient-to-l from-violet-600 to-fuchsia-600 px-6 py-3.5 text-sm font-extrabold text-white transition hover:brightness-110"
          >
            {t("auth.goSignIn")}
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="flex flex-1 flex-col items-center justify-center gap-4">
      <Loader2 className="h-8 w-8 animate-spin text-violet-400" />
      <p className="text-sm font-bold text-slate-300">
        {t("auth.finishingSignIn")}
      </p>
    </div>
  );
}

export default function AuthCallbackPage() {
  return (
    <Suspense
      fallback={
        <div className="flex flex-1 items-center justify-center">
          <Loader2 className="h-8 w-8 animate-spin text-violet-400" />
        </div>
      }
    >
      <CallbackInner />
    </Suspense>
  );
}
