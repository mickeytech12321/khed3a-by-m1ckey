"use client";

import { useEffect, useRef, useState } from "react";
import { ChevronDown, ChevronUp, MessageCircle, Send } from "lucide-react";
import { CHAT_MAX_LENGTH, type PresencePlayer } from "@/lib/game";
import { useLang } from "@/lib/i18n";
import type { ChatMessage } from "@/hooks/useCfGameRoom";
import { PlayerAvatar } from "@/components/PlayerAvatar";
import { useAvatarSeeds } from "@/hooks/useAvatarSeeds";

const QUICK_REACTIONS = ["😂", "🔥", "👏", "😱", "🤔", "🎉"] as const;

interface RoomChatProps {
  messages: ChatMessage[];
  players: PresencePlayer[];
  myId: string;
  disabled?: boolean;
  onSend: (text: string) => void;
}

/** شات الغرفة: رسايل اللاعبين في اللوبي ووقت اللعب وبعد النتيجة */
export function RoomChat({
  messages,
  players,
  myId,
  disabled = false,
  onSend,
}: RoomChatProps) {
  const { lang, t } = useLang();
  const [draft, setDraft] = useState("");
  const [open, setOpen] = useState(true);
  const [seenCount, setSeenCount] = useState(messages.length);
  const listRef = useRef<HTMLDivElement | null>(null);
  const avatarSeeds = useAvatarSeeds(players.map((player) => player.id));
  const seedById = new Map(
    players.map((player) => [
      player.id,
      avatarSeeds[player.id] ?? player.avatarSeed,
    ])
  );
  const unread = open ? 0 : Math.max(0, messages.length - seenCount);

  // انزل لآخر رسالة لما الشات مفتوح وتوصل رسالة جديدة
  useEffect(() => {
    if (!open) return;
    setSeenCount(messages.length);
    const list = listRef.current;
    if (list) list.scrollTop = list.scrollHeight;
  }, [messages.length, open]);

  const submit = () => {
    const text = draft.trim();
    if (!text || disabled) return;
    onSend(text);
    setDraft("");
  };

  return (
    <section className="overflow-hidden rounded-3xl border border-white/10 bg-[#121629]/85 shadow-2xl shadow-black/40 backdrop-blur-xl">
      <button
        type="button"
        onClick={() => setOpen((value) => !value)}
        aria-expanded={open}
        className="flex w-full cursor-pointer items-center gap-2 px-4 py-3 text-start"
      >
        <MessageCircle className="h-4 w-4 text-violet-400" />
        <span className="flex-1 text-sm font-extrabold text-white">
          {t("chat.title")}
        </span>
        {unread > 0 && (
          <span className="rounded-full bg-fuchsia-500 px-2 py-0.5 text-[11px] font-black text-white">
            {unread}
          </span>
        )}
        {open ? (
          <ChevronUp className="h-4 w-4 text-slate-400" />
        ) : (
          <ChevronDown className="h-4 w-4 text-slate-400" />
        )}
      </button>

      {open && (
        <div className="space-y-3 px-4 pb-4">
          <div
            ref={listRef}
            className="max-h-52 space-y-2 overflow-y-auto pe-1"
            aria-live="polite"
          >
            {messages.length === 0 ? (
              <p className="py-3 text-center text-xs font-semibold text-slate-400">
                {t("chat.empty")}
              </p>
            ) : (
              messages.map((message) => {
                const mine = message.userId === myId;
                return (
                  <div
                    key={message.id}
                    className={`flex items-end gap-2 ${
                      mine ? "flex-row-reverse" : ""
                    }`}
                  >
                    <PlayerAvatar
                      name={message.name}
                      seed={seedById.get(message.userId)}
                      className="h-7 w-7 text-[11px]"
                    />
                    <div
                      className={`max-w-[78%] rounded-2xl px-3 py-2 ${
                        mine
                          ? "rounded-ee-md bg-violet-500/25 text-white"
                          : "rounded-es-md bg-white/[0.06] text-slate-100"
                      }`}
                    >
                      <p className="flex items-baseline gap-2 text-[11px] font-bold text-slate-400">
                        <span>{mine ? t("game.you") : message.name}</span>
                        <span dir="ltr">
                          {new Date(message.at).toLocaleTimeString(
                            lang === "ar" ? "ar-EG" : "en-GB",
                            { hour: "2-digit", minute: "2-digit" }
                          )}
                        </span>
                      </p>
                      <p dir="auto" className="break-words text-sm font-semibold leading-snug">
                        {message.text}
                      </p>
                    </div>
                  </div>
                );
              })
            )}
          </div>

          <div className="flex items-center gap-1">
            {QUICK_REACTIONS.map((emoji) => (
              <button
                key={emoji}
                type="button"
                disabled={disabled}
                onClick={() => onSend(emoji)}
                aria-label={emoji}
                className="cursor-pointer rounded-xl px-1.5 py-1 text-base transition hover:bg-white/10 active:scale-90 disabled:cursor-not-allowed disabled:opacity-40"
              >
                {emoji}
              </button>
            ))}
          </div>

          <form
            className="flex items-center gap-2"
            onSubmit={(event) => {
              event.preventDefault();
              submit();
            }}
          >
            <input
              value={draft}
              onChange={(event) => setDraft(event.target.value)}
              maxLength={CHAT_MAX_LENGTH}
              disabled={disabled}
              placeholder={t("chat.placeholder")}
              aria-label={t("chat.placeholder")}
              className="min-h-[44px] flex-1 rounded-2xl border border-white/10 bg-white/[0.04] px-3.5 text-sm font-semibold text-white outline-none transition placeholder:text-slate-500 focus:border-violet-400/60 disabled:opacity-50"
            />
            <button
              type="submit"
              disabled={disabled || !draft.trim()}
              className="inline-flex min-h-[44px] cursor-pointer items-center gap-1.5 rounded-2xl bg-gradient-to-l from-violet-600 to-fuchsia-600 px-4 text-sm font-extrabold text-white shadow-lg shadow-violet-600/25 transition hover:brightness-110 active:scale-95 disabled:cursor-not-allowed disabled:opacity-40"
            >
              <Send className="h-4 w-4 rtl:-scale-x-100" />
              <span>{t("chat.send")}</span>
            </button>
          </form>
        </div>
      )}
    </section>
  );
}
