"use client";

import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type FormEvent,
} from "react";
import { useParams, useRouter } from "next/navigation";
import { ArrowLeft, ArrowRight, Loader2, LogIn, User } from "lucide-react";
import { GameScreen } from "@/components/GameScreen";
import { GuestJoinForm } from "@/components/GuestJoinForm";
import { LeaderboardScreen } from "@/components/LeaderboardScreen";
import { LobbyScreen } from "@/components/LobbyScreen";
import { RoomChat } from "@/components/RoomChat";
import { Logo } from "@/components/ui/Logo";
import { LangToggle } from "@/components/ui/LangToggle";
import { Toast } from "@/components/ui/Toast";
import { displayNameFor, useAuth } from "@/hooks/useAuth";
import { normalizeRoomCode } from "@/lib/game";
import { useLang } from "@/lib/i18n";
import {
  getRoomDisplayName,
  getStoredNickname,
  saveNickname,
  saveRoomDisplayName,
} from "@/lib/player-storage";
import {
  centralLoginUrl,
  clearCentralRedirect,
  clearPendingJoin,
  isValidRoomCode,
  markCentralRedirect,
  normalizeInviteCode,
  readPendingJoin,
  savePendingJoin,
  wasCentralRedirected,
} from "@/lib/central-auth";
import { useCentralLoginUrl } from "@/lib/use-central-login-url";
import { mapRoomError } from "@/lib/rooms";
import { joinRoomCf } from "@/lib/cf/roomsCf";
import {
  clearGuestSession,
  readGuestSession,
  type GuestSession,
} from "@/lib/guest-session";
import { useCfGameRoom } from "@/hooks/useCfGameRoom";

type JoinState = "name" | "joining" | "joined" | "error";

