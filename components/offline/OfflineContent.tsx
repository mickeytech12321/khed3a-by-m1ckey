"use client";

import Link from "next/link";
import { Smartphone, User, WifiOff } from "lucide-react";
import { Logo } from "@/components/ui/Logo";
import { LangToggle } from "@/components/ui/LangToggle";
import { useLang } from "@/lib/i18n";

export function OfflineContent() {
  const { t } = useLang();

  return (
    <div className="mx-auto flex w-full max-w-2xl flex-1 flex-col items-center justify-center gap-6 py-8 text-center">
      <div className="flex w-full max-w-sm justify-end"><LangToggle /></div>
      <Logo size="lg" />
      <div className="flex h-16 w-16 items-center justify-center rounded-2xl border border-emerald-500/30 bg-emerald-500/10">
        <WifiOff className="h-8 w-8 text-emerald-300" />
      </div>
      <div className="space-y-2">
        <h1 className="text-2xl font-black text-white">{t("offline.title")}</h1>
        <p className="mx-auto max-w-md text-sm leading-relaxed text-slate-400 sm:text-base">
          {t("offline.subtitle")}
        </p>
      </div>
      <div className="flex w-full max-w-sm flex-col gap-2.5">
        <Link
          href="/solo"
          className="flex items-center justify-center gap-2 rounded-2xl bg-gradient-to-l from-violet-600 via-fuchsia-600 to-violet-600 px-6 py-4 text-base font-black text-white shadow-xl shadow-violet-600/25 transition hover:brightness-110 active:scale-[0.98]"
        >
          <User className="h-5 w-5" />
          <span>{t("offline.playSolo")}</span>
        </Link>
        <Link
          href="/local"
          className="flex items-center justify-center gap-2 rounded-2xl border border-white/15 bg-white/5 px-6 py-4 text-base font-black text-white transition hover:bg-white/10 active:scale-[0.98]"
        >
          <Smartphone className="h-5 w-5" />
          <span>{t("offline.playLocal")}</span>
        </Link>
      </div>
    </div>
  );
}
