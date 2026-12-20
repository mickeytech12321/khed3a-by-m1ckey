"use client";

import { useEffect, useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { ArrowLeft, Plus, Sparkles, User, Zap } from "lucide-react";
import { Logo } from "@/components/ui/Logo";
import { Toast } from "@/components/ui/Toast";
import {
  ROOM_CODE_LENGTH,
  generateRoomCode,
  normalizeRoomCode,
} from "@/lib/game";
import {
  getOrCreatePlayerId,
  getStoredNickname,
  markRoomAsHost,
  saveNickname,
} from "@/lib/player-storage";
import { isSupabaseConfigured } from "@/lib/supabase";

interface HomeScreenProps {
  initialRoomCode?: string;
}

export function HomeScreen({ initialRoomCode = "" }: HomeScreenProps) {
  const router = useRouter();
  const [nickname, setNickname] = useState("");
  const [roomCode, setRoomCode] = useState(() =>
    normalizeRoomCode(initialRoomCode)
  );
  const [error, setError] = useState<string | null>(null);
  const [isNavigating, setIsNavigating] = useState(false);

  useEffect(() => {
    const saved = getStoredNickname();
    if (saved) setNickname(saved);
  }, []);

  useEffect(() => {
    if (initialRoomCode) {
      setRoomCode(normalizeRoomCode(initialRoomCode));
    }
  }, [initialRoomCode]);

  const validateNickname = (): string | null => {
    const trimmed = nickname.trim();
    if (trimmed.length < 2) {
      setError("اكتب اسماً من حرفين على الأقل قبل المتابعة.");
      return null;
    }
    if (trimmed.length > 20) {
      setError("الاسم طويل جداً — الحد الأقصى 20 حرفاً.");
      return null;
    }
    return trimmed;
  };

  const handleCreateRoom = () => {
    setError(null);
    const validName = validateNickname();
    if (!validName) return;

    setIsNavigating(true);
    getOrCreatePlayerId();
    saveNickname(validName);

    const newCode = generateRoomCode();
    markRoomAsHost(newCode);
    router.push(`/room/${newCode}`);
  };

  const handleJoinRoom = (e: FormEvent) => {
    e.preventDefault();
    setError(null);

    const validName = validateNickname();
    if (!validName) return;

    const normalized = normalizeRoomCode(roomCode);
    if (normalized.length !== ROOM_CODE_LENGTH) {
      setError(`كود الغرفة يجب أن يتكون من ${ROOM_CODE_LENGTH} حروف أو أرقام.`);
      return;
    }

    setIsNavigating(true);
    getOrCreatePlayerId();
    saveNickname(validName);
    router.push(`/room/${normalized}`);
  };

  return (
    <div className="flex flex-1 flex-col items-center justify-center gap-8 py-4 sm:py-8">
      <header className="animate-fade-up flex flex-col items-center gap-3">
        <div className="inline-flex items-center gap-1.5 rounded-full border border-violet-500/30 bg-violet-500/10 px-3 py-1 text-xs font-semibold text-violet-200">
          <Zap className="h-3.5 w-3.5 text-amber-400" />
          <span>نسخة جماعية فورية</span>
        </div>
        <Logo size="lg" subtitle />
      </header>

      <section className="animate-pop-in w-full max-w-md rounded-3xl border border-white/10 bg-[#121629]/85 p-5 shadow-2xl shadow-black/40 backdrop-blur-xl sm:p-7">
        <div className="space-y-5">
          {!isSupabaseConfigured && (
            <Toast
              variant="info"
              message="ملاحظة للمطور: أضف متغيرات NEXT_PUBLIC_SUPABASE_URL وNEXT_PUBLIC_SUPABASE_ANON_KEY داخل ملف .env.local لتفعيل اللعب الجماعي المباشر."
            />
          )}

          {/* اسم اللاعب */}
          <div className="space-y-2">
            <label
              htmlFor="nickname"
              className="flex items-center gap-2 text-sm font-bold text-slate-200"
            >
              <User className="h-4 w-4 text-violet-400" />
              <span>اسمك في اللعبة</span>
            </label>
            <input
              id="nickname"
              type="text"
              maxLength={20}
              value={nickname}
              onChange={(e) => {
                setNickname(e.target.value);
                if (error) setError(null);
              }}
              placeholder="مثال: أحمد، سارة، المخ المخادع..."
              autoComplete="nickname"
              className="w-full rounded-2xl border border-white/10 bg-[#0c1020] px-4 py-3.5 text-base font-semibold text-white placeholder:text-slate-500 transition focus:border-violet-500 focus:outline-none focus:ring-2 focus:ring-violet-500/30"
            />
          </div>

          {error && <Toast variant="error" message={error} />}

          {/* إنشاء غرفة جديدة */}
          <button
            type="button"
            disabled={isNavigating}
            onClick={handleCreateRoom}
            className="group flex w-full cursor-pointer items-center justify-center gap-2.5 rounded-2xl bg-gradient-to-l from-violet-600 via-fuchsia-600 to-violet-600 bg-[length:200%_100%] px-5 py-4 text-base font-extrabold text-white shadow-lg shadow-violet-600/25 transition duration-200 hover:bg-right hover:shadow-violet-600/40 active:scale-[0.99] disabled:cursor-not-allowed disabled:opacity-60"
          >
            <Plus className="h-5 w-5 transition group-hover:rotate-90" />
            <span>إنشاء غرفة جديدة</span>
          </button>

          {/* فاصل */}
          <div className="flex items-center gap-3 text-xs font-semibold text-slate-500">
            <span className="h-px flex-1 bg-white/10" />
            <span>أو انضم لغرفة موجودة</span>
            <span className="h-px flex-1 bg-white/10" />
          </div>

          {/* الانضمام بكود الغرفة */}
          <form onSubmit={handleJoinRoom} className="flex gap-2.5">
            <input
              type="text"
              inputMode="text"
              maxLength={ROOM_CODE_LENGTH}
              value={roomCode}
              onChange={(e) => {
                setRoomCode(normalizeRoomCode(e.target.value));
                if (error) setError(null);
              }}
              placeholder="A7K2"
              dir="ltr"
              aria-label="كود الغرفة"
              className="w-full min-w-0 flex-1 rounded-2xl border border-white/10 bg-[#0c1020] px-4 py-3.5 text-center font-mono text-lg font-extrabold tracking-[0.28em] text-amber-300 uppercase placeholder:tracking-[0.22em] placeholder:text-slate-600 transition focus:border-amber-400/70 focus:outline-none focus:ring-2 focus:ring-amber-400/20"
            />
            <button
              type="submit"
              disabled={isNavigating}
              className="inline-flex shrink-0 cursor-pointer items-center justify-center gap-1.5 rounded-2xl border border-white/15 bg-white/5 px-5 py-3.5 text-base font-bold text-white transition hover:border-amber-400/40 hover:bg-amber-400/10 hover:text-amber-200 active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-60"
            >
              <span>انضمام</span>
              <ArrowLeft className="h-4 w-4" />
            </button>
          </form>
        </div>
      </section>

      {/* ميزات سريعة */}
      <footer className="animate-fade-up grid w-full max-w-md grid-cols-3 gap-2.5 text-center text-xs text-slate-400">
        <div className="rounded-2xl border border-white/5 bg-white/[0.03] px-2 py-3">
          <div className="mb-1 text-base">⏱️</div>
          <div className="font-semibold text-slate-200">15 ثانية</div>
          <div>لكل سؤال</div>
        </div>
        <div className="rounded-2xl border border-white/5 bg-white/[0.03] px-2 py-3">
          <div className="mb-1 flex justify-center text-amber-400">
            <Sparkles className="h-4 w-4" />
          </div>
          <div className="font-semibold text-slate-200">كارت الخدعة</div>
          <div>احذف إجابتين</div>
        </div>
        <div className="rounded-2xl border border-white/5 bg-white/[0.03] px-2 py-3">
          <div className="mb-1 text-base">⚡</div>
          <div className="font-semibold text-slate-200">السرعة تفوز</div>
          <div>نقاط مضاعفة</div>
        </div>
      </footer>

      {/* اللعب الأوفلاين */}
      <div className="animate-fade-up flex w-full max-w-md flex-col items-center gap-2.5 text-center">
        <p className="text-xs font-bold text-slate-400">
          مفيش نت؟ أو عايز تلعب من غير غرف؟
        </p>
        <div className="flex flex-wrap justify-center gap-2">
          <a
            href="/solo"
            className="rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-4 py-2.5 text-xs font-extrabold text-emerald-200 transition hover:bg-emerald-500/20"
          >
            اللعب الفردي أوفلاين
          </a>
          <a
            href="/local"
            className="rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-4 py-2.5 text-xs font-extrabold text-emerald-200 transition hover:bg-emerald-500/20"
          >
            نفس الجهاز مع أصحابك
          </a>
        </div>
      </div>
    </div>
  );
}
