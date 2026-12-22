"use client";

import { Crown, Home, Medal, RotateCcw, Trophy } from "lucide-react";
import type { LeaderboardEntry } from "@/hooks/useCfGameRoom";
import { useLang } from "@/lib/i18n";
import { PlayerAvatar } from "@/components/PlayerAvatar";
import { LangToggle } from "@/components/ui/LangToggle";
import { useAvatarSeeds } from "@/hooks/useAvatarSeeds";
import { Logo } from "@/components/ui/Logo";

interface LeaderboardScreenProps {
  roomCode: string;
  entries: LeaderboardEntry[];
  isHost: boolean;
  onPlayAgain: () => void;
  onLeave: () => void;
}

export function LeaderboardScreen({
  roomCode,
  entries,
  isHost,
  onPlayAgain,
  onLeave,
}: LeaderboardScreenProps) {
  const { t } = useLang();
  const winner = entries[0];
  const avatarSeeds = useAvatarSeeds(entries.map((entry) => entry.id));

  return (
    <div className="animate-fade-up flex flex-1 flex-col gap-6 py-2">
      <header className="flex flex-wrap items-center justify-between gap-2">
        <Logo size="sm" />
        <div className="flex items-center gap-2">
          <LangToggle />
          <span
            dir="ltr"
            className="rounded-full border border-white/10 bg-white/5 px-3 py-1 font-mono text-xs font-bold tracking-widest text-slate-300"
          >
            {roomCode}
          </span>
        </div>
      </header>

      {/* بطاقة الفائز */}
      <section className="animate-pop-in relative overflow-hidden rounded-3xl border border-amber-400/30 bg-gradient-to-br from-amber-500/15 via-[#171a33] to-violet-600/15 p-6 text-center shadow-2xl shadow-black/40">
        <div className="mx-auto mb-3 flex h-16 w-16 items-center justify-center rounded-2xl bg-gradient-to-br from-amber-300 to-amber-500 text-slate-950 shadow-lg shadow-amber-500/30">
          <Trophy className="h-9 w-9" strokeWidth={2.2} />
        </div>
        <p className="text-xs font-bold tracking-wide text-amber-300">
          {t("leaderboard.finalResults")}
        </p>
        {winner ? (
          <>
            <div className="mt-2 flex items-center justify-center gap-3">
              <PlayerAvatar
                name={winner.name}
                seed={avatarSeeds[winner.id] ?? winner.avatarSeed}
                className="h-14 w-14 text-xl ring-2 ring-amber-400/50"
              />
              <h1 className="text-2xl font-black text-white sm:text-3xl">
                {winner.name}
              </h1>
            </div>
            <p className="mt-1 text-sm font-bold text-amber-200/90">
              {t("leaderboard.champion", { score: winner.score })}
            </p>
          </>
        ) : (
          <h1 className="mt-1 text-2xl font-black text-white">
            {t("leaderboard.gameOver")}
          </h1>
        )}
      </section>

      {/* جدول الترتيب */}
      <section className="rounded-3xl border border-white/10 bg-[#121629]/90 p-5 shadow-lg">
        <h2 className="mb-4 text-base font-extrabold text-white">
          {t("leaderboard.ranking")}
        </h2>
        <ul className="space-y-2.5">
          {entries.map((entry) => {
            const isFirst = entry.rank === 1;
            const isSecond = entry.rank === 2;
            const isThird = entry.rank === 3;

            const rowStyle = isFirst
              ? "border-amber-400/40 bg-amber-400/10"
              : isSecond
                ? "border-slate-300/30 bg-slate-300/5"
                : isThird
                  ? "border-orange-400/30 bg-orange-400/5"
                  : entry.isMe
                    ? "border-violet-500/40 bg-violet-500/10"
                    : "border-white/5 bg-white/[0.03]";

            return (
              <li
                key={entry.id}
                className={`flex items-center gap-3 rounded-2xl border px-4 py-3 ${rowStyle}`}
              >
                <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-black/25 text-sm font-black">
                  {isFirst ? (
                    <Crown className="h-5 w-5 text-amber-300" />
                  ) : isSecond ? (
                    <Medal className="h-5 w-5 text-slate-200" />
                  ) : isThird ? (
                    <Medal className="h-5 w-5 text-orange-300" />
                  ) : (
                    <span className="text-slate-400">#{entry.rank}</span>
                  )}
                </span>

                <PlayerAvatar
                  name={entry.name}
                  seed={avatarSeeds[entry.id] ?? entry.avatarSeed}
                  className="h-9 w-9 text-sm"
                />
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-1.5">
                    <span className="truncate text-sm font-extrabold text-white sm:text-base">
                      {entry.name}
                    </span>
                    {entry.isMe && (
                      <span className="shrink-0 rounded-md bg-violet-500/25 px-1.5 py-0.5 text-[10px] font-bold text-violet-200">
                        {t("common.you")}
                      </span>
                    )}
                    {!entry.isOnline && (
                      <span className="shrink-0 text-[10px] font-semibold text-slate-500">
                        {t("leaderboard.left")}
                      </span>
                    )}
                  </div>
                </div>

                <span
                  className={`shrink-0 font-mono text-base font-black sm:text-lg ${
                    isFirst ? "text-amber-300" : "text-slate-100"
                  }`}
                >
                  {entry.score}
                  <span className="ms-1 font-sans text-xs font-semibold text-slate-400">
                    {t("leaderboard.pointsSuffix")}
                  </span>
                </span>
              </li>
            );
          })}
        </ul>
      </section>

      {/* أزرار التحكم */}
      <div className="mt-auto space-y-3 pt-2">
        {isHost ? (
          <button
            type="button"
            onClick={onPlayAgain}
            className="flex w-full cursor-pointer items-center justify-center gap-2.5 rounded-2xl bg-gradient-to-l from-violet-600 via-fuchsia-600 to-violet-600 px-5 py-4 text-base font-black text-white shadow-lg shadow-violet-600/25 transition hover:brightness-110 active:scale-[0.99]"
          >
            <RotateCcw className="h-5 w-5" />
            <span>{t("leaderboard.playAgain")}</span>
          </button>
        ) : (
          <div className="flex items-center justify-center gap-2.5 rounded-2xl border border-violet-500/20 bg-violet-500/5 px-4 py-3.5 text-sm font-semibold text-violet-200">
            <span className="h-2 w-2 animate-pulse rounded-full bg-violet-400" />
            <span>{t("leaderboard.waitingHost")}</span>
          </div>
        )}

        <button
          type="button"
          onClick={onLeave}
          className="flex w-full cursor-pointer items-center justify-center gap-2 rounded-2xl border border-white/10 bg-white/5 px-5 py-3 text-sm font-bold text-slate-300 transition hover:bg-white/10 hover:text-white"
        >
          <Home className="h-4 w-4" />
          <span>{t("common.backToOnline")}</span>
        </button>
      </div>
    </div>
  );
}
