"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  QUESTION_DURATION_MS,
  REVEAL_DURATION_MS,
  calculatePoints,
  createInitialRoomState,
  getFilteredRiddles,
  getRiddleById,
  normalizeQuestionSeconds,
  pickTwoWrongOptionIndices,
  shuffleArray,
  type PlayerAnswer,
  type PresencePlayer,
  type RoomSettings,
  type RoomState,
} from "@/lib/game";
import { translate, useLang } from "@/lib/i18n";
import {
  heartbeat as heartbeatRpc,
  leaveRoom as leaveRoomRpc,
  mapRoomError,
  parseRoomState,
  pushState,
  readRoom,
  readRoomVersion,
  submitAnswer as submitAnswerRpc,
  useLifelineRpc,
  type RoomMember,
  type RoomSnapshot,
  type RoomVersionInfo,
} from "@/lib/rooms";
import {
  SUPABASE_ANON_KEY,
  SUPABASE_URL,
  getRoomTopicName,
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
  roomId: string;
  roomCode: string;
  userId: string;
  displayName: string;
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

/** نافذة اعتبار العضو متصلاً بناءً على آخر نبضة (heartbeat كل 15 ثانية). */
const ONLINE_WINDOW_MS = 45_000;

/**
 * أقصى عمر للقطة الأعضاء المحلية قبل إعادة قراءتها حتى لو لم يتغيّر إصدار
 * الحالة: النبضات تحدّث last_seen_at على الخادم، لكن اللقطة المحلية لا
 * تتجدّد من تلقاء نفسها، فبدون هذه إعادة القراءة يظهر الجميع "غير متصل"
 * بعد 45 ثانية من الخمول رغم أنهم متصلون فعلاً.
 */
const MEMBERS_REFRESH_MS = 20_000;

/**
 * مغادرة فورية عند إغلاق التبويب/التنقّل بعيداً: طلب keepalive مباشر
 * لدالة khed3a_leave_room حتى لا تنتظر الغرفة انتهاء مهلة النبضة.
 */
function sendLeaveBeacon(roomId: string): void {
  try {
    const ref = SUPABASE_URL.match(/https:\/\/([^.]+)\.supabase\.co/)?.[1];
    if (!ref) return;
    const raw = window.localStorage.getItem(`sb-${ref}-auth-token`);
    if (!raw) return;
    const parsed = JSON.parse(raw) as { access_token?: string };
    if (!parsed.access_token) return;
    void fetch(`${SUPABASE_URL}/rest/v1/rpc/khed3a_leave_room`, {
      method: "POST",
      keepalive: true,
      headers: {
        apikey: SUPABASE_ANON_KEY,
        Authorization: `Bearer ${parsed.access_token}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ p_room_id: roomId }),
    }).catch(() => undefined);
  } catch {
    // أفضل جهد فقط؛ ترقية المضيف عند انقطاع النبضة هي شبكة الأمان.
  }
}

function isMemberOnline(member: RoomMember, nowMs: number): boolean {
  if (member.connection_status !== "online") return false;
  const lastSeen = Date.parse(member.last_seen_at);
  return Number.isFinite(lastSeen) && nowMs - lastSeen < ONLINE_WINDOW_MS;
}

/**
 * نقل غرف خدعة عبر قاعدة البيانات:
 * - الحالة محفوظة على الخادم ومُصدَّرة بـ state_version.
 * - Broadcast خاص يرسل إشعارات إبطال فقط {version, phase}، والعميل يعيد القراءة.
 * - المضيف وحده يدفع الحالة (push) ويحسب النقاط ويقود مؤقتات المراحل.
 */
export function useGameRoom({
  roomId,
  roomCode,
  userId,
  displayName,
}: UseGameRoomOptions) {
  const { lang } = useLang();
  const langRef = useRef(lang);
  langRef.current = lang;

  const [connectionStatus, setConnectionStatus] = useState<ConnectionStatus>(
    isSupabaseConfigured ? "connecting" : "unconfigured"
  );
  const [members, setMembers] = useState<RoomMember[]>([]);
  const [roomState, setRoomState] = useState<RoomState>(() =>
    createInitialRoomState(roomCode, null)
  );
  const [hostId, setHostId] = useState<string | null>(null);
  const [epoch, setEpoch] = useState<number | null>(null);
  const [remainingMs, setRemainingMs] = useState<number>(0);
  const [lifelineRoundIndex, setLifelineRoundIndex] = useState<number | null>(
    null
  );
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [roomClosed, setRoomClosed] = useState(false);
  const [nowMs, setNowMs] = useState<number>(() => Date.now());

  const roomStateRef = useRef<RoomState>(roomState);
  const membersRef = useRef<RoomMember[]>(members);
  const hostIdRef = useRef<string | null>(null);
  const userIdRef = useRef<string>(userId);
  const displayNameRef = useRef<string>(displayName);
  const versionRef = useRef<number>(-1);
  const epochRef = useRef<number | null>(null);
  const clockOffsetRef = useRef<number>(0);
  const phaseStartedAtRef = useRef<number>(Date.now());
  const lastPhaseTokenRef = useRef<number>(-1);
  const hasSnapshotRef = useRef<boolean>(false);
  /** وقت آخر لقطة مطبَّقة من الخادم (لتجديد حداثة الأعضاء دورياً). */
  const lastSnapshotAtRef = useRef<number>(0);
  const mountedRef = useRef<boolean>(true);
  const leftRef = useRef<boolean>(false);
  const refetchPromiseRef = useRef<Promise<void> | null>(null);
  const refetchDirtyRef = useRef<boolean>(false);
  const refetchSeqRef = useRef<number>(0);
  const failureCountRef = useRef<number>(0);
  const pushChainRef = useRef<Promise<void>>(Promise.resolve());
  const earlyRevealTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(
    null
  );
  const phaseTimerTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(
    null
  );
  const lifelineRoundIndexRef = useRef<number | null>(null);
  /** إجابات pending كما رآها الخادم فعلاً (تمنع حساب نقاط إجابة متفائلة قبل تسجيلها). */
  const snapshotPendingRef = useRef<{
    token: number;
    round: number;
    hasPending: boolean;
  }>({ token: -1, round: -1, hasPending: false });
  const prevPhaseRef = useRef<string>("lobby");

  userIdRef.current = userId;
  displayNameRef.current = displayName;

  const effectiveHostId = hostId;
  const isHost = hostId !== null && hostId === userId;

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

  const resetLifelineLocal = useCallback(() => {
    lifelineRoundIndexRef.current = null;
    setLifelineRoundIndex(null);
  }, []);

  // -------------------------------------------------------------------------
  // تطبيق لقطة قادمة من الخادم
  // -------------------------------------------------------------------------

  const applySnapshot = useCallback((snap: RoomSnapshot) => {
    if (!mountedRef.current || leftRef.current) return;

    const parsed = parseRoomState(snap.room.state, snap.room.code);
    const serverNowMs = Date.parse(snap.serverNow);
    const offset = Number.isFinite(serverNowMs)
      ? serverNowMs - Date.now()
      : 0;
    clockOffsetRef.current = offset;

    const isFirst = !hasSnapshotRef.current;
    if (isFirst || parsed.phaseToken !== lastPhaseTokenRef.current) {
      lastPhaseTokenRef.current = parsed.phaseToken;
      const phaseStart = snap.room.phase_started_at
        ? Date.parse(snap.room.phase_started_at)
        : Number.NaN;
      phaseStartedAtRef.current = Number.isFinite(phaseStart)
        ? phaseStart - offset
        : Date.now();
      setRemainingMs(parsed.phaseDurationMs);
    }

    versionRef.current = snap.room.state_version;
    epochRef.current = snap.room.realtime_epoch;
    hostIdRef.current = snap.room.host_id;
    membersRef.current = snap.members;
    lastSnapshotAtRef.current = Date.now();
    roomStateRef.current = parsed;
    hasSnapshotRef.current = true;
    failureCountRef.current = 0;

    snapshotPendingRef.current = {
      token: parsed.phaseToken,
      round: parsed.currentRound,
      hasPending: Object.values(parsed.roundAnswers).some(
        (answer) => answer.pendingScore
      ),
    };

    // إعادة ضبط كارت الخدعة محلياً عند الرجوع للوبي أو بدء مباراة جديدة.
    const prevPhase = prevPhaseRef.current;
    if (
      parsed.phase === "lobby" ||
      (parsed.phase === "playing" &&
        parsed.currentRound === 0 &&
        (prevPhase === "lobby" || prevPhase === "leaderboard"))
    ) {
      resetLifelineLocal();
    }
    prevPhaseRef.current = parsed.phase;

    setMembers(snap.members);
    setHostId(snap.room.host_id);
    setRoomState(parsed);
    setEpoch(snap.room.realtime_epoch);
    setConnectionStatus("connected");

    if (snap.room.status === "closed" || snap.room.status === "expired") {
      setRoomClosed(true);
    }
  }, [resetLifelineLocal]);

  const refetchOnce = useCallback(async (): Promise<void> => {
    if (!mountedRef.current || leftRef.current) return;
    const seq = ++refetchSeqRef.current;
    try {
      const snap = await readRoom(roomId);
      if (!mountedRef.current || leftRef.current) return;
      if (seq !== refetchSeqRef.current) return;

      if (snap === null) {
        if (hasSnapshotRef.current) {
          setRoomClosed(true);
        } else {
          setErrorMessage(translate(langRef.current, "room.unavailable"));
          setRoomClosed(true);
        }
        return;
      }
      applySnapshot(snap);
    } catch (err) {
      if (!mountedRef.current || leftRef.current) return;
      failureCountRef.current += 1;
      if (failureCountRef.current >= 3) {
        setConnectionStatus("error");
      }
      if (!hasSnapshotRef.current) {
        setErrorMessage(mapRoomError(err, langRef.current));
      }
    }
  }, [roomId, applySnapshot]);

  /** قراءة مدمجة: الطلبات المتزامنة تنتظر القراءة الجارية ثم تعيد مرة واحدة إن لزم. */
  const refetch = useCallback(async (): Promise<void> => {
    if (refetchPromiseRef.current) {
      refetchDirtyRef.current = true;
      await refetchPromiseRef.current;
      return;
    }
    const run = (async () => {
      do {
        refetchDirtyRef.current = false;
        await refetchOnce();
      } while (
        refetchDirtyRef.current &&
        mountedRef.current &&
        !leftRef.current
      );
    })();
    refetchPromiseRef.current = run;
    try {
      await run;
    } finally {
      if (refetchPromiseRef.current === run) {
        refetchPromiseRef.current = null;
      }
    }
  }, [refetchOnce]);

  const checkVersionInfo = useCallback(
    (info: RoomVersionInfo | null) => {
      if (!info) {
        void refetch();
        return;
      }
      failureCountRef.current = 0;
      if (
        info.stateVersion > versionRef.current ||
        info.realtimeEpoch !== epochRef.current ||
        info.hostId !== hostIdRef.current ||
        info.status === "closed" ||
        info.status === "expired" ||
        // تجديد حداثة الأعضاء: النبضات تحدّث last_seen_at على الخادم،
        // فأعد القراءة دورياً حتى لا تظهر اللقطة المحلية القديمة الجميع
        // "غير متصل" بعد انتهاء نافذة الاتصال أثناء الخمول.
        Date.now() - lastSnapshotAtRef.current >= MEMBERS_REFRESH_MS
      ) {
        void refetch();
      }
    },
    [refetch]
  );

  // -------------------------------------------------------------------------
  // دفع حالة المضيف مع إعادة المحاولة عند التعارض
  // -------------------------------------------------------------------------

  const pushWithRetry = useCallback(
    (compute: (current: RoomState) => RoomState | null): Promise<boolean> => {
      const run = async (): Promise<boolean> => {
        if (!hasSnapshotRef.current || leftRef.current) return false;
        for (let attempt = 0; attempt < 3; attempt++) {
          const next = compute(roomStateRef.current);
          if (!next) return false;

          roomStateRef.current = next;
          setRoomState(next);
          if (next.phaseToken !== lastPhaseTokenRef.current) {
            lastPhaseTokenRef.current = next.phaseToken;
            phaseStartedAtRef.current = Date.now();
            setRemainingMs(next.phaseDurationMs);
          }

          try {
            const res = await pushState(roomId, next, versionRef.current);
            if (res.ok) {
              versionRef.current = res.stateVersion;
              failureCountRef.current = 0;
              if (res.realtimeEpoch !== epochRef.current) {
                void refetch();
              }
              return true;
            }
            // تعارض إصدار: أعد القراءة ثم أعد الحساب من الحالة الطازجة.
            versionRef.current = res.stateVersion;
            await refetch();
          } catch (err) {
            await refetch();
            if (mountedRef.current && !leftRef.current) {
              setErrorMessage(mapRoomError(err, langRef.current));
            }
            return false;
          }
        }
        return false;
      };

      const result = pushChainRef.current.then(run, run);
      pushChainRef.current = result.then(
        () => undefined,
        () => undefined
      );
      return result;
    },
    [roomId, refetch]
  );

  // -------------------------------------------------------------------------
  // انتقالات المضيف
  // -------------------------------------------------------------------------

  const revealCurrentRound = useCallback(() => {
    void pushWithRetry((current) => {
      if (current.phase !== "playing") return null;
      return {
        ...current,
        hostId: hostIdRef.current ?? current.hostId,
        phase: "reveal",
        phaseDurationMs: REVEAL_DURATION_MS,
        phaseToken: current.phaseToken + 1,
      };
    });
  }, [pushWithRetry]);

  const advanceAfterReveal = useCallback(() => {
    void pushWithRetry((current) => {
      if (current.phase !== "reveal") return null;
      const nextRound = current.currentRound + 1;
      if (nextRound >= current.riddleIds.length) {
        return {
          ...current,
          hostId: hostIdRef.current ?? current.hostId,
          phase: "leaderboard",
          phaseDurationMs: 0,
          phaseToken: current.phaseToken + 1,
        };
      }
      return {
        ...current,
        hostId: hostIdRef.current ?? current.hostId,
        phase: "playing",
        currentRound: nextRound,
        roundAnswers: {},
        phaseDurationMs:
          normalizeQuestionSeconds(current.settings.questionSeconds) * 1000,
        phaseToken: current.phaseToken + 1,
      };
    });
  }, [pushWithRetry]);

  const scorePendingAnswers = useCallback(
    (current: RoomState): RoomState | null => {
      if (current.phase !== "playing" && current.phase !== "reveal") {
        return null;
      }
      const riddle = getRiddleById(current.riddleIds[current.currentRound]);
      if (!riddle) return null;

      const pendingEntries = Object.entries(current.roundAnswers).filter(
        ([, answer]) => answer.pendingScore
      );
      if (pendingEntries.length === 0) return null;

      const roundAnswers: Record<string, PlayerAnswer> = {
        ...current.roundAnswers,
      };
      const scores: Record<string, number> = { ...current.scores };

      const durationMs =
        normalizeQuestionSeconds(current.settings.questionSeconds) * 1000;
      for (const [playerId, answer] of pendingEntries) {
        const isCorrect = answer.optionIndex === riddle.correctIndex;
        const pointsEarned = calculatePoints(
          isCorrect,
          answer.elapsedMs,
          durationMs
        );
        roundAnswers[playerId] = {
          optionIndex: answer.optionIndex,
          elapsedMs: answer.elapsedMs,
          pointsEarned,
          isCorrect,
        };
        scores[playerId] = (scores[playerId] ?? 0) + pointsEarned;
      }

      return {
        ...current,
        hostId: hostIdRef.current ?? current.hostId,
        roundAnswers,
        scores,
      };
    },
    []
  );

  // -------------------------------------------------------------------------
  // دورة حياة الاتصال: قراءة أولى، Broadcast، استطلاع، نبضات
  // -------------------------------------------------------------------------

  useEffect(() => {
    mountedRef.current = true;
    leftRef.current = false;
    if (!isSupabaseConfigured) {
      setConnectionStatus("unconfigured");
      return () => {
        mountedRef.current = false;
      };
    }
    void refetch();
    return () => {
      mountedRef.current = false;
      clearHostTimers();
    };
  }, [refetch, clearHostTimers]);

  // مغادرة فورية عند إغلاق التبويب أو التنقّل بعيداً (keepalive)،
  // حتى تُرقّى الغرفة مضيفاً جديداً دون انتظار مهلة النبضة.
  useEffect(() => {
    if (!isSupabaseConfigured) return;
    const onPageHide = () => {
      if (!leftRef.current) sendLeaveBeacon(roomId);
    };
    window.addEventListener("pagehide", onPageHide);
    return () => window.removeEventListener("pagehide", onPageHide);
  }, [roomId]);

  // اشتراك Broadcast الخاص (يُعاد عند تغيّر الـ epoch)
  useEffect(() => {
    if (epoch === null) return;
    const client = getSupabaseClient();
    if (!client) return;

    let cancelled = false;
    let channel: RealtimeChannel | null = null;

    const handleInvalidation = (msg: { payload?: unknown }) => {
      if (cancelled) return;
      const payload =
        typeof msg.payload === "object" && msg.payload !== null
          ? (msg.payload as { version?: unknown })
          : null;
      const version =
        typeof payload?.version === "number" ? payload.version : null;
      if (version === null || version > versionRef.current) {
        void refetch();
      }
    };

    void (async () => {
      const { data } = await client.auth.getSession();
      if (cancelled) return;
      const token = data.session?.access_token;
      if (token) {
        await client.realtime.setAuth(token);
      }
      if (cancelled) return;

      channel = client.channel(getRoomTopicName(roomId, epoch), {
        config: { private: true },
      });
      channel
        .on("broadcast", { event: "room" }, handleInvalidation)
        .on("broadcast", { event: "members" }, handleInvalidation)
        .subscribe((status) => {
          if (cancelled) return;
          if (status === "SUBSCRIBED") {
            if (hasSnapshotRef.current) {
              setConnectionStatus("connected");
            }
          } else if (status === "CHANNEL_ERROR" || status === "TIMED_OUT") {
            void refetch();
          }
        });
    })();

    return () => {
      cancelled = true;
      if (channel) {
        void client.removeChannel(channel);
      }
    };
  }, [roomId, epoch, refetch]);

  // تحديث توكن Realtime عند تجديد الجلسة
  useEffect(() => {
    const client = getSupabaseClient();
    if (!client) return;
    const { data } = client.auth.onAuthStateChange((event, session) => {
      if (event === "TOKEN_REFRESHED" && session?.access_token) {
        void client.realtime.setAuth(session.access_token);
      }
    });
    return () => {
      data.subscription.unsubscribe();
    };
  }, []);

  // شبكة أمان: استطلاع الإصدار كل 8 ثوانٍ
  useEffect(() => {
    if (!isSupabaseConfigured) return;
    const interval = setInterval(() => {
      if (leftRef.current) return;
      void (async () => {
        try {
          const info = await readRoomVersion(roomId);
          if (!mountedRef.current || leftRef.current) return;
          checkVersionInfo(info);
        } catch {
          failureCountRef.current += 1;
          if (failureCountRef.current >= 3) {
            setConnectionStatus("error");
          }
        }
      })();
    }, 8_000);
    return () => clearInterval(interval);
  }, [roomId, checkVersionInfo]);

  // نبضة حضور كل 15 ثانية (تُبقي المضيف حياً وتكشف ترقية مضيف جديد)
  useEffect(() => {
    if (!isSupabaseConfigured) return;
    const beat = () => {
      if (leftRef.current) return;
      void (async () => {
        try {
          const info = await heartbeatRpc(roomId);
          if (!mountedRef.current || leftRef.current) return;
          checkVersionInfo(info);
        } catch {
          failureCountRef.current += 1;
          if (failureCountRef.current >= 3) {
            setConnectionStatus("error");
          }
        }
      })();
    };
    const interval = setInterval(beat, 15_000);
    return () => clearInterval(interval);
  }, [roomId, checkVersionInfo]);

  // عند عودة التبويب للظهور أو عودة الشبكة: نبضة + قراءة فورية
  useEffect(() => {
    if (!isSupabaseConfigured) return;
    const onVisible = () => {
      if (document.visibilityState !== "visible") return;
      void (async () => {
        try {
          const info = await heartbeatRpc(roomId);
          checkVersionInfo(info);
        } catch {
          void refetch();
        }
      })();
    };
    const onOnline = () => {
      void refetch();
    };
    document.addEventListener("visibilitychange", onVisible);
    window.addEventListener("online", onOnline);
    return () => {
      document.removeEventListener("visibilitychange", onVisible);
      window.removeEventListener("online", onOnline);
    };
  }, [roomId, checkVersionInfo, refetch]);

  // نبضة عرض محلية لتحديث حداثة الاتصال في الواجهة
  useEffect(() => {
    const interval = setInterval(() => setNowMs(Date.now()), 5_000);
    return () => clearInterval(interval);
  }, []);

  // -------------------------------------------------------------------------
  // عدّاد المرحلة ومؤقتات المضيف وحساب النقاط
  // -------------------------------------------------------------------------

  useEffect(() => {
    if (roomState.phase !== "playing" && roomState.phase !== "reveal") {
      setRemainingMs(0);
      return;
    }
    const duration = roomState.phaseDurationMs;
    const tick = () => {
      const elapsed = Date.now() - phaseStartedAtRef.current;
      setRemainingMs(Math.max(0, duration - elapsed));
    };
    tick();
    const interval = setInterval(tick, 100);
    return () => clearInterval(interval);
  }, [roomState.phase, roomState.phaseToken, roomState.phaseDurationMs]);

  // مؤقت الانتقال التلقائي للمضيف (يعمل أيضاً عند تولّي المضيف الجديد منتصف المرحلة)
  useEffect(() => {
    if (phaseTimerTimeoutRef.current) {
      clearTimeout(phaseTimerTimeoutRef.current);
      phaseTimerTimeoutRef.current = null;
    }
    if (!isHost) return;
    if (roomState.phase !== "playing" && roomState.phase !== "reveal") return;
    if (roomState.phaseDurationMs <= 0) return;

    const token = roomState.phaseToken;
    const phase = roomState.phase;
    const waitMs =
      roomState.phaseDurationMs - (Date.now() - phaseStartedAtRef.current);

    const fire = () => {
      phaseTimerTimeoutRef.current = null;
      const current = roomStateRef.current;
      if (current.phaseToken !== token) return;
      if (phase === "playing" && current.phase === "playing") {
        revealCurrentRound();
      } else if (phase === "reveal" && current.phase === "reveal") {
        advanceAfterReveal();
      }
    };

    if (waitMs <= 0) {
      fire();
      return;
    }
    phaseTimerTimeoutRef.current = setTimeout(fire, waitMs);
    return () => {
      if (phaseTimerTimeoutRef.current) {
        clearTimeout(phaseTimerTimeoutRef.current);
        phaseTimerTimeoutRef.current = null;
      }
    };
  }, [
    isHost,
    roomState.phase,
    roomState.phaseToken,
    roomState.phaseDurationMs,
    revealCurrentRound,
    advanceAfterReveal,
  ]);

  // حساب نقاط الإجابات المسجلة على الخادم (المضيف فقط)
  useEffect(() => {
    if (!isHost) return;
    if (roomState.phase !== "playing" && roomState.phase !== "reveal") return;

    const hasPending = Object.values(roomState.roundAnswers).some(
      (answer) => answer.pendingScore
    );
    if (!hasPending) return;

    const snapshotPending = snapshotPendingRef.current;
    if (
      !snapshotPending.hasPending ||
      snapshotPending.token !== roomState.phaseToken ||
      snapshotPending.round !== roomState.currentRound
    ) {
      return;
    }

    const token = roomState.phaseToken;
    void (async () => {
      const ok = await pushWithRetry(scorePendingAnswers);
      if (!ok || !mountedRef.current || leftRef.current) return;

      const fresh = roomStateRef.current;
      if (fresh.phase !== "playing" || fresh.phaseToken !== token) return;

      const onlineMembers = membersRef.current.filter((member) =>
        isMemberOnline(member, Date.now())
      );
      const everyoneAnswered =
        onlineMembers.length > 0 &&
        onlineMembers.every((member) => {
          const answer = fresh.roundAnswers[member.user_id];
          return Boolean(answer) && !answer?.pendingScore;
        });

      if (everyoneAnswered && !earlyRevealTimeoutRef.current) {
        earlyRevealTimeoutRef.current = setTimeout(() => {
          earlyRevealTimeoutRef.current = null;
          if (
            roomStateRef.current.phase === "playing" &&
            roomStateRef.current.phaseToken === token
          ) {
            revealCurrentRound();
          }
        }, 350);
      }
    })();
  }, [isHost, roomState, pushWithRetry, scorePendingAnswers, revealCurrentRound]);

  // -------------------------------------------------------------------------
  // إجراءات المضيف
  // -------------------------------------------------------------------------

  const updateSettings = useCallback(
    (partial: Partial<RoomSettings>) => {
      if (hostIdRef.current !== userIdRef.current) return;
      setErrorMessage(null);
      void pushWithRetry((current) => ({
        ...current,
        hostId: hostIdRef.current ?? current.hostId,
        settings: {
          ...current.settings,
          ...partial,
        },
      }));
    },
    [pushWithRetry]
  );

  const startGame = useCallback(() => {
    if (hostIdRef.current !== userIdRef.current) return;
    setErrorMessage(null);
    resetLifelineLocal();
    void pushWithRetry((current) => {
      if (current.phase !== "lobby") return null;
      const available = getFilteredRiddles(current.settings.category, current.settings.questionSeconds);
      if (available.length === 0) return null;

      const selectedRiddles = shuffleArray(available).slice(
        0,
        Math.min(current.settings.totalRounds, available.length)
      );

      const initialScores: Record<string, number> = {};
      const names: Record<string, string> = { ...current.playerNames };
      membersRef.current.forEach((member) => {
        initialScores[member.user_id] = 0;
        names[member.user_id] = member.display_name;
      });
      if (!(userIdRef.current in initialScores)) {
        initialScores[userIdRef.current] = 0;
        names[userIdRef.current] = displayNameRef.current;
      }

      return {
        ...current,
        hostId: hostIdRef.current ?? current.hostId,
        phase: "playing",
        riddleIds: selectedRiddles.map((riddle) => riddle.id),
        currentRound: 0,
        phaseDurationMs:
          normalizeQuestionSeconds(current.settings.questionSeconds) * 1000,
        phaseToken: current.phaseToken + 1,
        roundAnswers: {},
        scores: initialScores,
        playerNames: names,
        lifelineUsedBy: [],
      };
    });
  }, [pushWithRetry, resetLifelineLocal]);

  const playAgain = useCallback(() => {
    if (hostIdRef.current !== userIdRef.current) return;
    setErrorMessage(null);
    if (earlyRevealTimeoutRef.current) {
      clearTimeout(earlyRevealTimeoutRef.current);
      earlyRevealTimeoutRef.current = null;
    }
    resetLifelineLocal();
    void pushWithRetry((current) => {
      if (current.phase !== "leaderboard") return null;
      return {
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
    });
  }, [pushWithRetry, resetLifelineLocal]);

  // -------------------------------------------------------------------------
  // إجراءات اللاعبين
  // -------------------------------------------------------------------------

  const submitAnswer = useCallback(
    (optionIndex: number) => {
      const current = roomStateRef.current;
      const me = userIdRef.current;
      if (current.phase !== "playing") return;
      if (current.roundAnswers[me]) return;

      const roundIndex = current.currentRound;
      const durationMs =
        current.phaseDurationMs > 0
          ? current.phaseDurationMs
          : QUESTION_DURATION_MS;
      const elapsedMs = Math.max(
        0,
        Math.min(durationMs, Date.now() - phaseStartedAtRef.current)
      );

      setErrorMessage(null);

      // تحديث متفائل فوري؛ الخادم يسجّل النسخة الرسمية ثم نعيد القراءة للمصالحة.
      const optimistic: RoomState = {
        ...current,
        roundAnswers: {
          ...current.roundAnswers,
          [me]: {
            optionIndex,
            elapsedMs,
            pointsEarned: 0,
            isCorrect: false,
            pendingScore: true,
          },
        },
      };
      roomStateRef.current = optimistic;
      setRoomState(optimistic);

      void (async () => {
        try {
          const res = await submitAnswerRpc(
            roomId,
            roundIndex,
            optionIndex,
            elapsedMs
          );
          versionRef.current = res.stateVersion;
          await refetch();
        } catch (err) {
          await refetch();
          if (mountedRef.current && !leftRef.current) {
            setErrorMessage(mapRoomError(err, langRef.current));
          }
        }
      })();
    },
    [roomId, refetch]
  );

  const useLifeline = useCallback(() => {
    const current = roomStateRef.current;
    const me = userIdRef.current;
    if (current.phase !== "playing") return;
    if (current.roundAnswers[me]) return;
    if (
      current.lifelineUsedBy.includes(me) ||
      lifelineRoundIndexRef.current !== null
    ) {
      return;
    }

    const roundIndex = current.currentRound;
    setErrorMessage(null);
    lifelineRoundIndexRef.current = roundIndex;
    setLifelineRoundIndex(roundIndex);

    void (async () => {
      try {
        const res = await useLifelineRpc(roomId, roundIndex);
        versionRef.current = res.stateVersion;
        await refetch();
      } catch (err) {
        resetLifelineLocal();
        await refetch();
        if (mountedRef.current && !leftRef.current) {
          setErrorMessage(mapRoomError(err, langRef.current));
        }
      }
    })();
  }, [roomId, refetch, resetLifelineLocal]);

  const leaveRoom = useCallback(async (): Promise<void> => {
    leftRef.current = true;
    clearHostTimers();
    try {
      await leaveRoomRpc(roomId);
    } catch {
      // المغادرة أفضل جهد: التنقّل بعيداً عن الصفحة يغلق كل شيء على أي حال.
    }
  }, [roomId, clearHostTimers]);

  // -------------------------------------------------------------------------
  // قيم مشتقة للواجهة
  // -------------------------------------------------------------------------

  const players = useMemo<PresencePlayer[]>(() => {
    return members
      .map((member) => {
        const joinedAt = Date.parse(member.joined_at);
        return {
          id: member.user_id,
          name: member.display_name,
          joinedAt: Number.isFinite(joinedAt) ? joinedAt : 0,
          prefersHost: member.role === "host",
          // أنا لا أظهر "غير متصل" لنفسي ما دمت داخل الغرفة: نبضتي
          // شغالة، وانقطاع اتصالي الحقيقي يظهر من حالة الاتصال نفسها.
          isOnline:
            member.user_id === userId
              ? member.connection_status === "online"
              : isMemberOnline(member, nowMs),
        };
      })
      .sort((a, b) => {
        if (a.joinedAt !== b.joinedAt) return a.joinedAt - b.joinedAt;
        return a.id.localeCompare(b.id);
      });
  }, [members, nowMs, userId]);

  const eliminatedOptionIndices = useMemo(() => {
    if (!currentRiddle || lifelineRoundIndex !== roomState.currentRound) {
      return [];
    }
    return pickTwoWrongOptionIndices(
      currentRiddle,
      `${userId}:${currentRiddle.id}`
    );
  }, [userId, currentRiddle, lifelineRoundIndex, roomState.currentRound]);

  const hasUsedLifeline =
    roomState.lifelineUsedBy.includes(userId) || lifelineRoundIndex !== null;

  const myAnswer = roomState.roundAnswers[userId] ?? null;

  const answeredCount = useMemo(() => {
    return players.filter(
      (player) => player.isOnline && Boolean(roomState.roundAnswers[player.id])
    ).length;
  }, [players, roomState.roundAnswers]);

  const leaderboard = useMemo<LeaderboardEntry[]>(() => {
    const memberById = new Map(members.map((m) => [m.user_id, m]));
    const onlineIds = new Set(
      players.filter((player) => player.isOnline).map((player) => player.id)
    );
    const allIds = new Set<string>([
      ...Object.keys(roomState.scores),
      ...members.map((member) => member.user_id),
    ]);

    const entries = Array.from(allIds).map((id) => ({
      id,
      name:
        memberById.get(id)?.display_name ??
        roomState.playerNames[id] ??
        translate(lang, "common.playerFallback"),
      score: roomState.scores[id] ?? 0,
      isOnline: onlineIds.has(id),
      isHost: id === effectiveHostId,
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
  }, [
    members,
    players,
    roomState.scores,
    roomState.playerNames,
    effectiveHostId,
    userId,
    lang,
  ]);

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
    roomClosed,
    updateSettings,
    startGame,
    playAgain,
    submitAnswer,
    useLifeline,
    leaveRoom,
  };
}
