"use client";

/**
 * Dedicated end-state card: kicked / room full / room ended.
 * Kick is removal only — rejoining is always allowed, so the primary
 * CTA takes the player straight back in (or retries the join).
 */
import { DoorClosed, LogOut, Users } from "lucide-react";
import type { RoomEndState } from "@/hooks/useCfGameRoom";
import { useLang } from "@/lib/i18n";

export function RoomEndCard({
  state,
  onRetry,
  onLeave,
}: {
  state: RoomEndState;
  /** «ارجع الروم» (kicked) / «جرّب تاني» (full, ended). */
  onRetry: () => void;
  onLeave: () => void;
}) {
  const { t } = useLang();
  const Icon =
    state === "kicked" ? LogOut : state === "full" ? Users : DoorClosed;
  return (
    <div className="animate-pop-in w-full max-w-md space-y-4 rounded-3xl border border-white/10 bg-[#121629]/90 p-6 text-center shadow-2xl">
      <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-violet-500/20 ring-1 ring-violet-400/40">
        <Icon className="h-7 w-7 text-violet-300" />
      </div>
      <div className="space-y-1.5">
        <h1 className="text-lg font-black text-white">
          {t(`room.end.${state}Title`)}
        </h1>
        <p className="text-sm leading-relaxed text-slate-300">
          {t(`room.end.${state}Body`)}
        </p>
      </div>
      <button
        type="button"
        onClick={onRetry}
        className="w-full cursor-pointer rounded-2xl bg-gradient-to-l from-violet-600 to-fuchsia-600 px-6 py-3.5 text-sm font-extrabold text-white transition hover:brightness-110"
      >
        {t(state === "kicked" ? "room.end.rejoin" : "room.end.retry")}
      </button>
      <button
        type="button"
        onClick={onLeave}
        className="w-full cursor-pointer rounded-2xl border border-white/10 bg-white/5 px-6 py-3 text-sm font-bold text-white transition hover:bg-white/10"
      >
        {t("common.backToOnline")}
      </button>
    </div>
  );
}
