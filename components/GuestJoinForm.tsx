"use client";

/**
 * Guest join form: name + quick avatar + Turnstile, no account and no
 * redirect to sign-in. Two entries: signed invite (?join=CODE&invite=
 * TOKEN, QR/copy-link) and code-only (typed room code, `codeEntry`).
 * Sign-in stays as a secondary option for players who have an account.
 */
import { useEffect, useState, type FormEvent } from "react";
import { Loader2, LogIn, User } from "lucide-react";
import { PlayerAvatar } from "@/components/PlayerAvatar";
import {
  TurnstileWidget,
  type CaptchaStatus,
} from "@/components/TurnstileWidget";
import { Toast } from "@/components/ui/Toast";
import { NameHint } from "@/components/NameHint";
import { RoomEndCard } from "@/components/RoomEndCard";
import type { RoomEndState } from "@/hooks/useCfGameRoom";
import { LEGACY_BADGE_CLASSES, PROFILE_PORTRAIT_IDS } from "@/lib/avatars";
import { guestJoinCf } from "@/lib/cf/roomsCf";
import {
  getDeviceId,
  saveGuestSession,
  type GuestSession,
} from "@/lib/guest-session";
import { useLang } from "@/lib/i18n";
import { getStoredNickname, saveNickname } from "@/lib/player-storage";
import { normalizeRoomCode, ROOM_CODE_LENGTH } from "@/lib/game";
import { mapRoomError } from "@/lib/rooms";

const AVATAR_CHOICES: string[] = [
  ...PROFILE_PORTRAIT_IDS,
  ...Object.keys(LEGACY_BADGE_CLASSES),
];

// Keep name/avatar across a captcha-failure page reload (old phones too).
function draftKey(roomCode: string) {
  return `khed3a-guest-draft:${roomCode}`;
}
function readDraft(roomCode: string): { name: string; avatarSeed: string } | null {
  try {
    const raw = window.sessionStorage.getItem(draftKey(roomCode));
    if (!raw) return null;
    const parsed = JSON.parse(raw) as { name?: unknown; avatarSeed?: unknown };
    return {
      name: typeof parsed.name === "string" ? parsed.name.slice(0, 20) : "",
      avatarSeed:
        typeof parsed.avatarSeed === "string" &&
        AVATAR_CHOICES.includes(parsed.avatarSeed)
          ? parsed.avatarSeed
          : PROFILE_PORTRAIT_IDS[0],
    };
  } catch {
    return null;
  }
}