export default function RoomPage() {
  const params = useParams<{ code: string }>();
  const router = useRouter();
  const roomCode = normalizeRoomCode(params?.code ?? "");
  const validCode = isValidRoomCode(roomCode);

  const { user, profile, loading: authLoading } = useAuth();
  const { lang, t } = useLang();

  const [joinState, setJoinState] = useState<JoinState>("name");
  const [roomId, setRoomId] = useState<string | null>(null);
  const [displayName, setDisplayName] = useState("");
  const [nameInput, setNameInput] = useState("");
  const [nameError, setNameError] = useState<string | null>(null);
  const [joinError, setJoinError] = useState<string | null>(null);
  const nameEditedRef = useRef(false);
  const autoJoinTriedRef = useRef(false);
  // QR / invite deep link (?join=CODE), read once on mount.
  const [isDeepLink, setIsDeepLink] = useState(false);
  // Signed guest invite (?invite=TOKEN) + restored guest seat, if any.
  const [inviteToken, setInviteToken] = useState<string | null>(null);
  const [guestSession, setGuestSession] = useState<GuestSession | null>(null);
  const [redirectingToLogin, setRedirectingToLogin] = useState(false);
  const centralHref = useCentralLoginUrl(
    lang,
    `/room/${roomCode}?join=${roomCode}`
  );

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const joinParam = params.get("join");
    if (joinParam && normalizeInviteCode(joinParam) === roomCode) {
      setIsDeepLink(true);
    }
    const invite = params.get("invite");
    if (invite) setInviteToken(invite);
  }, [roomCode]);

  // Guest seat restore on refresh/reconnect while the room is alive —
  // invite expiry/revoke never affects a guest already inside.
  useEffect(() => {
    if (authLoading || user || !validCode || guestSession) return;
    const stored = readGuestSession(roomCode);
    if (stored) setGuestSession(stored);
  }, [authLoading, user, validCode, guestSession, roomCode]);

  const doJoin = useCallback(
    async (name: string) => {
      setJoinState("joining");
      setJoinError(null);
      try {
        const result = await joinRoomCf(roomCode, name);
        clearPendingJoin();
        clearCentralRedirect();
        saveNickname(name);
        saveRoomDisplayName(roomCode, name);
        setDisplayName(name);
        setRoomId(result.roomId);
        setJoinState("joined");
      } catch (err) {
        // Full / missing / expired room: drop the pending invite so it
        // cannot resurrect on the next visit.
        clearPendingJoin();
        clearCentralRedirect();
        setJoinError(mapRoomError(err, lang));
        setJoinState("error");
      }
    },
    [roomCode, lang]
  );

  // QR / invite deep link: signed-out scans go straight to the central
  // accounts login (room preserved via pending-join + return_to) and land
  // inside the room after sign-in. A plain room visit never auto-redirects
  // — it shows the sign-in button. Loop guard: coming back still signed
  // out shows the button instead of redirecting forever.
  useEffect(() => {
    if (!validCode) {
      clearPendingJoin();
      return;
    }
    // Signed invite: guest form instead of the central-login redirect.
    if (authLoading || user || !isDeepLink || inviteToken || guestSession) return;
    if (wasCentralRedirected(roomCode)) return;
    savePendingJoin(roomCode);
    markCentralRedirect(roomCode);
    setRedirectingToLogin(true);
    window.location.assign(
      centralLoginUrl(lang, `/room/${roomCode}?join=${roomCode}`)
    );
  }, [authLoading, user, validCode, isDeepLink, inviteToken, guestSession, roomCode, lang]);

  // تعبئة اسم الدخول: اسم هذه الغرفة، ثم الاسم المحفوظ، ثم اسم الحساب.
  useEffect(() => {
    if (!user || nameEditedRef.current) return;
    const initial =
      getRoomDisplayName(roomCode) ||
      getStoredNickname() ||
      displayNameFor(user, profile, lang);
    setNameInput(initial);
  }, [user, profile, roomCode, lang]);

  useEffect(() => {
    if (!user || !validCode || autoJoinTriedRef.current) return;
    const invited = isDeepLink || readPendingJoin() === roomCode;
    const savedName = getRoomDisplayName(roomCode);
    if (savedName) {
      autoJoinTriedRef.current = true;
      void doJoin(savedName);
      return;
    }
    if (!invited) return;
    // Invited (QR scan / back from central login): join straight in with
    // the saved nickname or the account display name — no name form.
    const joinWithAccountName = () => {
      if (autoJoinTriedRef.current) return;
      autoJoinTriedRef.current = true;
      const name =
        getStoredNickname() || displayNameFor(user, profile, lang);
      void doJoin(name.trim().length >= 2 ? name.trim() : "لاعب");
    };
    if (profile) {
      joinWithAccountName();
      return;
    }
    // Give the profile row a moment to load so the room name is the
    // account display name, not the email prefix.
    const timer = setTimeout(joinWithAccountName, 1200);
    return () => clearTimeout(timer);
  }, [user, profile, validCode, isDeepLink, roomCode, lang, doJoin]);

  // Signed-in deep link: clean ?join= out of the address bar.
  useEffect(() => {
    if (user && isDeepLink) {
      window.history.replaceState(null, "", `/room/${roomCode}`);
    }
  }, [user, isDeepLink, roomCode]);

  const handleSubmitName = (e: FormEvent) => {
    e.preventDefault();
    const trimmed = nameInput.trim();
    if (trimmed.length < 2) {
      setNameError(t("room.nameTooShort"));
      return;
    }
    if (trimmed.length > 20) {
      setNameError(t("room.nameTooLong"));
      return;
    }
    setNameError(null);
    autoJoinTriedRef.current = true;
    void doJoin(trimmed);
  };

  const ForwardIcon = lang === "ar" ? ArrowLeft : ArrowRight;

  if (!validCode) {
    return (
      <div className="flex flex-1 flex-col items-center justify-center gap-5 text-center">
        <div className="flex items-center gap-3"><Logo size="sm" /><LangToggle /></div>
        <Toast
          variant="error"
          message={t("room.invalidCode")}
        />
        <button
          type="button"
          onClick={() => router.push("/")}
          className="cursor-pointer rounded-2xl bg-violet-600 px-6 py-3 text-sm font-bold text-white transition hover:bg-violet-500"
        >
          {t("common.backToHome")}
        </button>
      </div>
    );
  }

  if (authLoading) {
    return (
      <div className="flex flex-1 flex-col items-center justify-center gap-4">
        <Loader2 className="h-8 w-8 animate-spin text-violet-400" />
        <p className="text-sm font-bold text-slate-300">
          {t("common.checkingAccount")}
        </p>
      </div>
    );
  }

  if (!user && guestSession) {
    return (
      <ActiveRoom
        key={guestSession.guestId}
        roomId={roomCode}
        roomCode={roomCode}
        userId={guestSession.guestId}
        displayName={guestSession.displayName}
        guestToken={guestSession.guestToken}
      />
    );
  }

  if (!user && inviteToken) {
    return (
      <div className="flex flex-1 flex-col items-center justify-center gap-6">
        <div className="flex items-center gap-3">
          <Logo size="sm" />
          <LangToggle />
        </div>
        <GuestJoinForm
          roomCode={roomCode}
          invite={inviteToken}
          signInHref={centralHref}
          onSignIn={() => {
            savePendingJoin(roomCode);
            markCentralRedirect(roomCode);
          }}
          onJoined={(session) => {
            clearPendingJoin();
            clearCentralRedirect();
            // Keep the signed invite out of the address bar once inside.
            window.history.replaceState(null, "", `/room/${roomCode}`);
            setGuestSession(session);
          }}
        />
      </div>
    );
  }

  if (!user) {
    return (
      <div className="flex flex-1 flex-col items-center justify-center gap-6">
        <div className="flex items-center gap-3">
          <Logo size="sm" />
          <LangToggle />
        </div>
        <section className="animate-pop-in w-full max-w-sm space-y-4 rounded-3xl border border-white/10 bg-[#121629]/90 p-6 text-center shadow-2xl">
          <div>
            <p className="text-xs font-bold text-slate-400">
              {t("room.joiningTitle")}
            </p>
            <p
              dir="ltr"
              className="mt-1 font-mono text-3xl font-black tracking-[0.25em] text-amber-300"
            >
              {roomCode}
            </p>
          </div>
          <p className="text-sm leading-relaxed text-slate-300">
            {redirectingToLogin
              ? t("room.redirectingToLogin")
              : t("room.mustSignIn")}
          </p>
          <a
            href={centralHref}
            onClick={() => {
              savePendingJoin(roomCode);
              markCentralRedirect(roomCode);
            }}
            className="flex w-full items-center justify-center gap-2.5 rounded-2xl bg-gradient-to-l from-violet-600 via-fuchsia-600 to-violet-600 px-5 py-4 text-base font-extrabold text-white shadow-lg shadow-violet-600/25 transition hover:brightness-110 active:scale-[0.99]"
          >
            <LogIn className="h-5 w-5" />
            <span>{t("home.signIn")}</span>
          </a>
          <button
            type="button"
            onClick={() => router.push("/")}
            className="w-full cursor-pointer rounded-2xl border border-white/10 bg-white/5 px-6 py-3 text-sm font-bold text-white transition hover:bg-white/10"
          >
            {t("common.backToHome")}
          </button>
        </section>
      </div>
    );
  }

  if (joinState === "joining") {
    return (
      <div className="flex flex-1 flex-col items-center justify-center gap-4">
        <Loader2 className="h-8 w-8 animate-spin text-violet-400" />
        <p className="text-sm font-bold text-slate-300">
          {t("room.joining")}
        </p>
      </div>
    );
  }

  if (joinState === "error") {
    return (
      <div className="flex flex-1 flex-col items-center justify-center gap-5 text-center">
        <div className="flex items-center gap-3"><Logo size="sm" /><LangToggle /></div>
        <div className="w-full max-w-md space-y-3">
          <Toast
            variant="error"
            message={joinError ?? t("error.room.generic")}
          />
          <button
            type="button"
            onClick={() => {
              setJoinError(null);
              setJoinState("name");
            }}
            className="w-full cursor-pointer rounded-2xl bg-gradient-to-l from-violet-600 to-fuchsia-600 px-6 py-3.5 text-sm font-extrabold text-white transition hover:brightness-110"
          >
            {t("common.retry")}
          </button>
          <button
            type="button"
            onClick={() => router.push("/")}
            className="w-full cursor-pointer rounded-2xl border border-white/10 bg-white/5 px-6 py-3 text-sm font-bold text-white transition hover:bg-white/10"
          >
            {t("common.backToHome")}
          </button>
        </div>
      </div>
    );
  }

  if (joinState === "name") {
    return (
      <div className="flex flex-1 flex-col items-center justify-center gap-6">
        <div className="flex items-center gap-3"><Logo size="sm" /><LangToggle /></div>
        <form
          onSubmit={handleSubmitName}
          className="animate-pop-in w-full max-w-sm space-y-4 rounded-3xl border border-white/10 bg-[#121629]/90 p-6 shadow-2xl"
        >
          <div className="text-center">
            <p className="text-xs font-bold text-slate-400">{t("room.joiningTitle")}</p>
            <p
              dir="ltr"
              className="mt-1 font-mono text-3xl font-black tracking-[0.25em] text-amber-300"
            >
              {roomCode}
            </p>
          </div>

          <div className="space-y-2">
            <label
              htmlFor="join-nickname"
              className="flex items-center gap-2 text-sm font-bold text-slate-200"
            >
              <User className="h-4 w-4 text-violet-400" />
              <span>{t("room.nameLabel")}</span>
            </label>
            <input
              id="join-nickname"
              type="text"
              maxLength={20}
              autoFocus
              value={nameInput}
              onChange={(e) => {
                nameEditedRef.current = true;
                setNameInput(e.target.value);
                if (nameError) setNameError(null);
              }}
              placeholder={t("room.namePlaceholder")}
              className="w-full rounded-2xl border border-white/10 bg-[#0c1020] px-4 py-3 text-base font-semibold text-white placeholder:text-slate-500 focus:border-violet-500 focus:outline-none focus:ring-2 focus:ring-violet-500/30"
            />
          </div>

          {nameError && <Toast variant="error" message={nameError} />}

          <button
            type="submit"
            className="flex w-full cursor-pointer items-center justify-center gap-2 rounded-2xl bg-gradient-to-l from-violet-600 to-fuchsia-600 py-3.5 text-base font-extrabold text-white transition hover:brightness-110"
          >
            <span>{t("room.enterRoom")}</span>
            <ForwardIcon className="h-4 w-4" />
          </button>
        </form>
      </div>
    );
  }

  if (!roomId) {
    return (
      <div className="flex flex-1 items-center justify-center">
        <Loader2 className="h-8 w-8 animate-spin text-violet-400" />
      </div>
    );
  }

  return (
    <ActiveRoom
      key={roomId}
      roomId={roomId}
      roomCode={roomCode}
      userId={user.id}
      displayName={displayName}
    />
  );
}

