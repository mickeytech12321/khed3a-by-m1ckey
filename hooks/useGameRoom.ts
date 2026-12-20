"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  QUESTION_DURATION_MS,
  REVEAL_DURATION_MS,
  calculatePoints,
  createInitialRoomState,
  getFilteredRiddles,
  getRiddleById,
  pickTwoWrongOptionIndices,
  resolveHostId,
  shuffleArray,
  type PlayerAnswer,
  type PlayerAnswerPayload,
  type PresencePlayer,
  type RoomSettings,
  type RoomState,
  type StateSyncPayload,
  type SyncRequestPayload,
  type UseLifelinePayload,
} from "@/lib/game";
import {
  getRoomChannelName,
  getSupabaseClient,
  isSupabaseConfigured,
} from "@/lib/supabase";
import type { RealtimeChannel } from "@supabase/supabase-js";

export type ConnectionStatus =
  | "unconfigured"
  | "connecting"
  | "connected"
  | "error";

interface UseGameRoomOptions {
  roomCode: string;
  playerId: string | null;
  playerName: string;
  prefersHost: boolean;
}

export interface LeaderboardEntry {
  id: string;
  name: string;
  score: number;
  isOnline: boolean;
  isHost: boolean;
  isMe: boolean;
  rank: number;
}

export function useGameRoom({
  roomCode,
  playerId,
  playerName,
  prefersHost,
}: UseGameRoomOptions) {
  const [connectionStatus, setConnectionStatus] = useState<ConnectionStatus>(
    isSupabaseConfigured ? "connecting" : "unconfigured"
  );
  const [players, setPlayers] = useState<PresencePlayer[]>([]);
  const [roomState, setRoomState] = useState<RoomState>(() =>
    createInitialRoomState(roomCode, null)
  );
  const [remainingMs, setRemainingMs] = useState<number>(0);
  const [lifelineRoundIndex, setLifelineRoundIndex] = useState<number | null>(
    null
  );
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const channelRef = useRef<RealtimeChannel | null>(null);
  const roomStateRef = useRef<RoomState>(roomState);
  const playersRef = useRef<PresencePlayer[]>(players);
  const playerIdRef = useRef<string | null>(playerId);
  const playerNameRef = useRef<string>(playerName);
  const phaseStartedAtRef = useRef<number>(Date.now());
  const hostIdRef = useRef<string | null>(null);
  const earlyRevealTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(
    null
  );
  const phaseTimerTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(
    null
  );
  const lastPhaseTokenRef = useRef<number>(-1);

  roomStateRef.current = roomState;
  playersRef.current = players;
  playerIdRef.current = playerId;
  playerNameRef.current = playerName;

  const effectiveHostId = useMemo(
    () => resolveHostId(players, roomState.hostId),
    [players, roomState.hostId]
  );

  hostIdRef.current = effectiveHostId;

  const isHost = Boolean(playerId && effectiveHostId === playerId);

  const currentRiddle = useMemo(
    () => getRiddleById(roomState.riddleIds[roomState.currentRound]),
    [roomState.riddleIds, roomState.currentRound]
  );

  const clearHostTimers = useCallback(() => {
    if (earlyRevealTimeoutRef.current) {
      clearTimeout(earlyRevealTimeoutRef.current);
      earlyRevealTimeoutRef.current = null;
    }
    if (phaseTimerTimeoutRef.current) {
      clearTimeout(phaseTimerTimeoutRef.current);
      phaseTimerTimeoutRef.current = null;
    }
  }, []);

  const broadcastState = useCallback((nextState: RoomState) => {
    const channel = channelRef.current;
    if (!channel) return;

    void channel.send({
      type: "broadcast",
      event: "state_sync",
      payload: { state: nextState } satisfies StateSyncPayload,
    });
  }, []);

  const commitAndBroadcast = useCallback(
    (nextState: RoomState) => {
      roomStateRef.current = nextState;
      setRoomState(nextState);
      broadcastState(nextState);
    },
    [broadcastState]
  );

  const revealCurrentRound = useCallback(() => {
    const current = roomStateRef.current;
    if (current.phase !== "playing") return;

    const nextState: RoomState = {
      ...current,
      hostId: hostIdRef.current ?? current.hostId,
      phase: "reveal",
      phaseDurationMs: REVEAL_DURATION_MS,
      phaseToken: current.phaseToken + 1,
    };
    commitAndBroadcast(nextState);
  }, [commitAndBroadcast]);

  const advanceAfterReveal = useCallback(() => {
    const current = roomStateRef.current;
    if (current.phase !== "reveal") return;

    const nextRound = current.currentRound + 1;
    if (nextRound >= current.riddleIds.length) {
      const nextState: RoomState = {
        ...current,
        hostId: hostIdRef.current ?? current.hostId,
        phase: "leaderboard",
        phaseDurationMs: 0,
        phaseToken: current.phaseToken + 1,
      };
      commitAndBroadcast(nextState);
      return;
    }

    const nextState: RoomState = {
      ...current,
      hostId: hostIdRef.current ?? current.hostId,
      phase: "playing",
      currentRound: nextRound,
      roundAnswers: {},
      phaseDurationMs: QUESTION_DURATION_MS,
      phaseToken: current.phaseToken + 1,
    };
    commitAndBroadcast(nextState);
  }, [commitAndBroadcast]);

  const applyAnswerAsHost = useCallback(
    (payload: PlayerAnswerPayload) => {
      const current = roomStateRef.current;
      if (current.phase !== "playing") return;
      if (payload.roundIndex !== current.currentRound) return;
      if (current.roundAnswers[payload.playerId]) return;

      const riddle = getRiddleById(current.riddleIds[current.currentRound]);
      if (!riddle) return;

      const clampedElapsed = Math.max(
        0,
        Math.min(QUESTION_DURATION_MS, payload.elapsedMs)
      );
      const isCorrect = payload.optionIndex === riddle.correctIndex;
      const pointsEarned = calculatePoints(isCorrect, clampedElapsed);

      const answer: PlayerAnswer = {
        optionIndex: payload.optionIndex,
        elapsedMs: clampedElapsed,
        pointsEarned,
        isCorrect,
      };

      const nextRoundAnswers: Record<string, PlayerAnswer> = {
        ...current.roundAnswers,
        [payload.playerId]: answer,
      };

      const nextScores: Record<string, number> = {
        ...current.scores,
        [payload.playerId]: (current.scores[payload.playerId] ?? 0) + pointsEarned,
      };

      const nextPlayerNames: Record<string, string> = {
        ...current.playerNames,
        [payload.playerId]: payload.playerName,
      };

      const nextState: RoomState = {
        ...current,
        hostId: hostIdRef.current ?? current.hostId,
        roundAnswers: nextRoundAnswers,
        scores: nextScores,
        playerNames: nextPlayerNames,
      };

      commitAndBroadcast(nextState);

      // إذا أجاب كل اللاعبين المتصلين، ننتقل لعرض الإجابة والشرح مباشرة
      const activePlayers = playersRef.current;
      const everyoneAnswered =
        activePlayers.length > 0 &&
        activePlayers.every((p) => Boolean(nextRoundAnswers[p.id]));

      if (everyoneAnswered && !earlyRevealTimeoutRef.current) {
        const expectedToken = current.phaseToken;
        earlyRevealTimeoutRef.current = setTimeout(() => {
          earlyRevealTimeoutRef.current = null;
          if (
            roomStateRef.current.phase === "playing" &&
            roomStateRef.current.phaseToken === expectedToken
          ) {
            revealCurrentRound();
          }
        }, 350);
      }
    },
    [commitAndBroadcast, revealCurrentRound]
  );

  const applyLifelineAsHost = useCallback(
    (payload: UseLifelinePayload) => {
      const current = roomStateRef.current;
      if (current.phase !== "playing") return;
      if (payload.roundIndex !== current.currentRound) return;
      if (current.lifelineUsedBy.includes(payload.playerId)) return;

      const nextState: RoomState = {
        ...current,
        hostId: hostIdRef.current ?? current.hostId,
        lifelineUsedBy: [...current.lifelineUsedBy, payload.playerId],
      };

      commitAndBroadcast(nextState);
    },
    [commitAndBroadcast]
  );

  // ربط قناة Supabase Realtime (Presence + Broadcast)
  useEffect(() => {
    if (!playerId || !playerName.trim()) return;

    const client = getSupabaseClient();
    if (!client) {
      setConnectionStatus("unconfigured");
      return;
    }

    let cancelled = false;
    setConnectionStatus("connecting");
    setErrorMessage(null);

    const channelName = getRoomChannelName(roomCode);
    const channel = client.channel(channelName, {
      config: {
        presence: {
          key: playerId,
        },
        broadcast: {
          self: false,
        },
      },
    });

    channelRef.current = channel;

    const syncPresenceList = () => {
      if (cancelled) return;
      const state = channel.presenceState<PresencePlayer>();
      const unique = new Map<string, PresencePlayer>();

      Object.values(state).forEach((entries) => {
        entries.forEach((entry) => {
          if (!entry?.id || !entry?.name) return;
          const existing = unique.get(entry.id);
          if (!existing || entry.joinedAt < existing.joinedAt) {
            unique.set(entry.id, entry);
          }
        });
      });

      const list = Array.from(unique.values()).sort((a, b) => {
        if (a.joinedAt !== b.joinedAt) return a.joinedAt - b.joinedAt;
        return a.id.localeCompare(b.id);
      });

      setPlayers(list);
      playersRef.current = list;

      const resolved = resolveHostId(list, roomStateRef.current.hostId);
      hostIdRef.current = resolved;

      if (resolved && roomStateRef.current.hostId !== resolved) {
        const namesMerged: Record<string, string> = {
          ...roomStateRef.current.playerNames,
        };
        list.forEach((p) => {
          namesMerged[p.id] = p.name;
        });

        setRoomState((prev) => ({
          ...prev,
          hostId: resolved,
          playerNames: namesMerged,
        }));
      }
    };

    channel
      .on("presence", { event: "sync" }, syncPresenceList)
      .on("presence", { event: "join" }, syncPresenceList)
      .on("presence", { event: "leave" }, syncPresenceList)
      .on("broadcast", { event: "sync_request" }, (msg) => {
        if (cancelled) return;
        const payload = msg.payload as SyncRequestPayload | undefined;
        if (!payload || payload.fromId === playerIdRef.current) return;

        // الـ Host فقط يرد بالحالة الكاملة للغرفة
        if (hostIdRef.current === playerIdRef.current) {
          broadcastState({
            ...roomStateRef.current,
            hostId: hostIdRef.current,
          });
        }
      })
      .on("broadcast", { event: "state_sync" }, (msg) => {
        if (cancelled) return;
        const payload = msg.payload as StateSyncPayload | undefined;
        if (!payload?.state) return;

        const incoming = payload.state;
        roomStateRef.current = incoming;
        setRoomState(incoming);

        if (
          incoming.lifelineUsedBy.length === 0 &&
          (incoming.phase === "lobby" || incoming.currentRound === 0)
        ) {
          setLifelineRoundIndex(null);
        }
      })
      .on("broadcast", { event: "player_answer" }, (msg) => {
        if (cancelled) return;
        const payload = msg.payload as PlayerAnswerPayload | undefined;
        if (!payload) return;

        if (hostIdRef.current === playerIdRef.current) {
          applyAnswerAsHost(payload);
        }
      })
      .on("broadcast", { event: "use_lifeline" }, (msg) => {
        if (cancelled) return;
        const payload = msg.payload as UseLifelinePayload | undefined;
        if (!payload) return;

        if (hostIdRef.current === playerIdRef.current) {
          applyLifelineAsHost(payload);
        }
      });

    channel.subscribe(async (status) => {
      if (cancelled) return;

      if (status === "SUBSCRIBED") {
        setConnectionStatus("connected");
        const trackPayload: PresencePlayer = {
          id: playerId,
          name: playerName.trim(),
          joinedAt: Date.now(),
          prefersHost,
        };

        try {
          await channel.track(trackPayload);
          // طلب الحالة الحالية في حال انضم اللاعب بعد إنشاء الغرفة
          await channel.send({
            type: "broadcast",
            event: "sync_request",
            payload: { fromId: playerId } satisfies SyncRequestPayload,
          });
        } catch {
          if (!cancelled) {
            setErrorMessage("تعذر مزامنة وجودك داخل الغرفة، حاول تحديث الصفحة.");
          }
        }
      } else if (status === "CHANNEL_ERROR" || status === "TIMED_OUT") {
        setConnectionStatus("error");
        setErrorMessage("حدث خطأ في الاتصال بالخادم. تأكد من إعدادات Supabase والإنترنت.");
      }
    });

    return () => {
      cancelled = true;
      clearHostTimers();
      channelRef.current = null;
      void client.removeChannel(channel);
    };
  }, [
    roomCode,
    playerId,
    playerName,
    prefersHost,
    applyAnswerAsHost,
    applyLifelineAsHost,
    broadcastState,
    clearHostTimers,
  ]);

  // ضبط ساعة المرحلة الحالية محلياً عند تغيّر phaseToken
  useEffect(() => {
    if (lastPhaseTokenRef.current === roomState.phaseToken) return;
    lastPhaseTokenRef.current = roomState.phaseToken;
    phaseStartedAtRef.current = Date.now();
    setRemainingMs(roomState.phaseDurationMs);
  }, [roomState.phaseToken, roomState.phaseDurationMs]);

  // عداد العرض السلس (كل 100 مللي ثانية)
  useEffect(() => {
    if (roomState.phase !== "playing" && roomState.phase !== "reveal") {
      setRemainingMs(0);
      return;
    }

    const duration = roomState.phaseDurationMs;
    const interval = setInterval(() => {
      const elapsed = Date.now() - phaseStartedAtRef.current;
      setRemainingMs(Math.max(0, duration - elapsed));
    }, 100);

    return () => clearInterval(interval);
  }, [roomState.phase, roomState.phaseToken, roomState.phaseDurationMs]);

  // مؤقت الانتقال التلقائي للـ Host فقط
  useEffect(() => {
    clearHostTimers();
    if (!isHost) return;

    if (roomState.phase === "playing" && roomState.phaseDurationMs > 0) {
      const elapsed = Date.now() - phaseStartedAtRef.current;
      const waitMs = Math.max(0, roomState.phaseDurationMs - elapsed);
      const token = roomState.phaseToken;

      phaseTimerTimeoutRef.current = setTimeout(() => {
        phaseTimerTimeoutRef.current = null;
        if (
          roomStateRef.current.phase === "playing" &&
          roomStateRef.current.phaseToken === token
        ) {
          revealCurrentRound();
        }
      }, waitMs);
    } else if (roomState.phase === "reveal" && roomState.phaseDurationMs > 0) {
      const elapsed = Date.now() - phaseStartedAtRef.current;
      const waitMs = Math.max(0, roomState.phaseDurationMs - elapsed);
      const token = roomState.phaseToken;

      phaseTimerTimeoutRef.current = setTimeout(() => {
        phaseTimerTimeoutRef.current = null;
        if (
          roomStateRef.current.phase === "reveal" &&
          roomStateRef.current.phaseToken === token
        ) {
          advanceAfterReveal();
        }
      }, waitMs);
    }

    return clearHostTimers;
  }, [
    isHost,
    roomState.phase,
    roomState.phaseToken,
    roomState.phaseDurationMs,
    revealCurrentRound,
    advanceAfterReveal,
    clearHostTimers,
  ]);

  // إجراءات الـ Host
  const updateSettings = useCallback(
    (partial: Partial<RoomSettings>) => {
      if (!isHost) return;
      const current = roomStateRef.current;
      const nextState: RoomState = {
        ...current,
        hostId: hostIdRef.current ?? current.hostId,
        settings: {
          ...current.settings,
          ...partial,
        },
      };
      commitAndBroadcast(nextState);
    },
    [isHost, commitAndBroadcast]
  );

  const startGame = useCallback(() => {
    if (!isHost) return;
    const current = roomStateRef.current;
    const available = getFilteredRiddles(current.settings.category);
    if (available.length === 0) return;

    const selectedRiddles = shuffleArray(available).slice(
      0,
      Math.min(current.settings.totalRounds, available.length)
    );

    const initialScores: Record<string, number> = {};
    const names: Record<string, string> = { ...current.playerNames };
    playersRef.current.forEach((p) => {
      initialScores[p.id] = 0;
      names[p.id] = p.name;
    });

    setLifelineRoundIndex(null);

    const nextState: RoomState = {
      ...current,
      hostId: hostIdRef.current ?? current.hostId,
      phase: "playing",
      riddleIds: selectedRiddles.map((r) => r.id),
      currentRound: 0,
      phaseDurationMs: QUESTION_DURATION_MS,
      phaseToken: current.phaseToken + 1,
      roundAnswers: {},
      scores: initialScores,
      playerNames: names,
      lifelineUsedBy: [],
    };

    commitAndBroadcast(nextState);
  }, [isHost, commitAndBroadcast]);

  const playAgain = useCallback(() => {
    if (!isHost) return;
    clearHostTimers();
    setLifelineRoundIndex(null);

    const current = roomStateRef.current;
    const nextState: RoomState = {
      ...current,
      hostId: hostIdRef.current ?? current.hostId,
      phase: "lobby",
      riddleIds: [],
      currentRound: 0,
      phaseDurationMs: 0,
      phaseToken: current.phaseToken + 1,
      roundAnswers: {},
      scores: {},
      lifelineUsedBy: [],
    };

    commitAndBroadcast(nextState);
  }, [isHost, clearHostTimers, commitAndBroadcast]);

  // إجراءات اللاعبين
  const submitAnswer = useCallback(
    (optionIndex: number) => {
      const myId = playerIdRef.current;
      const myName = playerNameRef.current;
      const current = roomStateRef.current;

      if (!myId || current.phase !== "playing") return;
      if (current.roundAnswers[myId]) return;

      const elapsedMs = Math.max(
        0,
        Math.min(QUESTION_DURATION_MS, Date.now() - phaseStartedAtRef.current)
      );

      const payload: PlayerAnswerPayload = {
        playerId: myId,
        playerName: myName,
        roundIndex: current.currentRound,
        optionIndex,
        elapsedMs,
      };

      if (hostIdRef.current === myId) {
        applyAnswerAsHost(payload);
        return;
      }

      // تحديث فوري متفائل لإحساس سريع على الموبايل
      const riddle = getRiddleById(current.riddleIds[current.currentRound]);
      if (riddle) {
        const isCorrect = optionIndex === riddle.correctIndex;
        const pointsEarned = calculatePoints(isCorrect, elapsedMs);
        setRoomState((prev) => {
          if (prev.roundAnswers[myId]) return prev;
          return {
            ...prev,
            roundAnswers: {
              ...prev.roundAnswers,
              [myId]: {
                optionIndex,
                elapsedMs,
                pointsEarned,
                isCorrect,
              },
            },
          };
        });
      }

      void channelRef.current?.send({
        type: "broadcast",
        event: "player_answer",
        payload,
      });
    },
    [applyAnswerAsHost]
  );

  const useLifeline = useCallback(() => {
    const myId = playerIdRef.current;
    const current = roomStateRef.current;

    if (!myId || current.phase !== "playing") return;
    if (current.roundAnswers[myId]) return;
    if (current.lifelineUsedBy.includes(myId) || lifelineRoundIndex !== null) {
      return;
    }

    setLifelineRoundIndex(current.currentRound);

    const payload: UseLifelinePayload = {
      playerId: myId,
      roundIndex: current.currentRound,
    };

    if (hostIdRef.current === myId) {
      applyLifelineAsHost(payload);
      return;
    }

    void channelRef.current?.send({
      type: "broadcast",
      event: "use_lifeline",
      payload,
    });
  }, [applyLifelineAsHost, lifelineRoundIndex]);

  const eliminatedOptionIndices = useMemo(() => {
    if (
      !playerId ||
      !currentRiddle ||
      lifelineRoundIndex !== roomState.currentRound
    ) {
      return [];
    }
    return pickTwoWrongOptionIndices(
      currentRiddle,
      `${playerId}:${currentRiddle.id}`
    );
  }, [playerId, currentRiddle, lifelineRoundIndex, roomState.currentRound]);

  const hasUsedLifeline = Boolean(
    playerId &&
      (roomState.lifelineUsedBy.includes(playerId) ||
        lifelineRoundIndex !== null)
  );

  const myAnswer = playerId ? roomState.roundAnswers[playerId] ?? null : null;

  const answeredCount = useMemo(() => {
    return players.filter((p) => Boolean(roomState.roundAnswers[p.id])).length;
  }, [players, roomState.roundAnswers]);

  const leaderboard = useMemo<LeaderboardEntry[]>(() => {
    const onlineIds = new Set(players.map((p) => p.id));
    const allIds = new Set<string>([
      ...Object.keys(roomState.scores),
      ...players.map((p) => p.id),
    ]);

    const entries = Array.from(allIds).map((id) => {
      const onlinePlayer = players.find((p) => p.id === id);
      return {
        id,
        name: onlinePlayer?.name ?? roomState.playerNames[id] ?? "لاعب",
        score: roomState.scores[id] ?? 0,
        isOnline: onlineIds.has(id),
        isHost: id === effectiveHostId,
        isMe: id === playerId,
        rank: 1,
      };
    });

    entries.sort((a, b) => {
      if (b.score !== a.score) return b.score - a.score;
      return a.name.localeCompare(b.name, "ar");
    });

    return entries.map((entry, idx) => ({
      ...entry,
      rank: idx === 0 || entry.score < entries[idx - 1].score
        ? idx + 1
        : entries[idx - 1].rank,
    }));
  }, [players, roomState.scores, roomState.playerNames, effectiveHostId, playerId]);

  return {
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
  };
}
