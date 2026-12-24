"use client";

/** Live inline hint under a join-name field (2–20 chars). */
import { useLang } from "@/lib/i18n";

export function NameHint({ id, value }: { id: string; value: string }) {
  const { t } = useLang();
  const count = value.trim().length;
  const state = count >= 20 ? "max" : count >= 2 ? "ok" : "short";
  return (
    <p
      id={id}
      aria-live="polite"
      className={`text-xs font-bold ${
        state === "ok"
          ? "text-emerald-300"
          : state === "max"
            ? "text-amber-300"
            : "text-slate-400"
      }`}
    >
      {state === "ok" ? "✓ " : ""}
      {t(
        state === "max"
          ? "room.nameHintMax"
          : state === "ok"
            ? "room.nameHintOk"
            : "room.nameHintShort",
        { count: Math.min(count, 20) }
      )}
    </p>
  );
}