export function GuestJoinForm({
  roomCode: fixedRoomCode = "",
  invite,
  codeEntry = false,
  signInHref,
  onSignIn,
  onJoined,
}: {
  /** Fixed room (invite / room page); empty in code-entry mode. */
  roomCode?: string;
  /** Signed invite; omitted for code-only join. */
  invite?: string;
  /** Show a room-code field («ادخل بكود الروم») instead of a fixed code. */
  codeEntry?: boolean;
  signInHref: string;
  onSignIn: () => void;
  onJoined: (session: GuestSession, roomCode: string) => void;
}) {
  const [codeInput, setCodeInput] = useState(() =>
    normalizeRoomCode(fixedRoomCode)
  );
  const roomCode = codeEntry ? normalizeRoomCode(codeInput) : fixedRoomCode;
  const { lang, t } = useLang();
  const draftRoomKey = codeEntry ? "code-entry" : fixedRoomCode;
  const [name, setName] = useState(
    () => readDraft(draftRoomKey)?.name || getStoredNickname() || ""
  );
  const [avatarSeed, setAvatarSeed] = useState<string>(
    () => readDraft(draftRoomKey)?.avatarSeed || PROFILE_PORTRAIT_IDS[0]
  );
  const [turnstileToken, setTurnstileToken] = useState<string | null>(null);
  const [captchaStatus, setCaptchaStatus] = useState<CaptchaStatus>("checking");

  useEffect(() => {
    try {
      window.sessionStorage.setItem(
        draftKey(draftRoomKey),
        JSON.stringify({ name, avatarSeed })
      );
    } catch {
      /* storage unavailable: reload just loses the draft */
    }
  }, [draftRoomKey, name, avatarSeed]);
  const [captchaRound, setCaptchaRound] = useState(0);
  const [joining, setJoining] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [endState, setEndState] = useState<RoomEndState | null>(null);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    const trimmed = name.trim();
    if (trimmed.length < 2) {
      setError(t("room.nameTooShort"));
      return;
    }
    if (trimmed.length > 20) {
      setError(t("room.nameTooLong"));
      return;
    }
    if (codeEntry && roomCode.length !== ROOM_CODE_LENGTH) {
      setError(t("home.codeLength", { length: ROOM_CODE_LENGTH }));
      return;
    }
    if (!turnstileToken) {
      setError(
        t(captchaStatus === "failed" ? "guest.captchaFailed" : "guest.captchaChecking")
      );
      return;
    }
    setJoining(true);
    setError(null);
    try {
      const result = await guestJoinCf(roomCode, {
        invite,
        name: trimmed,
        avatarSeed,
        turnstileToken,
        deviceId: getDeviceId(),
      });
      const session: GuestSession = {
        guestId: result.guestId,
        guestToken: result.guestToken,
        displayName: result.displayName,
        avatarSeed: result.avatarSeed,
      };
      try {
        window.sessionStorage.removeItem(draftKey(draftRoomKey));
      } catch {
        /* ignore */
      }
      saveGuestSession(roomCode, session);
      saveNickname(result.displayName);
      onJoined(session, roomCode);
    } catch (err) {
      const code = err instanceof Error ? err.message : "";
      if (code === "room-full") setEndState("full");
      else if (
        code === "room-closed" ||
        code === "room-expired" ||
        code === "room-not-found"
      )
        setEndState("ended");
      setError(mapRoomError(err, lang));
      // Turnstile tokens are single-use: fresh widget for the retry.
      setTurnstileToken(null);
      setCaptchaRound((round) => round + 1);
      setJoining(false);
    }
  };

  if (endState) {
    return (
      <RoomEndCard
        state={endState}
        onRetry={() => {
          setEndState(null);
          setError(null);
        }}
        onLeave={() => {
          window.location.href = "/online";
        }}
      />
    );
  }

  return (
    <form
      onSubmit={(e) => void handleSubmit(e)}
      className="animate-pop-in w-full max-w-sm space-y-4 rounded-3xl border border-white/10 bg-[#121629]/90 p-6 shadow-2xl"
    >
      <div className="text-center">
        {codeEntry ? (
          <>
            <h1 className="text-lg font-black text-white">
              {t("guest.codeTitle")}
            </h1>
            <p className="mt-1 text-sm leading-relaxed text-slate-300">
              {t("guest.codeSubtitle")}
            </p>
          </>
        ) : (
          <>
            <p className="text-xs font-bold text-slate-400">
              {t("room.joiningTitle")}
            </p>
            <p
              dir="ltr"
              className="mt-1 font-mono text-3xl font-black tracking-[0.25em] text-amber-300"
            >
              {roomCode}
            </p>
            <h1 className="mt-2 text-lg font-black text-white">
              {t("guest.title")}
            </h1>
            <p className="mt-1 text-sm leading-relaxed text-slate-300">
              {t("guest.subtitle")}
            </p>
          </>
        )}
      </div>

      {codeEntry && (
        <div className="space-y-2">
          <label
            htmlFor="guest-room-code"
            className="flex items-center gap-2 text-sm font-bold text-slate-200"
          >
            <span>{t("guest.codeLabel")}</span>
          </label>
          <input
            id="guest-room-code"
            type="text"
            inputMode="text"
            autoComplete="off"
            maxLength={ROOM_CODE_LENGTH}
            value={codeInput}
            onChange={(e) => {
              setCodeInput(normalizeRoomCode(e.target.value));
              if (error) setError(null);
            }}
            placeholder="A7K2M9"
            dir="ltr"
            className="w-full rounded-2xl border border-white/10 bg-[#0c1020] px-4 py-3 text-center font-mono text-lg font-extrabold tracking-[0.28em] text-amber-300 uppercase placeholder:tracking-[0.22em] placeholder:text-slate-600 focus:border-amber-400/70 focus:outline-none focus:ring-2 focus:ring-amber-400/20"
          />
        </div>
      )}

      <div
        role="status"
        aria-live="polite"
        className={`flex flex-wrap items-center justify-center gap-2 rounded-2xl border px-3 py-2 text-center text-sm font-bold ${
          captchaStatus === "verified"
            ? "border-emerald-400/40 bg-emerald-400/10 text-emerald-300"
            : captchaStatus === "failed"
              ? "border-rose-400/40 bg-rose-400/10 text-rose-300"
              : "border-amber-400/40 bg-amber-400/10 text-amber-300"
        }`}
      >
        <span
          aria-hidden="true"
          className={`h-2.5 w-2.5 shrink-0 rounded-full ${
            captchaStatus === "verified"
              ? "bg-emerald-400"
              : captchaStatus === "failed"
                ? "bg-rose-400"
                : "animate-pulse bg-amber-400"
          }`}
        />
        <span>
          {t(
            captchaStatus === "verified"
              ? "guest.captchaVerified"
              : captchaStatus === "failed"
                ? "guest.captchaFailed"
                : "guest.captchaChecking"
          )}
        </span>
        {captchaStatus === "failed" && (
          <button
            type="button"
            onClick={() => window.location.reload()}
            className="shrink-0 cursor-pointer rounded-xl bg-rose-400/20 px-3 py-1 text-xs font-extrabold text-rose-200 underline-offset-2 transition hover:bg-rose-400/30 hover:underline"
          >
            {t("guest.captchaReload")}
          </button>
        )}
      </div>
      <TurnstileWidget
        key={captchaRound}
        onToken={setTurnstileToken}
        onStatus={setCaptchaStatus}
      />

      <div className="space-y-2">
        <label
          htmlFor="guest-nickname"
          className="flex items-center gap-2 text-sm font-bold text-slate-200"
        >
          <User className="h-4 w-4 text-violet-400" />
          <span>{t("room.nameLabel")}</span>
        </label>
        <input
          id="guest-nickname"
          type="text"
          maxLength={20}
          value={name}
          onChange={(e) => {
            setName(e.target.value);
            if (error) setError(null);
          }}
          placeholder={t("room.namePlaceholder")}
          aria-describedby="guest-nickname-hint"
          className="w-full rounded-2xl border border-white/10 bg-[#0c1020] px-4 py-3 text-base font-semibold text-white placeholder:text-slate-500 focus:border-violet-500 focus:outline-none focus:ring-2 focus:ring-violet-500/30"
        />
        <NameHint id="guest-nickname-hint" value={name} />
      </div>

      <div className="space-y-2">
        <p className="text-sm font-bold text-slate-200">
          {t("guest.avatarLabel")}
        </p>
        <div className="flex flex-wrap gap-2" role="radiogroup" aria-label={t("guest.avatarLabel")}>
          {AVATAR_CHOICES.map((seed) => (
            <button
              key={seed}
              type="button"
              role="radio"
              aria-checked={avatarSeed === seed}
              onClick={() => setAvatarSeed(seed)}
              className={`cursor-pointer rounded-2xl p-1 transition active:scale-95 ${
                avatarSeed === seed
                  ? "bg-violet-500/30 ring-2 ring-violet-400"
                  : "ring-1 ring-white/10 hover:bg-white/5"
              }`}
            >
              <PlayerAvatar
                name={name.trim() || "ضيف"}
                seed={seed}
                className="h-11 w-11 text-base"
              />
            </button>
          ))}
        </div>
      </div>

      {error && <Toast variant="error" message={error} />}

      <button
        type="submit"
        disabled={joining || !turnstileToken}
        className="flex w-full cursor-pointer items-center justify-center gap-2 rounded-2xl bg-gradient-to-l from-violet-600 to-fuchsia-600 py-3.5 text-base font-extrabold text-white transition hover:brightness-110 disabled:cursor-not-allowed disabled:opacity-50"
      >
        {joining ? (
          <Loader2 className="h-5 w-5 animate-spin" />
        ) : captchaStatus === "checking" ? (
          <span>{t("guest.captchaWait")}</span>
        ) : captchaStatus === "failed" ? (
          <span>{t("guest.captchaReload")}</span>
        ) : (
          <span>{t("guest.join")}</span>
        )}
      </button>

      <a
        href={signInHref}
        onClick={onSignIn}
        className="flex w-full items-center justify-center gap-2 rounded-2xl border border-white/10 bg-white/5 px-6 py-3 text-sm font-bold text-white transition hover:bg-white/10"
      >
        <LogIn className="h-4 w-4" />
        <span>{t("guest.signInInstead")}</span>
      </a>
      <p className="text-center text-xs leading-relaxed text-slate-400">
        {t("guest.accountBenefit")}
      </p>
    </form>
  );
}
