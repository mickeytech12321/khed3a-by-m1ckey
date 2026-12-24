"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { Riddle } from "@/data/riddles";
import {
  createInitialRoomState,
  legacyCategoryFor,
  normalizeCategories,
  normalizeChatText,
  type GamePhase,
  type PlayerAnswer,
  type PresencePlayer,
  type RoomSettings,
  type RoomState,
} from "@/lib/game";
import { translate, useLang } from "@/lib/i18n";
import { mapRoomError } from "@/lib/rooms";
import { getSupabaseClient, isSupabaseConfigured } from "@/lib/supabase";
import { getKhed3aWorkerWsUrl } from "@/lib/cf/transport";
import { getDeviceId } from "@/lib/guest-session";
export type ConnectionStatus =
  | "unconfigured"
  | "connecting"
  | "connected"
  | "error";

export interface LeaderboardEntry {
  id: string;
  name: string;
  avatarSeed: string | null;
  score: number;
  isOnline: boolean;
  isHost: boolean;
  isMe: boolean;
  rank: number;
}

/**
 * نقل غرف خدعة عبر Cloudflare Durable Objects: نفس واجهة useGameRoom
 * بالظبط، لكن الحالة تأتي كاملة من الخادم عبر WebSocket (لقطات مخصصة
 * لكل لاعب) والمؤقتات والنقاط والأسئلة كلها على الخادم.
 */

interface CfMember {
  userId: string;
  displayName: string;
  role: "host" | "guest";
  connectionStatus: string;
  joinedAt: number;
  avatarSeed: string;
  isGuest?: boolean;
}

export interface ChatMessage {
  id: string;
  userId: string;
  name: string;
  text: string;
  at: number;
}

interface CfSnapshot {
  type: "room-state";
  version: number;
  serverNow: number;
  code: string;
  hostId: string;
  phase: GamePhase;
  settings: RoomSettings;
  members: CfMember[];
  scores: Record<string, number>;
  playerNames: Record<string, string>;
  lifelineUsedBy: string[];
  bankVersion: string | null;
  bankStale: boolean;
  match: {
    matchId: string;
    currentRound: number;
    totalRounds: number;
    phaseStartedAt: number;
    phaseEndsAt: number;
    phaseDurationMs: number;
    phaseToken: number;
    riddle: {
      id: string;
      category: string;
      question: string;
      options: string[];
      hard: boolean;
      correctIndex?: number;
      explanation?: string;
    } | null;
    myAnswer: PlayerAnswer | null;
    answeredIds: string[];
    revealedAnswers: Record<string, PlayerAnswer> | null;
    myEliminatedOptionIndices: number[];
  } | null;
}

interface UseCfGameRoomOptions {
  roomId: string;
  roomCode: string;
  userId: string;
  displayName: string;
  /** Guest QR join: signed guest token instead of a Supabase session. */
  guestToken?: string | null;
}

/** Dedicated end screens: kicked (rejoin allowed), full, ended. */
export type RoomEndState = "kicked" | "full" | "ended";

const FATAL_ERRORS = new Set([
  "room-not-found",
  "room-full",
  "room-expired",
  "room-closed",
  "unauthorized",
  "account-required",
  "not-member",
  "kicked",
]);

