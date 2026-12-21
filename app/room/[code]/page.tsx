"use client";

import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type FormEvent,
} from "react";
import { useParams, useRouter } from "next/navigation";
import { ArrowLeft, Loader2, User } from "lucide-react";
import { GameScreen } from "@/components/GameScreen";
import { LeaderboardScreen } from "@/components/LeaderboardScreen";
import { LobbyScreen } from "@/components/LobbyScreen";
import { Logo } from "@/components/ui/Logo";
import { Toast } from "@/components/ui/Toast";
import { displayNameFor, useAuth } from "@/hooks/useAuth";
import { useGameRoom } from "@/hooks/useGameRoom";
import { ROOM_CODE_LENGTH, normalizeRoomCode } from "@/lib/game";
import {
  getRoomDisplayName,
  getStoredNickname,
  saveNickname,
  saveRoomDisplayName,
} from "@/lib/player-storage";
import { joinRoom, mapRoomError } from "@/lib/rooms";

type JoinState = "name" | "joining" | "joined" | "error";

export default function RoomPage() {
  const params = useParams<{ code: string }>();
  const router = useRouter();
  const roomCode = normalizeRoomCode(params?.code ?? "");
  const validCode = roomCode.length === ROOM_CODE_LENGTH;

  const { user, profile, loading: authLoading } = useAuth();

  const [joinState, setJoinState] = useState<JoinState>("name");
  const [roomId, setRoomId] = useState<string | null>(null);
  const [displayName, setDisplayName] = useState("");
  const [nameInput, setNameInput] = useState("");
  const [nameError, setNameError] = useState<string | null>(null);
  const [joinError, setJoinError] = useState<string | null>(null);
  const nameEditedRef = useRef(false);
  const autoJoinTriedRef = useRef(false);

  const doJoin = useCallback(
    async (name: string) => {
      setJoinState("joining");
      setJoinError(null);
      try {
        const result = await joinRoom(roomCode, name);
        saveNickname(name);
        saveRoomDisplayName(roomCode, name);
        setDisplayName(name);
        setRoomId(result.roomId);
        setJoinState("joined");
      } catch (err) {
        setJoinError(mapRoomError(err));
        setJoinState("error");
      }
    },
    [roomCode]
  );

  // غير مسجل الدخول؟ حوّله لصفحة الدخول مع العودة لهذه الغرفة بعدها.
  useEffect(() => {
    if (!authLoading && !user && validCode) {
      router.replace(
        `/auth?next=${encodeURIComponent(`/room/${roomCode}`)}`
      );
    }
  }, [authLoading, user, validCode, roomCode, router]);

  // تعبئة اسم الدخول: اسم هذه الغرفة، ثم الاسم المحفوظ، ثم اسم الحساب.
  useEffect(() => {
    if (!user || nameEditedRef.current) return;
    const initial =
      getRoomDisplayName(roomCode) ||
      getStoredNickname() ||
      displayNameFor(user, profile);
    setNameInput(initial);
  }, [user, profile, roomCode]);

  // دخل الغرفة دي قبل كده في نفس التبويب؟ ادخل على طول (تحديث صفحة مثلاً).
  useEffect(() => {
    if (!user || !validCode || autoJoinTriedRef.current) return;
    const savedName = getRoomDisplayName(roomCode);
    if (savedName) {
      autoJoinTriedRef.current = true;
      void doJoin(savedName);
    }
  }, [user, validCode, roomCode, doJoin]);

  const handleSubmitName = (e: FormEvent) => {
    e.preventDefault();
    const trimmed = nameInput.trim();
    if (trimmed.length < 2) {
      setNameError("اكتب اسماً من حرفين على الأقل للدخول للغرفة.");
      return;
    }
    if (trimmed.length > 20) {
      setNameError("الحد الأقصى للاسم هو 20 حرفاً.");
      return;
    }
    setNameError(null);
    autoJoinTriedRef.current = true;
    void doJoin(trimmed);
  };

  if (!validCode) {
    return (
      <div className="flex flex-1 flex-col items-center justify-center gap-5 text-center">
        <Logo size="sm" />
        <Toast
          variant="error"
          message="كود الغرفة غير صالح. ارجع للصفحة الرئيسية وأنشئ غرفة جديدة أو أدخل كوداً صحيحاً."
        />
        <button
          type="button"
          onClick={() => router.push("/")}
          className="cursor-pointer rounded-2xl bg-violet-600 px-6 py-3 text-sm font-bold text-white transition hover:bg-violet-500"
        >
          العودة للرئيسية
        </button>
      </div>
    );
  }

  if (authLoading || !user) {
    return (
      <div className="flex flex-1 flex-col items-center justify-center gap-4">
        <Loader2 className="h-8 w-8 animate-spin text-violet-400" />
        <p className="text-sm font-bold text-slate-300">
          {authLoading
            ? "جاري التحقق من حسابك..."
            : "لازم تسجل دخول عشان تدخل الغرفة، جاري تحويلك..."}
        </p>
      </div>
    );
  }

  if (joinState === "joining") {
    return (
      <div className="flex flex-1 flex-col items-center justify-center gap-4">
        <Loader2 className="h-8 w-8 animate-spin text-violet-400" />
        <p className="text-sm font-bold text-slate-300">
          جاري دخول الغرفة...
        </p>
      </div>
    );
  }

  if (joinState === "error") {
    return (
      <div className="flex flex-1 flex-col items-center justify-center gap-5 text-center">
        <Logo size="sm" />
        <div className="w-full max-w-md space-y-3">
          <Toast
            variant="error"
            message={joinError ?? "حصلت مشكلة في الاتصال، حاول تاني."}
          />
          <button
            type="button"
            onClick={() => {
              setJoinError(null);
              setJoinState("name");
            }}
            className="w-full cursor-pointer rounded-2xl bg-gradient-to-l from-violet-600 to-fuchsia-600 px-6 py-3.5 text-sm font-extrabold text-white transition hover:brightness-110"
          >
            حاول تاني
          </button>
          <button
            type="button"
            onClick={() => router.push("/")}
            className="w-full cursor-pointer rounded-2xl border border-white/10 bg-white/5 px-6 py-3 text-sm font-bold text-white transition hover:bg-white/10"
          >
            العودة للرئيسية
          </button>
        </div>
      </div>
    );
  }

  if (joinState === "name") {
    return (
      <div className="flex flex-1 flex-col items-center justify-center gap-6">
        <Logo size="sm" />
        <form
          onSubmit={handleSubmitName}
          className="animate-pop-in w-full max-w-sm space-y-4 rounded-3xl border border-white/10 bg-[#121629]/90 p-6 shadow-2xl"
        >
          <div className="text-center">
            <p className="text-xs font-bold text-slate-400">أنت تنضم إلى الغرفة</p>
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
              <span>اكتب اسمك للانضمام</span>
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
              placeholder="مثال: عمر"
              className="w-full rounded-2xl border border-white/10 bg-[#0c1020] px-4 py-3 text-base font-semibold text-white placeholder:text-slate-500 focus:border-violet-500 focus:outline-none focus:ring-2 focus:ring-violet-500/30"
            />
          </div>

          {nameError && <Toast variant="error" message={nameError} />}

          <button
            type="submit"
            className="flex w-full cursor-pointer items-center justify-center gap-2 rounded-2xl bg-gradient-to-l from-violet-600 to-fuchsia-600 py-3.5 text-base font-extrabold text-white transition hover:brightness-110"
          >
            <span>دخول الغرفة</span>
            <ArrowLeft className="h-4 w-4" />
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

function ActiveRoom({
  roomId,
  roomCode,
  userId,
  displayName,
}: {
  roomId: string;
  roomCode: string;
  userId: string;
  displayName: string;
}) {
  const router = useRouter();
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
    hasUsedLifeline,
    eliminatedOptionIndices,
    leaderboard,
    roomClosed,
    updateSettings,
    startGame,
    playAgain,
    submitAnswer,
    useLifeline,
    leaveRoom,
  } = useGameRoom({
    roomId,
    roomCode,
    userId,
    displayName,
  });

  const handleLeave = useCallback(async () => {
    await leaveRoom();
    router.push("/online");
  }, [leaveRoom, router]);

  if (connectionStatus === "unconfigured") {
    return (
      <div className="flex flex-1 flex-col items-center justify-center gap-5">
        <Logo size="sm" />
        <div className="w-full max-w-md space-y-4 rounded-3xl border border-amber-400/25 bg-[#121629]/90 p-6">
          <Toast
            variant="info"
            message="يلزم إعداد متغيرات Supabase قبل بدء اللعب الجماعي المباشر."
          />
          <ol className="list-inside list-decimal space-y-2 text-sm leading-relaxed text-slate-300">
            <li>
              انسخ الملف <code className="rounded bg-white/10 px-1.5 py-0.5 font-mono text-xs">.env.local.example</code> إلى{" "}
              <code className="rounded bg-white/10 px-1.5 py-0.5 font-mono text-xs">.env.local</code>.
            </li>
            <li>
              ضع قيم <code className="rounded bg-white/10 px-1.5 py-0.5 font-mono text-xs">NEXT_PUBLIC_SUPABASE_URL</code> و{" "}
              <code className="rounded bg-white/10 px-1.5 py-0.5 font-mono text-xs">NEXT_PUBLIC_SUPABASE_ANON_KEY</code>.
            </li>
            <li>أعد تشغيل السيرفر ثم افتح الغرفة من جديد.</li>
          </ol>
          <button
            type="button"
            onClick={() => router.push("/online")}
            className="w-full cursor-pointer rounded-2xl border border-white/10 bg-white/5 py-3 text-sm font-bold text-white transition hover:bg-white/10"
          >
            العودة للعب الأونلاين
          </button>
        </div>
      </div>
    );
  }

  if (roomClosed) {
    return (
      <div className="flex flex-1 flex-col items-center justify-center gap-5 text-center">
        <Logo size="sm" />
        <div className="w-full max-w-md space-y-3">
          <Toast variant="info" message="الغرفة دي اتقفلت أو انتهت." />
          <button
            type="button"
            onClick={() => router.push("/online")}
            className="w-full cursor-pointer rounded-2xl bg-gradient-to-l from-violet-600 to-fuchsia-600 px-6 py-3.5 text-sm font-extrabold text-white transition hover:brightness-110"
          >
            العودة للعب الأونلاين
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
            myScore={roomState.scores[userId] ?? 0}
            myAnswer={myAnswer}
            answeredCount={answeredCount}
            totalPlayers={Math.max(1, onlineCount || players.length)}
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
    </div>
  );
}
