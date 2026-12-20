"use client";

import { useState } from "react";
import {
  Check,
  Copy,
  Crown,
  Link2,
  LogOut,
  Play,
  SlidersHorizontal,
  Users,
  Wifi,
  WifiOff,
} from "lucide-react";
import { CATEGORY_LIST, CATEGORY_MAP } from "@/data/riddles";
import {
  ROUND_OPTIONS,
  formatRoomShareUrl,
  getFilteredRiddles,
  type CategoryFilter,
  type PresencePlayer,
  type RoomSettings,
} from "@/lib/game";
import type { ConnectionStatus } from "@/hooks/useGameRoom";
import { Logo } from "@/components/ui/Logo";

interface LobbyScreenProps {
  roomCode: string;
  connectionStatus: ConnectionStatus;
  players: PresencePlayer[];
  effectiveHostId: string | null;
  playerId: string | null;
  isHost: boolean;
  settings: RoomSettings;
  onUpdateSettings: (partial: Partial<RoomSettings>) => void;
  onStartGame: () => void;
  onLeave: () => void;
}

export function LobbyScreen({
  roomCode,
  connectionStatus,
  players,
  effectiveHostId,
  playerId,
  isHost,
  settings,
  onUpdateSettings,
  onStartGame,
  onLeave,
}: LobbyScreenProps) {
  const [copiedCode, setCopiedCode] = useState(false);
  const [copiedLink, setCopiedLink] = useState(false);

  const availableCount = getFilteredRiddles(settings.category).length;
  const effectiveRounds = Math.min(settings.totalRounds, availableCount);

  const copyText = async (text: string, type: "code" | "link") => {
    try {
      await navigator.clipboard.writeText(text);
      if (type === "code") {
        setCopiedCode(true);
        setTimeout(() => setCopiedCode(false), 1800);
      } else {
        setCopiedLink(true);
        setTimeout(() => setCopiedLink(false), 1800);
      }
    } catch {
      // تجاهل خطأ الحافظة في البيئات غير المدعومة
    }
  };

  const categoryLabel =
    settings.category === "all"
      ? "الكل (تحدي متنوع)"
      : CATEGORY_MAP[settings.category].label;

  return (
    <div className="animate-fade-up flex flex-1 flex-col gap-5">
      {/* الشريط العلوي */}
      <header className="flex items-center justify-between gap-3">
        <Logo size="sm" />
        <div className="flex items-center gap-2">
          <span
            className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs font-semibold ${
              connectionStatus === "connected"
                ? "border-emerald-500/30 bg-emerald-500/10 text-emerald-300"
                : connectionStatus === "connecting"
                  ? "border-amber-500/30 bg-amber-500/10 text-amber-300"
                  : "border-rose-500/30 bg-rose-500/10 text-rose-300"
            }`}
          >
            {connectionStatus === "connected" ? (
              <Wifi className="h-3.5 w-3.5" />
            ) : (
              <WifiOff className="h-3.5 w-3.5" />
            )}
            <span>
              {connectionStatus === "connected"
                ? "متصل"
                : connectionStatus === "connecting"
                  ? "جاري الاتصال..."
                  : "غير متصل"}
            </span>
          </span>
          <button
            type="button"
            onClick={onLeave}
            className="inline-flex cursor-pointer items-center gap-1.5 rounded-full border border-white/10 bg-white/5 px-3 py-1 text-xs font-semibold text-slate-300 transition hover:border-rose-400/30 hover:bg-rose-500/10 hover:text-rose-200"
            title="مغادرة الغرفة"
          >
            <LogOut className="h-3.5 w-3.5" />
            <span className="hidden sm:inline">خروج</span>
          </button>
        </div>
      </header>

      {/* بطاقة كود الغرفة */}
      <section className="rounded-3xl border border-violet-500/25 bg-gradient-to-br from-[#161b34] to-[#111528] p-5 text-center shadow-xl shadow-black/30 sm:p-6">
        <p className="text-xs font-bold tracking-wide text-violet-300">
          شارك كود الغرفة مع أصحابك
        </p>
        <div
          dir="ltr"
          className="my-2 font-mono text-5xl font-black tracking-[0.28em] text-white sm:text-6xl"
        >
          {roomCode}
        </div>
        <div className="mt-4 flex flex-wrap items-center justify-center gap-2.5">
          <button
            type="button"
            onClick={() => void copyText(roomCode, "code")}
            className="inline-flex cursor-pointer items-center gap-2 rounded-xl border border-white/15 bg-white/10 px-4 py-2 text-sm font-bold text-white transition hover:bg-white/15 active:scale-95"
          >
            {copiedCode ? (
              <>
                <Check className="h-4 w-4 text-emerald-400" />
                <span className="text-emerald-300">تم نسخ الكود</span>
              </>
            ) : (
              <>
                <Copy className="h-4 w-4" />
                <span>نسخ الكود</span>
              </>
            )}
          </button>

          <button
            type="button"
            onClick={() => void copyText(formatRoomShareUrl(roomCode), "link")}
            className="inline-flex cursor-pointer items-center gap-2 rounded-xl border border-violet-400/25 bg-violet-500/10 px-4 py-2 text-sm font-bold text-violet-200 transition hover:bg-violet-500/20 active:scale-95"
          >
            {copiedLink ? (
              <>
                <Check className="h-4 w-4 text-emerald-400" />
                <span className="text-emerald-300">تم نسخ الرابط</span>
              </>
            ) : (
              <>
                <Link2 className="h-4 w-4" />
                <span>نسخ رابط الدعوة</span>
              </>
            )}
          </button>
        </div>
      </section>

      {/* قائمة اللاعبين */}
      <section className="rounded-3xl border border-white/10 bg-[#121629]/85 p-5 shadow-lg">
        <div className="mb-4 flex items-center justify-between">
          <h2 className="flex items-center gap-2 text-base font-extrabold text-white">
            <Users className="h-4 w-4 text-violet-400" />
            <span>اللاعبون في الغرفة</span>
          </h2>
          <span className="rounded-full bg-violet-500/15 px-3 py-0.5 text-xs font-bold text-violet-200">
            {players.length} {players.length === 1 ? "لاعب" : "لاعبين"}
          </span>
        </div>

        {players.length === 0 ? (
          <p className="rounded-2xl border border-dashed border-white/10 py-6 text-center text-sm text-slate-400">
            جاري تحميل قائمة اللاعبين...
          </p>
        ) : (
          <ul className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
            {players.map((player) => {
              const isPlayerHost = player.id === effectiveHostId;
              const isMe = player.id === playerId;
              const isOnline = player.isOnline ?? true;
              const initial = player.name.trim().charAt(0).toUpperCase() || "؟";

              return (
                <li
                  key={player.id}
                  className={`flex items-center gap-3 rounded-2xl border px-3.5 py-2.5 transition ${
                    isMe
                      ? "border-violet-500/40 bg-violet-500/10"
                      : "border-white/5 bg-white/[0.03]"
                  } ${isOnline ? "" : "opacity-60"}`}
                >
                  <span
                    className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-xl text-sm font-black ${
                      isPlayerHost
                        ? "bg-amber-400/20 text-amber-300 ring-1 ring-amber-400/30"
                        : "bg-slate-700/60 text-slate-200"
                    }`}
                  >
                    {initial}
                  </span>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-1.5">
                      <span className="truncate text-sm font-bold text-white">
                        {player.name}
                      </span>
                      {isMe && (
                        <span className="shrink-0 rounded-md bg-violet-500/25 px-1.5 py-0.5 text-[10px] font-bold text-violet-200">
                          أنت
                        </span>
                      )}
                    </div>
                    {isPlayerHost && (
                      <div className="mt-0.5 flex items-center gap-1 text-[11px] font-semibold text-amber-300">
                        <Crown className="h-3 w-3" />
                        <span>مضيف الغرفة (Host)</span>
                      </div>
                    )}
                    {!isOnline && (
                      <div className="mt-0.5 text-[11px] font-semibold text-slate-500">
                        غير متصل
                      </div>
                    )}
                  </div>
                  <span
                    className={`h-2.5 w-2.5 shrink-0 rounded-full ${
                      isOnline
                        ? "bg-emerald-400 shadow-[0_0_8px_rgba(52,211,153,0.7)]"
                        : "bg-slate-600"
                    }`}
                    aria-label={isOnline ? "متصل" : "غير متصل"}
                  />
                </li>
              );
            })}
          </ul>
        )}
      </section>

      {/* إعدادات الغرفة (تفاعلية للـ Host، للعرض فقط لباقي اللاعبين) */}
      <section className="rounded-3xl border border-white/10 bg-[#121629]/85 p-5 shadow-lg">
        <h2 className="mb-4 flex items-center gap-2 text-base font-extrabold text-white">
          <SlidersHorizontal className="h-4 w-4 text-amber-400" />
          <span>إعدادات الجولة</span>
        </h2>

        {isHost ? (
          <div className="space-y-5">
            {/* عدد الجولات */}
            <div className="space-y-2">
              <div className="flex items-center justify-between text-xs font-bold text-slate-300">
                <span>عدد الجولات</span>
                <span className="text-slate-400">
                  المتوفر حالياً: {availableCount}{" "}
                  {availableCount === 1 ? "لغز" : "ألغاز"}
                </span>
              </div>
              <div className="grid grid-cols-3 gap-2">
                {ROUND_OPTIONS.map((count) => {
                  const active = settings.totalRounds === count;
                  return (
                    <button
                      key={count}
                      type="button"
                      onClick={() => onUpdateSettings({ totalRounds: count })}
                      className={`cursor-pointer rounded-xl border py-2.5 text-sm font-extrabold transition active:scale-95 ${
                        active
                          ? "border-violet-400 bg-violet-500/20 text-white shadow-inner shadow-violet-500/20"
                          : "border-white/10 bg-white/[0.03] text-slate-300 hover:bg-white/[0.07]"
                      }`}
                    >
                      {count} جولات
                    </button>
                  );
                })}
              </div>
              {settings.totalRounds > availableCount && (
                <p className="text-xs text-amber-300/90">
                  يوجد حالياً {availableCount} {availableCount === 1 ? "سؤال" : "أسئلة"}{" "}
                  في هذا التصنيف، لذا ستُلعَب {effectiveRounds}{" "}
                  {effectiveRounds === 1 ? "جولة" : "جولات"} تلقائياً حتى إضافة المزيد.
                </p>
              )}
            </div>

            {/* التصنيف */}
            <div className="space-y-2">
              <span className="block text-xs font-bold text-slate-300">
                التصنيف
              </span>
              <div className="flex flex-wrap gap-2">
                <CategoryChip
                  active={settings.category === "all"}
                  emoji="🎯"
                  label="الكل"
                  onClick={() => onUpdateSettings({ category: "all" })}
                />
                {CATEGORY_LIST.map((cat) => (
                  <CategoryChip
                    key={cat.id}
                    active={settings.category === cat.id}
                    emoji={cat.emoji}
                    label={cat.shortLabel}
                    onClick={() =>
                      onUpdateSettings({ category: cat.id as CategoryFilter })
                    }
                  />
                ))}
              </div>
            </div>

            <button
              type="button"
              disabled={availableCount === 0 || connectionStatus !== "connected"}
              onClick={onStartGame}
              className="mt-2 flex w-full cursor-pointer items-center justify-center gap-2.5 rounded-2xl bg-gradient-to-l from-emerald-500 to-teal-500 px-5 py-4 text-base font-black text-slate-950 shadow-lg shadow-emerald-500/25 transition hover:brightness-110 active:scale-[0.99] disabled:cursor-not-allowed disabled:opacity-50"
            >
              <Play className="h-5 w-5 fill-current" />
              <span>ابدأ اللعبة</span>
            </button>
          </div>
        ) : (
          <div className="space-y-4">
            <div className="grid grid-cols-2 gap-3 text-sm">
              <div className="rounded-2xl border border-white/5 bg-white/[0.03] p-3">
                <span className="block text-xs text-slate-400">عدد الجولات</span>
                <span className="mt-1 block font-extrabold text-white">
                  {effectiveRounds} {effectiveRounds === 1 ? "جولة" : "جولات"}
                </span>
              </div>
              <div className="rounded-2xl border border-white/5 bg-white/[0.03] p-3">
                <span className="block text-xs text-slate-400">التصنيف</span>
                <span className="mt-1 block font-extrabold text-white">
                  {categoryLabel}
                </span>
              </div>
            </div>

            <div className="flex items-center justify-center gap-2.5 rounded-2xl border border-violet-500/20 bg-violet-500/5 px-4 py-3.5 text-sm font-semibold text-violet-200">
              <span className="h-2 w-2 animate-pulse rounded-full bg-violet-400" />
              <span>في انتظار المضيف (Host) لبدء اللعبة...</span>
            </div>
          </div>
        )}
      </section>
    </div>
  );
}

function CategoryChip({
  active,
  emoji,
  label,
  onClick,
}: {
  active: boolean;
  emoji: string;
  label: string;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={`inline-flex cursor-pointer items-center gap-1.5 rounded-full border px-3.5 py-2 text-xs font-bold transition active:scale-95 ${
        active
          ? "border-amber-400/70 bg-amber-400/15 text-amber-200"
          : "border-white/10 bg-white/[0.03] text-slate-300 hover:bg-white/[0.07]"
      }`}
    >
      <span>{emoji}</span>
      <span>{label}</span>
    </button>
  );
}
