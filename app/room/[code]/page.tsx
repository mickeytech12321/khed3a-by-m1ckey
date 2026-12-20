"use client";

import { useEffect, useState, type FormEvent } from "react";
import { useParams, useRouter } from "next/navigation";
import { ArrowLeft, Loader2, User } from "lucide-react";
import { GameScreen } from "@/components/GameScreen";
import { LeaderboardScreen } from "@/components/LeaderboardScreen";
import { LobbyScreen } from "@/components/LobbyScreen";
import { Logo } from "@/components/ui/Logo";
import { Toast } from "@/components/ui/Toast";
import { useGameRoom } from "@/hooks/useGameRoom";
import { normalizeRoomCode } from "@/lib/game";
import {
  getOrCreatePlayerId,
  getStoredNickname,
  isRoomMarkedAsHost,
  saveNickname,
} from "@/lib/player-storage";

export default function RoomPage() {
  const params = useParams<{ code: string }>();
  const router = useRouter();
  const roomCode = normalizeRoomCode(params?.code ?? "");

  const [ready, setReady] = useState(false);
  const [playerId, setPlayerId] = useState<string | null>(null);
  const [playerName, setPlayerName] = useState("");
  const [prefersHost, setPrefersHost] = useState(false);

  // نموذج سريع لكتابة الاسم في حال فتح اللاعب رابط الغرفة مباشرةً
  const [nicknameInput, setNicknameInput] = useState("");
  const [nicknameError, setNicknameError] = useState<string | null>(null);

  useEffect(() => {
    const id = getOrCreatePlayerId();
    const savedName = getStoredNickname();
    setPlayerId(id);
    setPlayerName(savedName);
    setNicknameInput(savedName);
    setPrefersHost(roomCode ? isRoomMarkedAsHost(roomCode) : false);
    setReady(true);
  }, [roomCode]);

  const handleLeave = () => {
    router.push("/");
  };

  const handleSetNickname = (e: FormEvent) => {
    e.preventDefault();
    const trimmed = nicknameInput.trim();
    if (trimmed.length < 2) {
      setNicknameError("اكتب اسماً من حرفين على الأقل للدخول للغرفة.");
      return;
    }
    if (trimmed.length > 20) {
      setNicknameError("الحد الأقصى للاسم هو 20 حرفاً.");
      return;
    }
    saveNickname(trimmed);
    setPlayerName(trimmed);
    setNicknameError(null);
  };

  if (!ready) {
    return (
      <div className="flex flex-1 items-center justify-center">
        <Loader2 className="h-8 w-8 animate-spin text-violet-400" />
      </div>
    );
  }

  if (!roomCode || roomCode.length < 4) {
    return (
      <div className="flex flex-1 flex-col items-center justify-center gap-5 text-center">
        <Logo size="sm" />
        <Toast
          variant="error"
          message="كود الغرفة غير صالح. ارجع للصفحة الرئيسية وأنشئ غرفة جديدة أو أدخل كوداً صحيحاً."
        />
        <button
          type="button"
          onClick={handleLeave}
          className="cursor-pointer rounded-2xl bg-violet-600 px-6 py-3 text-sm font-bold text-white transition hover:bg-violet-500"
        >
          العودة للرئيسية
        </button>
      </div>
    );
  }

  if (!playerName.trim()) {
    return (
      <div className="flex flex-1 flex-col items-center justify-center gap-6">
        <Logo size="sm" />
        <form
          onSubmit={handleSetNickname}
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
              value={nicknameInput}
              onChange={(e) => {
                setNicknameInput(e.target.value);
                if (nicknameError) setNicknameError(null);
              }}
              placeholder="مثال: عمر"
              className="w-full rounded-2xl border border-white/10 bg-[#0c1020] px-4 py-3 text-base font-semibold text-white placeholder:text-slate-500 focus:border-violet-500 focus:outline-none focus:ring-2 focus:ring-violet-500/30"
            />
          </div>

          {nicknameError && <Toast variant="error" message={nicknameError} />}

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

  return (
    <ActiveRoom
      roomCode={roomCode}
      playerId={playerId}
      playerName={playerName}
      prefersHost={prefersHost}
      onLeave={handleLeave}
    />
  );
}

function ActiveRoom({
  roomCode,
  playerId,
  playerName,
  prefersHost,
  onLeave,
}: {
  roomCode: string;
  playerId: string | null;
  playerName: string;
  prefersHost: boolean;
  onLeave: () => void;
}) {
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
    updateSettings,
    startGame,
    playAgain,
    submitAnswer,
    useLifeline,
  } = useGameRoom({
    roomCode,
    playerId,
    playerName,
    prefersHost,
  });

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
            onClick={onLeave}
            className="w-full cursor-pointer rounded-2xl border border-white/10 bg-white/5 py-3 text-sm font-bold text-white transition hover:bg-white/10"
          >
            العودة للصفحة الرئيسية
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="flex flex-1 flex-col gap-4">
      {errorMessage && <Toast variant="error" message={errorMessage} />}

      {roomState.phase === "lobby" && (
        <LobbyScreen
          roomCode={roomCode}
          connectionStatus={connectionStatus}
          players={players}
          effectiveHostId={effectiveHostId}
          playerId={playerId}
          isHost={isHost}
          settings={roomState.settings}
          onUpdateSettings={updateSettings}
          onStartGame={startGame}
          onLeave={onLeave}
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
            myScore={playerId ? roomState.scores[playerId] ?? 0 : 0}
            myAnswer={myAnswer}
            answeredCount={answeredCount}
            totalPlayers={Math.max(1, players.length)}
            hasUsedLifeline={hasUsedLifeline}
            eliminatedOptionIndices={eliminatedOptionIndices}
            onSubmitAnswer={submitAnswer}
            onUseLifeline={useLifeline}
          />
        )}

      {roomState.phase === "leaderboard" && (
        <LeaderboardScreen
          roomCode={roomCode}
          entries={leaderboard}
          isHost={isHost}
          onPlayAgain={playAgain}
          onLeave={onLeave}
        />
      )}
    </div>
  );
}
