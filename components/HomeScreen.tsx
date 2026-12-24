"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import {
  ArrowLeft,
  ArrowRight,
  Loader2,
  LogIn,
  Plus,
  Sparkles,
  User,
  UserPlus,
  Zap,
} from "lucide-react";
import { Logo } from "@/components/ui/Logo";
import { Toast } from "@/components/ui/Toast";
import { displayNameFor, useAuth } from "@/hooks/useAuth";
import {
  ALL_CATEGORY_IDS,
  DEFAULT_QUESTION_SECONDS,
  ROOM_CODE_LENGTH,
  normalizeRoomCode,
} from "@/lib/game";
import { useLang } from "@/lib/i18n";
import {
  getStoredNickname,
  saveNickname,
  saveRoomDisplayName,
} from "@/lib/player-storage";
import { savePendingJoin } from "@/lib/central-auth";
import { useCentralLoginUrl } from "@/lib/use-central-login-url";
import { mapRoomError } from "@/lib/rooms";
import { createRoomCf, joinRoomCf } from "@/lib/cf/roomsCf";
import { isSupabaseConfigured } from "@/lib/supabase";

interface HomeScreenProps {
  initialRoomCode?: string;
}

export function HomeScreen({ initialRoomCode = "" }: HomeScreenProps) {
  const router = useRouter();
  const { user, profile, loading: authLoading } = useAuth();
  const { lang, t } = useLang();
  const ForwardIcon = lang === "ar" ? ArrowLeft : ArrowRight;

  const [nickname, setNickname] = useState("");
  const [roomCode, setRoomCode] = useState(() =>
    normalizeRoomCode(initialRoomCode)
  );
  const [error, setError] = useState<string | null>(null);
  const [busyAction, setBusyAction] = useState<"create" | "join" | null>(
    null
  );
  const nicknameTouchedRef = useRef(false);

  // تعبئة الاسم: الاسم المحفوظ أولاً، ثم اسم الحساب.
  useEffect(() => {
    if (nicknameTouchedRef.current) return;
    const saved = getStoredNickname();
    if (saved) {
      setNickname(saved);
      return;
    }
    if (user) {
      setNickname(displayNameFor(user, profile, lang));
    }
  }, [user, profile, lang]);

  useEffect(() => {
    if (initialRoomCode) {
      setRoomCode(normalizeRoomCode(initialRoomCode));
    }
  }, [initialRoomCode]);

  const invitedCode = normalizeRoomCode(initialRoomCode);
  // Sign-in lives on the central accounts page; an invited player returns
  // straight into the room (deep link auto-joins), everyone else to /online.
  const authNextPath =
    invitedCode.length === ROOM_CODE_LENGTH
      ? `/room/${invitedCode}?join=${invitedCode}`
      : "/online";
  const centralHref = useCentralLoginUrl(lang, authNextPath);
  const rememberInvite = () => {
    if (invitedCode.length === ROOM_CODE_LENGTH) savePendingJoin(invitedCode);
  };

  const validateNickname = (): string | null => {
    const trimmed = nickname.trim();
    if (trimmed.length < 2) {
      setError(t("home.nameTooShort"));
      return null;
    }
    if (trimmed.length > 20) {
      setError(t("home.nameTooLong"));
      return null;
    }
    return trimmed;
  };

  const handleCreateRoom = async () => {
    setError(null);
    const validName = validateNickname();
    if (!validName) return;

    setBusyAction("create");
    try {
      const create = createRoomCf;
      const result = await create(validName, {
        totalRounds: 5,
        categories: [...ALL_CATEGORY_IDS],
        category: "all",
        questionSeconds: DEFAULT_QUESTION_SECONDS,
      });
      saveNickname(validName);
      saveRoomDisplayName(result.code, validName);
      router.push(`/room/${result.code}`);
    } catch (err) {
      setError(mapRoomError(err, lang));
      setBusyAction(null);
    }
  };

  const handleJoinRoom = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);

    const validName = validateNickname();
    if (!validName) return;

    const normalized = normalizeRoomCode(roomCode);
    if (normalized.length !== ROOM_CODE_LENGTH) {
      setError(t("home.codeLength", { length: ROOM_CODE_LENGTH }));
      return;
    }

    setBusyAction("join");
    try {
      const join = joinRoomCf;
      const result = await join(normalized, validName);
      saveNickname(validName);
      saveRoomDisplayName(result.code, validName);
      router.push(`/room/${result.code}`);
    } catch (err) {
      setError(mapRoomError(err, lang));
      setBusyAction(null);
    }
  };

  const devNote = !isSupabaseConfigured && (
    <Toast variant="info" message={t("home.devNote")} />
  );

  return (
    <div className="flex flex-1 flex-col items-center justify-center gap-8 py-4 sm:py-8">
      <header className="animate-fade-up flex flex-col items-center gap-3">
        <div className="inline-flex items-center gap-1.5 rounded-full border border-violet-500/30 bg-violet-500/10 px-3 py-1 text-xs font-semibold text-violet-200">
          <Zap className="h-3.5 w-3.5 text-amber-400" />
          <span>{t("home.badge")}</span>
        </div>
        <Logo size="lg" subtitle={lang === "ar"} />
        {lang === "en" && <p className="mt-1 max-w-sm text-center text-sm text-slate-400 sm:text-base">{t("common.tagline")}</p>}
      </header>

      {authLoading ? (
        <section className="animate-pop-in flex w-full max-w-md flex-col items-center gap-3 rounded-3xl border border-white/10 bg-[#121629]/85 p-8 shadow-2xl shadow-black/40 backdrop-blur-xl">
          <Loader2 className="h-8 w-8 animate-spin text-violet-400" />
          <p className="text-sm font-bold text-slate-300">
            {t("common.checkingAccount")}
          </p>
        </section>
      ) : !user ? (
        <section className="animate-pop-in w-full max-w-md rounded-3xl border border-white/10 bg-[#121629]/85 p-5 shadow-2xl shadow-black/40 backdrop-blur-xl sm:p-7">
          <div className="space-y-5 text-center">
            {devNote}
            <div className="space-y-2">
              <h2 className="text-xl font-black text-white">
                {t("home.gateTitle")}
              </h2>
              <p className="text-sm leading-relaxed text-slate-300">
                {t("home.gateText")}
              </p>
            </div>

            <a
              href={centralHref}
              onClick={rememberInvite}
              className="flex w-full items-center justify-center gap-2.5 rounded-2xl bg-gradient-to-l from-violet-600 via-fuchsia-600 to-violet-600 bg-[length:200%_100%] px-5 py-4 text-base font-extrabold text-white shadow-lg shadow-violet-600/25 transition duration-200 hover:bg-right hover:shadow-violet-600/40 active:scale-[0.99]"
            >
              <LogIn className="h-5 w-5" />
              <span>{t("home.signIn")}</span>
            </a>

            <a
              href={centralHref}
              onClick={rememberInvite}
              className="flex w-full items-center justify-center gap-2 rounded-2xl border border-white/15 bg-white/5 px-5 py-3.5 text-base font-bold text-white transition hover:bg-white/10 active:scale-[0.99]"
            >
              <UserPlus className="h-5 w-5 text-violet-300" />
              <span>{t("home.signUp")}</span>
            </a>
          </div>
        </section>
      ) : (
        <section className="animate-pop-in w-full max-w-md rounded-3xl border border-white/10 bg-[#121629]/85 p-5 shadow-2xl shadow-black/40 backdrop-blur-xl sm:p-7">
          <div className="space-y-5">
            {devNote}

            {/* اسم اللاعب */}
            <div className="space-y-2">
              <label
                htmlFor="nickname"
                className="flex items-center gap-2 text-sm font-bold text-slate-200"
              >
                <User className="h-4 w-4 text-violet-400" />
                <span>{t("home.nicknameLabel")}</span>
              </label>
              <input
                id="nickname"
                type="text"
                maxLength={20}
                value={nickname}
                onChange={(e) => {
                  nicknameTouchedRef.current = true;
                  setNickname(e.target.value);
                  if (error) setError(null);
                }}
                placeholder={t("home.nicknamePlaceholder")}
                autoComplete="nickname"
                className="w-full rounded-2xl border border-white/10 bg-[#0c1020] px-4 py-3.5 text-base font-semibold text-white placeholder:text-slate-500 transition focus:border-violet-500 focus:outline-none focus:ring-2 focus:ring-violet-500/30"
              />
            </div>

            {error && <Toast variant="error" message={error} />}

            {/* إنشاء غرفة جديدة */}
            <button
              type="button"
              disabled={busyAction !== null}
              onClick={() => void handleCreateRoom()}
              className="group flex w-full cursor-pointer items-center justify-center gap-2.5 rounded-2xl bg-gradient-to-l from-violet-600 via-fuchsia-600 to-violet-600 bg-[length:200%_100%] px-5 py-4 text-base font-extrabold text-white shadow-lg shadow-violet-600/25 transition duration-200 hover:bg-right hover:shadow-violet-600/40 active:scale-[0.99] disabled:cursor-not-allowed disabled:opacity-60"
            >
              {busyAction === "create" ? (
                <Loader2 className="h-5 w-5 animate-spin" />
              ) : (
                <Plus className="h-5 w-5 transition group-hover:rotate-90" />
              )}
              <span>
                {busyAction === "create"
                  ? t("home.creatingRoom")
                  : t("home.createRoom")}
              </span>
            </button>

            {/* فاصل */}
            <div className="flex items-center gap-3 text-xs font-semibold text-slate-500">
              <span className="h-px flex-1 bg-white/10" />
              <span>{t("home.orJoin")}</span>
              <span className="h-px flex-1 bg-white/10" />
            </div>

            {/* الانضمام بكود الغرفة */}
            <form
              onSubmit={(e) => void handleJoinRoom(e)}
              className="flex gap-2.5"
            >
              <input
                type="text"
                inputMode="text"
                maxLength={ROOM_CODE_LENGTH}
                value={roomCode}
                onChange={(e) => {
                  setRoomCode(normalizeRoomCode(e.target.value));
                  if (error) setError(null);
                }}
                placeholder="A7K2M9"
                dir="ltr"
                aria-label={t("home.roomCodeAria")}
                className="w-full min-w-0 flex-1 rounded-2xl border border-white/10 bg-[#0c1020] px-4 py-3.5 text-center font-mono text-lg font-extrabold tracking-[0.28em] text-amber-300 uppercase placeholder:tracking-[0.22em] placeholder:text-slate-600 transition focus:border-amber-400/70 focus:outline-none focus:ring-2 focus:ring-amber-400/20"
              />
              <button
                type="submit"
                disabled={busyAction !== null}
                className="inline-flex shrink-0 cursor-pointer items-center justify-center gap-1.5 rounded-2xl border border-white/15 bg-white/5 px-5 py-3.5 text-base font-bold text-white transition hover:border-amber-400/40 hover:bg-amber-400/10 hover:text-amber-200 active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-60"
              >
                {busyAction === "join" ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <>
                    <span>{t("home.join")}</span>
                    <ForwardIcon className="h-4 w-4" />
                  </>
                )}
              </button>
            </form>
          </div>
        </section>
      )}

      {/* ميزات سريعة */}
      <footer className="animate-fade-up grid w-full max-w-md grid-cols-3 gap-2.5 text-center text-xs text-slate-400">
        <div className="rounded-2xl border border-white/5 bg-white/[0.03] px-2 py-3">
          <div className="mb-1 text-base">⏱️</div>
          <div className="font-semibold text-slate-200">{t("home.featureTime")}</div>
          <div>{t("home.featureTimeSub")}</div>
        </div>
        <div className="rounded-2xl border border-white/5 bg-white/[0.03] px-2 py-3">
          <div className="mb-1 flex justify-center text-amber-400">
            <Sparkles className="h-4 w-4" />
          </div>
          <div className="font-semibold text-slate-200">{t("home.featureLifeline")}</div>
          <div>{t("home.featureLifelineSub")}</div>
        </div>
        <div className="rounded-2xl border border-white/5 bg-white/[0.03] px-2 py-3">
          <div className="mb-1 text-base">⚡</div>
          <div className="font-semibold text-slate-200">{t("home.featureSpeed")}</div>
          <div>{t("home.featureSpeedSub")}</div>
        </div>
      </footer>

      {/* اللعب الأوفلاين */}
      <div className="animate-fade-up flex w-full max-w-md flex-col items-center gap-2.5 text-center">
        <p className="text-xs font-bold text-slate-400">
          {t("home.noNet")}
        </p>
        <div className="flex flex-wrap justify-center gap-2">
          <a
            href="/solo"
            className="inline-flex min-h-[44px] items-center justify-center rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-4 py-2.5 text-xs font-extrabold text-emerald-200 transition hover:bg-emerald-500/20"
          >
            {t("home.soloOffline")}
          </a>
          <a
            href="/local"
            className="inline-flex min-h-[44px] items-center justify-center rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-4 py-2.5 text-xs font-extrabold text-emerald-200 transition hover:bg-emerald-500/20"
          >
            {t("home.localOffline")}
          </a>
        </div>
      </div>
    </div>
  );
}
