"use client";

import { useEffect, useState } from "react";
import QRCode from "qrcode";
import {
  Check,
  Copy,
  Crown,
  Link2,
  LogOut,
  Play,
  RefreshCw,
  SlidersHorizontal,
  Timer,
  UserX,
  Users,
  Wifi,
  WifiOff,
} from "lucide-react";
import { CATEGORY_LIST, CATEGORY_MAP, categoryText } from "@/data/riddles";
import {
  ALL_CATEGORY_IDS,
  QUESTION_TIME_OPTIONS,
  ROUND_OPTIONS,
  getFilteredRiddles,
  isAllCategories,
  legacyCategoryFor,
  normalizeCategories,
  normalizeQuestionSeconds,
  toggleCategory,
  type CategorySelection,
  type PresencePlayer,
  type RoomSettings,
} from "@/lib/game";
import type { ConnectionStatus } from "@/hooks/useCfGameRoom";
import { useLang } from "@/lib/i18n";
import { PlayerAvatar } from "@/components/PlayerAvatar";
import { LangToggle } from "@/components/ui/LangToggle";
import { useAvatarSeeds } from "@/hooks/useAvatarSeeds";
import { canonicalGameOrigin, inviteUrlFor } from "@/lib/central-auth";
import { createInviteCf, revokeInviteCf } from "@/lib/cf/roomsCf";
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
  /** Host kick (removal only, no ban) for any non-host player. */
  onKickPlayer?: (userId: string) => void;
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
  onKickPlayer,
}: LobbyScreenProps) {
  const { lang, t } = useLang();
  const [copiedCode, setCopiedCode] = useState(false);
  const [copiedLink, setCopiedLink] = useState(false);
  const [qrDataUrl, setQrDataUrl] = useState("");
  const [inviteUrl, setInviteUrl] = useState("");
  const [inviteToken, setInviteToken] = useState<string | null>(null);
  const [inviteRevoked, setInviteRevoked] = useState(false);
  const avatarSeeds = useAvatarSeeds(players.map((player) => player.id));

  // Host: fetch the signed guest invite. The QR and the copy-link button
  // carry the SAME invite link, so a guest can join from either with no
  // account. Non-hosts keep the plain account deep link.
  useEffect(() => {
    if (!isHost) return;
    let active = true;
    void createInviteCf(roomCode)
      .then((result) => {
        if (active && result.invite) {
          setInviteToken(result.invite);
          setInviteRevoked(false);
        }
      })
      .catch(() => {
        /* plain link still works for signed-in joins */
      });
    return () => {
      active = false;
    };
  }, [isHost, roomCode]);

  const regenerateInvite = async () => {
    try {
      const result = await createInviteCf(roomCode, true);
      if (result.invite) {
        setInviteToken(result.invite);
        setInviteRevoked(false);
      }
    } catch {
      /* keep current QR */
    }
  };

  const revokeInvite = async () => {
    try {
      await revokeInviteCf(roomCode);
      setInviteToken(null);
      setInviteRevoked(true);
    } catch {
      /* keep current QR */
    }
  };

  // Room QR code: encodes the invite deep link, generated locally.
  // Preview deployments encode their own origin so scans land back here;
  // production (and its project host) encode the public origin.
  useEffect(() => {
    let active = true;
    const url = inviteUrlFor(
      roomCode,
      canonicalGameOrigin(window.location.origin),
      inviteToken
    );
    setInviteUrl(url);
    void QRCode.toDataURL(url, { width: 480, margin: 2, errorCorrectionLevel: "M" })
      .then((dataUrl) => {
        if (active) setQrDataUrl(dataUrl);
      })
      .catch(() => {
        if (active) setQrDataUrl("");
      });
    return () => {
      active = false;
    };
  }, [roomCode, inviteToken]);

  const selectedCategories = normalizeCategories(
    settings.categories ?? settings.category
  );
  const allCategoriesOn = isAllCategories(selectedCategories);
  const availableCount = getFilteredRiddles(selectedCategories).length;
  const updateCategories = (categories: CategorySelection) =>
    onUpdateSettings({
      categories,
      category: legacyCategoryFor(categories),
    });
  const effectiveRounds = Math.min(settings.totalRounds, availableCount);
  const questionSeconds = normalizeQuestionSeconds(settings.questionSeconds);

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

  const categoryLabel = allCategoriesOn
    ? t("lobby.categoryAllSummary")
    : selectedCategories
        .map((id) => categoryText(CATEGORY_MAP[id], lang).shortLabel)
        .join(" + ");

  return (
    <div className="animate-fade-up flex flex-1 flex-col gap-5">
      {/* الشريط العلوي */}
      <header className="flex flex-wrap items-center justify-between gap-2">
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
                ? t("lobby.connected")
                : connectionStatus === "connecting"
                  ? t("lobby.connecting")
                  : t("lobby.disconnected")}
            </span>
          </span>
          <LangToggle />
          <button
            type="button"
            onClick={onLeave}
            className="inline-flex cursor-pointer items-center gap-1.5 rounded-full border border-white/10 bg-white/5 px-3 py-1 text-xs font-semibold text-slate-300 transition hover:border-rose-400/30 hover:bg-rose-500/10 hover:text-rose-200"
            title={t("lobby.leaveRoom")}
          >
            <LogOut className="h-3.5 w-3.5" />
            <span className="hidden sm:inline">{t("lobby.exit")}</span>
          </button>
        </div>
      </header>

      {/* بطاقة كود الغرفة */}
      <section className="rounded-3xl border border-violet-500/25 bg-gradient-to-br from-[#161b34] to-[#111528] p-5 shadow-xl shadow-black/30 sm:p-6">
        <div className="flex flex-col items-center gap-5 sm:flex-row sm:justify-between">
          <div className="text-center sm:text-start">
            <p className="text-xs font-bold tracking-wide text-violet-300">
              {t("lobby.shareCode")}
            </p>
            <div
              dir="ltr"
              className="my-2 font-mono text-5xl font-black tracking-[0.28em] text-white sm:text-6xl"
            >
              {roomCode}
            </div>
            <div className="mt-4 flex flex-wrap items-center justify-center gap-2.5 sm:justify-start">
          <button
            type="button"
            onClick={() => void copyText(roomCode, "code")}
            className="inline-flex min-h-[44px] cursor-pointer items-center gap-2 rounded-xl border border-white/15 bg-white/10 px-4 py-2 text-sm font-bold text-white transition hover:bg-white/15 active:scale-95"
          >
            {copiedCode ? (
              <>
                <Check className="h-4 w-4 text-emerald-400" />
                <span className="text-emerald-300">{t("lobby.copiedCode")}</span>
              </>
            ) : (
              <>
                <Copy className="h-4 w-4" />
                <span>{t("lobby.copyCode")}</span>
              </>
            )}
          </button>

          <button
            type="button"
            onClick={() => void copyText(inviteUrl || inviteUrlFor(roomCode), "link")}
            className="inline-flex min-h-[44px] cursor-pointer items-center gap-2 rounded-xl border border-violet-400/25 bg-violet-500/10 px-4 py-2 text-sm font-bold text-violet-200 transition hover:bg-violet-500/20 active:scale-95"
          >
            {copiedLink ? (
              <>
                <Check className="h-4 w-4 text-emerald-400" />
                <span className="text-emerald-300">{t("lobby.copiedLink")}</span>
              </>
            ) : (
              <>
                <Link2 className="h-4 w-4" />
                <span>{t("lobby.copyLink")}</span>
              </>
            )}
            </button>
            </div>
            {isHost && (
              <div className="mt-3 flex flex-wrap items-center justify-center gap-2 sm:justify-start">
                <button
                  type="button"
                  onClick={() => void regenerateInvite()}
                  className="inline-flex min-h-[40px] cursor-pointer items-center gap-1.5 rounded-xl border border-white/10 bg-white/5 px-3 py-1.5 text-xs font-bold text-slate-200 transition hover:bg-white/10 active:scale-95"
                >
                  <RefreshCw className="h-3.5 w-3.5" />
                  <span>{t("guest.regenerateInvite")}</span>
                </button>
                {!inviteRevoked && inviteToken && (
                  <button
                    type="button"
                    onClick={() => void revokeInvite()}
                    className="inline-flex min-h-[40px] cursor-pointer items-center gap-1.5 rounded-xl border border-rose-400/25 bg-rose-500/10 px-3 py-1.5 text-xs font-bold text-rose-200 transition hover:bg-rose-500/20 active:scale-95"
                  >
                    <UserX className="h-3.5 w-3.5" />
                    <span>{t("guest.revokeInvite")}</span>
                  </button>
                )}
                {inviteRevoked && (
                  <span className="text-xs font-semibold text-rose-300">
                    {t("guest.inviteRevoked")}
                  </span>
                )}
              </div>
            )}
          </div>

          {qrDataUrl && (
            <div className="flex shrink-0 flex-col items-center gap-2">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={qrDataUrl}
                alt={`${t("lobby.qrAlt")} ${roomCode}`}
                data-invite-url={inviteUrl}
                className="h-40 w-40 rounded-2xl bg-white p-2"
                width={160}
                height={160}
              />
              <p className="max-w-[11rem] text-center text-xs font-bold text-violet-200">
                {t("lobby.qrCaption")}
              </p>
            </div>
          )}
        </div>
      </section>

      {/* قائمة اللاعبين */}
      <section className="rounded-3xl border border-white/10 bg-[#121629]/85 p-5 shadow-lg">
        <div className="mb-4 flex items-center justify-between">
          <h2 className="flex items-center gap-2 text-base font-extrabold text-white">
            <Users className="h-4 w-4 text-violet-400" />
            <span>{t("lobby.playersTitle")}</span>
          </h2>
          <span className="rounded-full bg-violet-500/15 px-3 py-0.5 text-xs font-bold text-violet-200">
            {t(players.length === 1 ? "lobby.playersCountOne" : "lobby.playersCountMany", {
              count: players.length,
            })}
          </span>
        </div>

        {players.length === 0 ? (
          <p className="rounded-2xl border border-dashed border-white/10 py-6 text-center text-sm text-slate-400">
            {t("lobby.loadingPlayers")}
          </p>
        ) : (
          <ul className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
            {players.map((player) => {
              const isPlayerHost = player.id === effectiveHostId;
              const isMe = player.id === playerId;
              const isOnline = player.isOnline ?? true;

              return (
                <li
                  key={player.id}
                  className={`flex items-center gap-3 rounded-2xl border px-3.5 py-2.5 transition ${
                    isMe
                      ? "border-violet-500/40 bg-violet-500/10"
                      : "border-white/5 bg-white/[0.03]"
                  } ${isOnline ? "" : "opacity-60"}`}
                >
                  <PlayerAvatar
                    name={player.name}
                    seed={avatarSeeds[player.id] ?? player.avatarSeed}
                    className={`h-9 w-9 text-sm ${
                      isPlayerHost ? "ring-1 ring-amber-400/40" : ""
                    }`}
                  />
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-1.5">
                      <span className="truncate text-sm font-bold text-white">
                        {player.name}
                      </span>
                      {isMe && (
                        <span className="shrink-0 rounded-md bg-violet-500/25 px-1.5 py-0.5 text-[10px] font-bold text-violet-200">
                          {t("common.you")}
                        </span>
                      )}
                      {player.isGuest && (
                        <span className="shrink-0 rounded-md bg-amber-500/25 px-1.5 py-0.5 text-[10px] font-bold text-amber-200">
                          {t("guest.badge")}
                        </span>
                      )}
                    </div>
                    {isPlayerHost && (
                      <div className="mt-0.5 flex items-center gap-1 text-[11px] font-semibold text-amber-300">
                        <Crown className="h-3 w-3" />
                        <span>{t("common.hostLabel")}</span>
                      </div>
                    )}
                    {!isOnline && (
                      <div className="mt-0.5 text-[11px] font-semibold text-slate-500">
                        {t("lobby.disconnected")}
                      </div>
                    )}
                  </div>
                  {isHost && !isMe && !isPlayerHost && onKickPlayer && (
                    <button
                      type="button"
                      onClick={() => onKickPlayer(player.id)}
                      title={t("guest.kick")}
                      aria-label={`${t("guest.kick")} ${player.name}`}
                      className="inline-flex min-h-[36px] shrink-0 cursor-pointer items-center gap-1 rounded-lg border border-rose-400/25 bg-rose-500/10 px-2 py-1 text-[11px] font-bold text-rose-200 transition hover:bg-rose-500/20 active:scale-95"
                    >
                      <UserX className="h-3.5 w-3.5" />
                      <span>{t("guest.kick")}</span>
                    </button>
                  )}
                  <span
                    className={`h-2.5 w-2.5 shrink-0 rounded-full ${
                      isOnline
                        ? "bg-emerald-400 shadow-[0_0_8px_rgba(52,211,153,0.7)]"
                        : "bg-slate-600"
                    }`}
                    aria-label={isOnline ? t("lobby.connected") : t("lobby.disconnected")}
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
          <span>{t("lobby.settingsTitle")}</span>
        </h2>

        {isHost ? (
          <div className="space-y-5">
            {/* عدد الجولات */}
            <div className="space-y-2">
              <div className="flex items-center justify-between text-xs font-bold text-slate-300">
                <span>{t("lobby.roundsLabel")}</span>
                <span className="text-slate-400">
                  {t("lobby.availableNow", {
                    count: availableCount,
                    unit: t(availableCount === 1 ? "lobby.riddleOne" : "lobby.riddlesMany"),
                  })}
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
                      className={`min-h-[44px] cursor-pointer rounded-xl border py-2.5 text-sm font-extrabold transition active:scale-95 ${
                        active
                          ? "border-violet-400 bg-violet-500/20 text-white shadow-inner shadow-violet-500/20"
                          : "border-white/10 bg-white/[0.03] text-slate-300 hover:bg-white/[0.07]"
                      }`}
                    >
                      {t("lobby.roundsButton", { count })}
                    </button>
                  );
                })}
              </div>
              {settings.totalRounds > availableCount && (
                <p className="text-xs text-amber-300/90">
                  {t("lobby.roundsWarning", {
                    available: availableCount,
                    unit: t(availableCount === 1 ? "lobby.questionOne" : "lobby.questionsMany"),
                    effective: effectiveRounds,
                    roundsUnit: t(effectiveRounds === 1 ? "lobby.roundOne" : "lobby.roundsMany"),
                  })}
                </p>
              )}
            </div>

            {/* وقت السؤال */}
            <div className="space-y-2">
              <span className="flex items-center gap-1.5 text-xs font-bold text-slate-300">
                <Timer className="h-3.5 w-3.5 text-violet-400" />
                <span>{t("lobby.questionTime")}</span>
              </span>
              <div
                className="grid grid-cols-4 gap-2"
                role="radiogroup"
                aria-label={t("lobby.questionTime")}
              >
                {QUESTION_TIME_OPTIONS.map((seconds) => {
                  const active = questionSeconds === seconds;
                  return (
                    <button
                      key={seconds}
                      type="button"
                      role="radio"
                      aria-checked={active}
                      onClick={() =>
                        onUpdateSettings({ questionSeconds: seconds })
                      }
                      className={`min-h-[44px] cursor-pointer rounded-xl border py-2.5 text-sm font-extrabold transition active:scale-95 ${
                        active
                          ? "border-violet-400 bg-violet-500/20 text-white shadow-inner shadow-violet-500/20"
                          : "border-white/10 bg-white/[0.03] text-slate-300 hover:bg-white/[0.07]"
                      }`}
                    >
                      {seconds}
                      {t("common.secondsShort")}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* التصنيفات: toggles، ينفع تلعب الكل ما عدا واحد */}
            <div className="space-y-2">
              <span className="block text-xs font-bold text-slate-300">
                {t("lobby.categoryLabel")}
              </span>
              <p className="text-[11px] font-semibold text-slate-400">
                {t("lobby.categoryHint")}
              </p>
              <div className="flex flex-wrap gap-2">
                <CategoryChip
                  active={allCategoriesOn}
                  emoji="🎯"
                  label={t("lobby.categoryAll")}
                  onClick={() => updateCategories([...ALL_CATEGORY_IDS])}
                />
                {CATEGORY_LIST.map((cat) => {
                  const active = selectedCategories.includes(cat.id);
                  const lastOn = active && selectedCategories.length === 1;
                  return (
                    <CategoryChip
                      key={cat.id}
                      active={active}
                      disabled={lastOn}
                      emoji={cat.emoji}
                      label={categoryText(cat, lang).shortLabel}
                      onClick={() =>
                        updateCategories(
                          toggleCategory(selectedCategories, cat.id)
                        )
                      }
                    />
                  );
                })}
              </div>
            </div>

            <button
              type="button"
              disabled={availableCount === 0 || connectionStatus !== "connected"}
              onClick={onStartGame}
              className="mt-2 flex w-full cursor-pointer items-center justify-center gap-2.5 rounded-2xl bg-gradient-to-l from-emerald-500 to-teal-500 px-5 py-4 text-base font-black text-slate-950 shadow-lg shadow-emerald-500/25 transition hover:brightness-110 active:scale-[0.99] disabled:cursor-not-allowed disabled:opacity-50"
            >
              <Play className="h-5 w-5 fill-current" />
              <span>{t("lobby.startGame")}</span>
            </button>
          </div>
        ) : (
          <div className="space-y-4">
            <div className="grid grid-cols-3 gap-3 text-sm">
              <div className="rounded-2xl border border-white/5 bg-white/[0.03] p-3">
                <span className="block text-xs text-slate-400">{t("lobby.roundsLabel")}</span>
                <span className="mt-1 block font-extrabold text-white">
                  {effectiveRounds}{" "}
                  {t(effectiveRounds === 1 ? "lobby.roundOne" : "lobby.roundsMany")}
                </span>
              </div>
              <div className="rounded-2xl border border-white/5 bg-white/[0.03] p-3">
                <span className="block text-xs text-slate-400">{t("lobby.summaryQuestionTime")}</span>
                <span className="mt-1 block font-extrabold text-white">
                  {questionSeconds}
                  {t("common.secondsShort")}
                </span>
              </div>
              <div className="rounded-2xl border border-white/5 bg-white/[0.03] p-3">
                <span className="block text-xs text-slate-400">{t("lobby.categoryLabel")}</span>
                <span className="mt-1 block font-extrabold text-white">
                  {categoryLabel}
                </span>
              </div>
            </div>

            <div className="flex items-center justify-center gap-2.5 rounded-2xl border border-violet-500/20 bg-violet-500/5 px-4 py-3.5 text-sm font-semibold text-violet-200">
              <span className="h-2 w-2 animate-pulse rounded-full bg-violet-400" />
              <span>{t("lobby.waitingHost")}</span>
            </div>
          </div>
        )}
      </section>
    </div>
  );
}

function CategoryChip({
  active,
  disabled = false,
  emoji,
  label,
  onClick,
}: {
  active: boolean;
  disabled?: boolean;
  emoji: string;
  label: string;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={active}
      disabled={disabled}
      onClick={onClick}
      className={`inline-flex min-h-[40px] items-center gap-1.5 rounded-full border px-3.5 py-2 text-xs font-bold transition active:scale-95 ${
        active
          ? "border-amber-400/70 bg-amber-400/15 text-amber-200"
          : "border-white/10 bg-white/[0.03] text-slate-400 opacity-60 hover:bg-white/[0.07] hover:opacity-100"
      } ${disabled ? "cursor-not-allowed" : "cursor-pointer"}`}
    >
      <span>{emoji}</span>
      <span>{label}</span>
      <span aria-hidden="true">{active ? "✓" : "○"}</span>
    </button>
  );
}
