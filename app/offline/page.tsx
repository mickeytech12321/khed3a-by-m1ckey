import type { Metadata } from "next";
import Link from "next/link";
import { Smartphone, User, WifiOff } from "lucide-react";
import { Logo } from "@/components/ui/Logo";

export const metadata: Metadata = {
  title: "أنت أوفلاين | خدعة Khed3a",
};

export default function OfflinePage() {
  return (
    <div className="mx-auto flex w-full max-w-2xl flex-1 flex-col items-center justify-center gap-6 py-8 text-center">
      <Logo size="lg" />
      <div className="flex h-16 w-16 items-center justify-center rounded-2xl border border-emerald-500/30 bg-emerald-500/10">
        <WifiOff className="h-8 w-8 text-emerald-300" />
      </div>
      <div className="space-y-2">
        <h1 className="text-2xl font-black text-white">مفيش نت دلوقتي — بس اللعب شغال!</h1>
        <p className="mx-auto max-w-md text-sm leading-relaxed text-slate-400 sm:text-base">
          الصفحة دي مش متخزنة على جهازك، لكن أنماط الأوفلاين جاهزة على طول:
        </p>
      </div>
      <div className="flex w-full max-w-sm flex-col gap-2.5">
        <Link
          href="/solo"
          className="flex items-center justify-center gap-2 rounded-2xl bg-gradient-to-l from-violet-600 via-fuchsia-600 to-violet-600 px-6 py-4 text-base font-black text-white shadow-xl shadow-violet-600/25 transition hover:brightness-110 active:scale-[0.98]"
        >
          <User className="h-5 w-5" />
          <span>العب فردي أوفلاين</span>
        </Link>
        <Link
          href="/local"
          className="flex items-center justify-center gap-2 rounded-2xl border border-white/15 bg-white/5 px-6 py-4 text-base font-black text-white transition hover:bg-white/10 active:scale-[0.98]"
        >
          <Smartphone className="h-5 w-5" />
          <span>العبوا على نفس الجهاز</span>
        </Link>
      </div>
    </div>
  );
}
