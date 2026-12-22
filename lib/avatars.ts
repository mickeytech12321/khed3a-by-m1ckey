import { ACCOUNTS_ORIGIN } from "@/lib/central-auth";

/**
 * Shared profile-picture resolution for the m1ckey games (pilot:
 * Question Roulette).
 *
 * The unified `profiles.avatar_seed` holds either one of the six cartoon
 * portraits (`portrait-1` … `portrait-6`, chosen on the central accounts
 * page) or a legacy badge-colour id (`cobalt`/`violet`/`lime`/`amber`,
 * the column default). Portrait files live in exactly one place — the
 * accounts page's `/avatars/cartoon/portrait-N.webp` — so every game
 * renders the same picture for the same seed without copying binaries
 * around. Keep the id list in sync with the accounts page.
 */

export const PROFILE_PORTRAIT_IDS = [
  "portrait-1",
  "portrait-2",
  "portrait-3",
  "portrait-4",
  "portrait-5",
  "portrait-6",
] as const;

/** Legacy badge seeds -> Tailwind background class (accounts-page palette). */
export const LEGACY_BADGE_CLASSES: Record<string, string> = {
  cobalt: "bg-blue-600",
  violet: "bg-purple-600",
  lime: "bg-lime-600",
  amber: "bg-amber-600",
};

export function isPortraitSeed(seed: string | null | undefined): boolean {
  return (
    typeof seed === "string" &&
    (PROFILE_PORTRAIT_IDS as readonly string[]).includes(seed)
  );
}

/** Absolute portrait URL on the accounts origin, or null for badge/no seed. */
export function profilePortraitUrl(
  seed: string | null | undefined
): string | null {
  return isPortraitSeed(seed)
    ? `${ACCOUNTS_ORIGIN}/avatars/cartoon/${seed}.webp`
    : null;
}

/** Badge background class for a seed without a portrait picture. */
export function avatarBadgeClass(seed: string | null | undefined): string {
  return (seed && LEGACY_BADGE_CLASSES[seed]) || "bg-violet-600";
}

/** First visible character of a display name, for the initials fallback. */
export function avatarInitial(name: string | null | undefined): string {
  const first = [...(name ?? "").trim()][0];
  return first ? first.toUpperCase() : "?";
}