function ActiveRoom(props: {
  roomId: string;
  roomCode: string;
  userId: string;
  displayName: string;
  guestToken?: string | null;
}) {
  const room = useCfGameRoom(props);
  return <RoomView roomCode={props.roomCode} userId={props.userId} room={room} />;
}

function RoomView({
  roomCode,
  userId,
  room,
}: {
  roomCode: string;
  userId: string;
  room: ReturnType<typeof useCfGameRoom>;
}) {
  const router = useRouter();
  const { t } = useLang();
  const {
    connectionStatus,
    errorMessage,
    players,
    roomState,
    effectiveHostId,
    isHost,
    currentRiddle,
    remainingMs,
    myAnswer,
    answeredCount,
    answeredPlayerIds,
    chatMessages,
    hasUsedLifeline,
    eliminatedOptionIndices,
    leaderboard,
    roomClosed,
    updateSettings,
    startGame,
    playAgain,
    submitAnswer,
    useLifeline,
    sendChat,
    kickPlayer,
    leaveRoom,
  } = room;

  const handleLeave = useCallback(async () => {
    clearGuestSession(roomCode);
    await leaveRoom();
    router.push("/online");
  }, [leaveRoom, router, roomCode]);

  // Kicked/closed/expired: the stored guest seat is gone either way.
  useEffect(() => {
    if (roomClosed) clearGuestSession(roomCode);
  }, [roomClosed, roomCode]);

  if (connectionStatus === "unconfigured") {
    return (
      <div className="flex flex-1 flex-col items-center justify-center gap-5">
        <div className="flex items-center gap-3"><Logo size="sm" /><LangToggle /></div>
        <div className="w-full max-w-md space-y-4 rounded-3xl border border-amber-400/25 bg-[#121629]/90 p-6">
          <Toast
            variant="info"
            message={t("room.setupNeeded")}
          />
          <ol className="list-inside list-decimal space-y-2 text-sm leading-relaxed text-slate-300">
            <li>
              {t("room.setupStep1Before")}{" "}
              <code className="rounded bg-white/10 px-1.5 py-0.5 font-mono text-xs">.env.local.example</code>{" "}
              {t("room.setupStep1Middle")}{" "}
              <code className="rounded bg-white/10 px-1.5 py-0.5 font-mono text-xs">.env.local</code>.
            </li>
            <li>
              {t("room.setupStep2Before")}{" "}
              <code className="rounded bg-white/10 px-1.5 py-0.5 font-mono text-xs">NEXT_PUBLIC_SUPABASE_URL</code>{" "}
              {t("room.setupStep2Middle")}{" "}
              <code className="rounded bg-white/10 px-1.5 py-0.5 font-mono text-xs">NEXT_PUBLIC_SUPABASE_ANON_KEY</code>.
            </li>
            <li>{t("room.setupStep3")}</li>
          </ol>
          <button
            type="button"
            onClick={() => router.push("/online")}
            className="w-full cursor-pointer rounded-2xl border border-white/10 bg-white/5 py-3 text-sm font-bold text-white transition hover:bg-white/10"
          >
            {t("common.backToOnline")}
          </button>
        </div>
      </div>
    );
  }

  if (roomClosed) {
    return (
      <div className="flex flex-1 flex-col items-center justify-center gap-5 text-center">
        <div className="flex items-center gap-3"><Logo size="sm" /><LangToggle /></div>
        <div className="w-full max-w-md space-y-3">
          <Toast variant="info" message={errorMessage ?? t("room.closed")} />
          <button
            type="button"
            onClick={() => router.push("/online")}
            className="w-full cursor-pointer rounded-2xl bg-gradient-to-l from-violet-600 to-fuchsia-600 px-6 py-3.5 text-sm font-extrabold text-white transition hover:brightness-110"
          >
            {t("common.backToOnline")}
          </button>
        </div>
      </div>
    );
  }

  const onlineCount = players.filter((player) => player.isOnline).length;

  return (
    <div className="flex flex-1 flex-col gap-4">
      {errorMessage && <Toast variant="error" message={errorMessage} />}

      {roomState.phase === "lobby" && (
        <LobbyScreen
          roomCode={roomCode}
          connectionStatus={connectionStatus}
          players={players}
          effectiveHostId={effectiveHostId}
          playerId={userId}
          isHost={isHost}
          settings={roomState.settings}
          onUpdateSettings={updateSettings}
          onStartGame={startGame}
          onLeave={() => void handleLeave()}
          onKickPlayer={kickPlayer}
        />
      )}

      {(roomState.phase === "playing" || roomState.phase === "reveal") &&
        currentRiddle && (
          <GameScreen
            phase={roomState.phase}
            riddle={currentRiddle}
            currentRound={roomState.currentRound}
            totalRounds={roomState.riddleIds.length}
            remainingMs={remainingMs}
            phaseDurationMs={roomState.phaseDurationMs}
            myScore={roomState.scores[userId] ?? 0}
            myAnswer={myAnswer}
            answeredCount={answeredCount}
            totalPlayers={Math.max(1, onlineCount || players.length)}
            players={players}
            answeredPlayerIds={answeredPlayerIds}
            myId={userId}
            hasUsedLifeline={hasUsedLifeline}
            eliminatedOptionIndices={eliminatedOptionIndices}
            onSubmitAnswer={submitAnswer}
            onUseLifeline={useLifeline}
            onLeave={() => void handleLeave()}
          />
        )}

      {roomState.phase === "leaderboard" && (
        <LeaderboardScreen
          roomCode={roomCode}
          entries={leaderboard}
          isHost={isHost}
          onPlayAgain={playAgain}
          onLeave={() => void handleLeave()}
        />
      )}

      {players.length > 0 && (
        <RoomChat
          messages={chatMessages}
          players={players}
          myId={userId}
          disabled={connectionStatus !== "connected"}
          onSend={sendChat}
        />
      )}
    </div>
  );
}