export function useCfGameRoom({
  roomCode,
  userId,
  displayName,
  guestToken,
}: UseCfGameRoomOptions) {
  const { lang } = useLang();
  const langRef = useRef(lang);
  langRef.current = lang;

  const [connectionStatus, setConnectionStatus] = useState<ConnectionStatus>(
    isSupabaseConfigured || guestToken ? "connecting" : "unconfigured"
  );
  const [snapshot, setSnapshot] = useState<CfSnapshot | null>(null);
  const [remainingMs, setRemainingMs] = useState(0);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [roomClosed, setRoomClosed] = useState(false);
  const [endState, setEndState] = useState<RoomEndState | null>(null);
  const [optimisticAnswer, setOptimisticAnswer] = useState<{
    round: number;
    answer: PlayerAnswer;
  } | null>(null);
  const [lifelineOptimisticRound, setLifelineOptimisticRound] = useState<
    number | null
  >(null);
  // شات الجلسة بس: بييجي لايف ومش بيتسجل في أي حتة
  const [chatMessages, setChatMessages] = useState<ChatMessage[]>([]);

  const wsRef = useRef<WebSocket | null>(null);
  const mountedRef = useRef(true);
  const leftRef = useRef(false);
  const fatalRef = useRef(false);
  const hasSnapshotRef = useRef(false);
  const failureCountRef = useRef(0);
  const reconnectTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const pingTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const clockOffsetRef = useRef(0);
  const snapshotRef = useRef<CfSnapshot | null>(null);
  const userIdRef = useRef(userId);
  const displayNameRef = useRef(displayName);
  userIdRef.current = userId;
  displayNameRef.current = displayName;

  const send = useCallback((msg: Record<string, unknown>) => {
    const ws = wsRef.current;
    if (ws && ws.readyState === WebSocket.OPEN) {
      ws.send(JSON.stringify(msg));
    }
  }, []);

  const guestTokenRef = useRef(guestToken);
  guestTokenRef.current = guestToken;

  const connect = useCallback(() => {
    if (!mountedRef.current || leftRef.current || fatalRef.current) return;
    void (async () => {
      // Guest seat restore: guestToken + seat only — invite expiry or
      // revoke never affects a guest already inside.
      let token: string | null = null;
      if (!guestTokenRef.current) {
        const client = getSupabaseClient();
        if (!client) {
          setConnectionStatus("unconfigured");
          return;
        }
        const { data } = await client.auth.getSession();
        token = data.session?.access_token ?? null;
        if (!token) {
          setErrorMessage(mapRoomError(new Error("Account required"), langRef.current));
          return;
        }
      }
      if (!mountedRef.current || leftRef.current || fatalRef.current) return;

      const ws = new WebSocket(getKhed3aWorkerWsUrl(roomCode));
      wsRef.current = ws;

      ws.onopen = () => {
        ws.send(
          JSON.stringify(
            guestTokenRef.current
              ? {
                  type: "join",
                  guestToken: guestTokenRef.current,
                  displayName: displayNameRef.current,
                }
              : {
                  type: "join",
                  token,
                  displayName: displayNameRef.current,
                  bankOrigin: window.location.origin,
                  deviceId: getDeviceId(),
                }
          )
        );
        if (pingTimerRef.current) clearInterval(pingTimerRef.current);
        pingTimerRef.current = setInterval(() => {
          if (ws.readyState === WebSocket.OPEN) {
            ws.send(JSON.stringify({ type: "ping" }));
          }
        }, 20_000);
      };

      ws.onmessage = (ev) => {
        if (!mountedRef.current || leftRef.current) return;
        let msg: Record<string, unknown>;
        try {
          msg = JSON.parse(String(ev.data)) as Record<string, unknown>;
        } catch {
          return;
        }
        if (msg.type === "room-state") {
          const snap = msg as unknown as CfSnapshot;
          clockOffsetRef.current = snap.serverNow - Date.now();
          snapshotRef.current = snap;
          hasSnapshotRef.current = true;
          failureCountRef.current = 0;
          setSnapshot(snap);
          setConnectionStatus("connected");
          setOptimisticAnswer((prev) =>
            prev && snap.match && prev.round === snap.match.currentRound && !snap.match.myAnswer
              ? prev
              : null
          );
          if (snap.phase === "lobby") setLifelineOptimisticRound(null);
        } else if (msg.type === "chat-message") {
          const message = msg.message as ChatMessage | undefined;
          if (
            message &&
            typeof message.id === "string" &&
            typeof message.text === "string"
          ) {
            setChatMessages((prev) =>
              prev.some((m) => m.id === message.id)
                ? prev
                : [...prev, message].slice(-100)
            );
          }
        } else if (msg.type === "error") {
          const code = typeof msg.code === "string" ? msg.code : "";
          const message = typeof msg.message === "string" ? msg.message : "";
          if (FATAL_ERRORS.has(code)) {
            fatalRef.current = true;
            if (code === "kicked") setEndState("kicked");
            else if (code === "room-full") setEndState("full");
            else if (
              code === "room-closed" ||
              code === "room-expired" ||
              code === "room-not-found"
            )
              setEndState("ended");
            if (
              hasSnapshotRef.current ||
              code === "room-closed" ||
              code === "room-expired" ||
              code === "kicked" ||
              code === "room-full"
            ) {
              setRoomClosed(true);
            }
            setErrorMessage(mapRoomError(new Error(code || message), langRef.current));
          } else {
            setErrorMessage(mapRoomError(new Error(code || message), langRef.current));
            setLifelineOptimisticRound(null);
            setOptimisticAnswer(null);
          }
        } else if (msg.type === "room-closed") {
          fatalRef.current = true;
          setEndState((prev) => prev ?? "ended");
          setRoomClosed(true);
        }
      };

      ws.onclose = () => {
        if (pingTimerRef.current) {
          clearInterval(pingTimerRef.current);
          pingTimerRef.current = null;
        }
        if (!mountedRef.current || leftRef.current || fatalRef.current) return;
        failureCountRef.current += 1;
        if (failureCountRef.current >= 3 && !hasSnapshotRef.current) {
          setConnectionStatus("error");
        } else {
          setConnectionStatus("connecting");
        }
        const delay = Math.min(10_000, 1000 * 2 ** Math.min(failureCountRef.current, 3));
        reconnectTimerRef.current = setTimeout(connect, delay);
      };

      ws.onerror = () => {
        try {
          ws.close();
        } catch {
          // إعادة الاتصال في onclose
        }
      };
    })();
  }, [roomCode]);

  useEffect(() => {
    mountedRef.current = true;
    leftRef.current = false;
    fatalRef.current = false;
    connect();
    return () => {
      mountedRef.current = false;
      if (reconnectTimerRef.current) clearTimeout(reconnectTimerRef.current);
      if (pingTimerRef.current) clearInterval(pingTimerRef.current);
      try {
        wsRef.current?.close();
      } catch {
        // تجاهل
      }
    };
  }, [connect]);

  // تجديد التوكن أثناء الاتصال (الضيف مالوش دورة تجديد)
  useEffect(() => {
    if (guestToken) return;
    const client = getSupabaseClient();
    if (!client) return;
    const { data } = client.auth.onAuthStateChange((event, session) => {
      if (event === "TOKEN_REFRESHED" && session?.access_token) {
        send({ type: "reauth", token: session.access_token });
      }
    });
    return () => data.subscription.unsubscribe();
  }, [send, guestToken]);

  // عدّاد المرحلة من نهاية الخادم
  useEffect(() => {
    const m = snapshot?.match;
    if (!m || (snapshot.phase !== "playing" && snapshot.phase !== "reveal")) {
      setRemainingMs(0);
      return;
    }
    const tick = () => {
      const serverNow = Date.now() + clockOffsetRef.current;
      setRemainingMs(Math.max(0, m.phaseEndsAt - serverNow));
    };
    tick();
    const interval = setInterval(tick, 100);
    return () => clearInterval(interval);
  }, [snapshot]);

  // -------------------------------------------------------------------------
  // إجراءات
  // -------------------------------------------------------------------------

  const isHost = snapshot !== null && snapshot.hostId === userId;

  const updateSettings = useCallback(
    (partial: Partial<RoomSettings>) => {
      if (snapshotRef.current?.hostId !== userIdRef.current) return;
      setErrorMessage(null);
      // ابعت الشكلين: categories[] للخادم الجديد وcategory لخادم أقدم.
      const settings = partial.categories
        ? {
            ...partial,
            categories: normalizeCategories(partial.categories),
            category: legacyCategoryFor(partial.categories),
          }
        : partial;
      send({ type: "update-settings", settings });
    },
    [send]
  );

  const startGame = useCallback(() => {
    if (snapshotRef.current?.hostId !== userIdRef.current) return;
    setErrorMessage(null);
    setLifelineOptimisticRound(null);
    send({ type: "start-game" });
  }, [send]);

  const playAgain = useCallback(() => {
    if (snapshotRef.current?.hostId !== userIdRef.current) return;
    setErrorMessage(null);
    setLifelineOptimisticRound(null);
    send({ type: "play-again" });
  }, [send]);

  const submitAnswer = useCallback(
    (optionIndex: number) => {
      const snap = snapshotRef.current;
      if (!snap?.match || snap.phase !== "playing") return;
      if (snap.match.myAnswer) return;
      const round = snap.match.currentRound;
      const serverNow = Date.now() + clockOffsetRef.current;
      const elapsedMs = Math.max(
        0,
        Math.min(snap.match.phaseDurationMs, serverNow - snap.match.phaseStartedAt)
      );
      setErrorMessage(null);
      setOptimisticAnswer({
        round,
        answer: {
          optionIndex,
          elapsedMs,
          pointsEarned: 0,
          isCorrect: false,
          pendingScore: true,
        },
      });
      send({ type: "submit-answer", roundIndex: round, optionIndex });
    },
    [send]
  );

  const useLifeline = useCallback(() => {
    const snap = snapshotRef.current;
    if (!snap?.match || snap.phase !== "playing") return;
    if (snap.match.myAnswer) return;
    if (snap.lifelineUsedBy.includes(userIdRef.current)) return;
    setErrorMessage(null);
    setLifelineOptimisticRound(snap.match.currentRound);
    send({ type: "use-lifeline", roundIndex: snap.match.currentRound });
  }, [send]);

  const sendChat = useCallback(
    (text: string) => {
      const clean = normalizeChatText(text);
      if (!clean) return;
      send({ type: "chat", text: clean });
    },
    [send]
  );

  /** Host kick: removal only, no ban — they can rejoin normally. */
  const kickPlayer = useCallback(
    (targetUserId: string) => {
      if (snapshotRef.current?.hostId !== userIdRef.current) return;
      if (targetUserId === userIdRef.current) return;
      send({ type: "kick", userId: targetUserId });
    },
    [send]
  );

  const leaveRoom = useCallback(async (): Promise<void> => {
    leftRef.current = true;
    send({ type: "leave" });
    try {
      wsRef.current?.close();
    } catch {
      // المغادرة أفضل جهد
    }
  }, [send]);

  // -------------------------------------------------------------------------
  // قيم مشتقة للواجهة (نفس شكل useGameRoom)
  // -------------------------------------------------------------------------

  const roomState = useMemo<RoomState>(() => {
    const base = createInitialRoomState(roomCode, snapshot?.hostId ?? null);
    if (!snapshot) return base;
    const m = snapshot.match;
    const riddleIds = m
      ? Array.from({ length: m.totalRounds }, (_, i) =>
          i === m.currentRound ? (m.riddle?.id ?? "") : ""
        )
      : [];
    const roundAnswers: Record<string, PlayerAnswer> = {};
    if (m?.revealedAnswers) {
      for (const [id, a] of Object.entries(m.revealedAnswers)) {
        roundAnswers[id] = a;
      }
    } else if (m?.myAnswer) {
      roundAnswers[userId] = m.myAnswer;
    } else if (optimisticAnswer && m && optimisticAnswer.round === m.currentRound) {
      roundAnswers[userId] = optimisticAnswer.answer;
    }
    return {
      roomCode: snapshot.code,
      hostId: snapshot.hostId,
      phase: snapshot.phase,
      settings: {
        ...snapshot.settings,
        // خادم أقدم بيبعت category مفردة بس؛ حوّلها لاختيار متعدد.
        categories: normalizeCategories(
          snapshot.settings.categories ?? snapshot.settings.category
        ),
      },
      riddleIds,
      currentRound: m?.currentRound ?? 0,
      phaseDurationMs: m?.phaseDurationMs ?? 0,
      phaseToken: m?.phaseToken ?? 0,
      roundAnswers,
      scores: snapshot.scores,
      playerNames: snapshot.playerNames,
      lifelineUsedBy: snapshot.lifelineUsedBy,
    };
  }, [snapshot, roomCode, userId, optimisticAnswer]);

  const players = useMemo<PresencePlayer[]>(() => {
    if (!snapshot) return [];
    return snapshot.members
      .map((member) => ({
        id: member.userId,
        name: member.displayName,
        joinedAt: member.joinedAt,
        prefersHost: member.role === "host",
        isOnline: member.connectionStatus === "online",
        avatarSeed: member.avatarSeed || null,
        isGuest: member.isGuest === true,
      }))
      .sort((a, b) => a.joinedAt - b.joinedAt || a.id.localeCompare(b.id));
  }, [snapshot]);

  const currentRiddle = useMemo<Riddle | null>(() => {
    const r = snapshot?.match?.riddle;
    if (!r) return null;
    return {
      id: r.id,
      category: r.category as Riddle["category"],
      question: r.question,
      options: r.options,
      correctIndex: typeof r.correctIndex === "number" ? r.correctIndex : -1,
      explanation: r.explanation ?? "",
      hard: r.hard,
    };
  }, [snapshot]);

  // النوع مطابق لاستنتاج useGameRoom (قد يكون null فعلياً وقت التشغيل)
  const myAnswer: PlayerAnswer = (snapshot?.match?.myAnswer ??
    (optimisticAnswer &&
    snapshot?.match &&
    optimisticAnswer.round === snapshot.match.currentRound
      ? optimisticAnswer.answer
      : null)) as PlayerAnswer;

  const answeredCount = useMemo(() => {
    if (!snapshot?.match) return 0;
    const answered = new Set(snapshot.match.answeredIds);
    if (optimisticAnswer && optimisticAnswer.round === snapshot.match.currentRound) {
      answered.add(userId);
    }
    return players.filter((p) => p.isOnline && answered.has(p.id)).length;
  }, [snapshot, players, optimisticAnswer, userId]);

  const answeredPlayerIds = useMemo<string[]>(() => {
    if (!snapshot?.match) return [];
    const answered = new Set(snapshot.match.answeredIds);
    if (
      optimisticAnswer &&
      optimisticAnswer.round === snapshot.match.currentRound
    ) {
      answered.add(userId);
    }
    return [...answered];
  }, [snapshot, optimisticAnswer, userId]);

  const hasUsedLifeline =
    (snapshot?.lifelineUsedBy.includes(userId) ?? false) ||
    lifelineOptimisticRound !== null;

  const eliminatedOptionIndices =
    snapshot?.match?.myEliminatedOptionIndices ?? [];

  const leaderboard = useMemo<LeaderboardEntry[]>(() => {
    if (!snapshot) return [];
    const memberById = new Map(snapshot.members.map((m) => [m.userId, m]));
    const onlineIds = new Set(
      players.filter((p) => p.isOnline).map((p) => p.id)
    );
    const allIds = new Set<string>([
      ...Object.keys(snapshot.scores),
      ...snapshot.members.map((m) => m.userId),
    ]);
    const entries = Array.from(allIds).map((id) => ({
      id,
      name:
        memberById.get(id)?.displayName ??
        snapshot.playerNames[id] ??
        translate(lang, "common.playerFallback"),
      avatarSeed: memberById.get(id)?.avatarSeed || null,
      score: snapshot.scores[id] ?? 0,
      isOnline: onlineIds.has(id),
      isHost: id === snapshot.hostId,
      isMe: id === userId,
      rank: 1,
    }));
    entries.sort((a, b) => {
      if (b.score !== a.score) return b.score - a.score;
      return a.name.localeCompare(b.name, lang);
    });
    return entries.map((entry, idx) => ({
      ...entry,
      rank:
        idx === 0 || entry.score < entries[idx - 1].score
          ? idx + 1
          : entries[idx - 1].rank,
    }));
  }, [snapshot, players, userId, lang]);

  return {
    connectionStatus,
    errorMessage,
    players,
    roomState,
    effectiveHostId: snapshot?.hostId ?? null,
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
    endState,
    updateSettings,
    startGame,
    playAgain,
    submitAnswer,
    useLifeline,
    sendChat,
    kickPlayer,
    leaveRoom,
  };
}
