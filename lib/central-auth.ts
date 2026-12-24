import type { Lang } from "@/lib/i18n";

/**
 * Central accounts login (games-accounts-by-m1ckey.vercel.app).
 *
 * Sign-in happens ONLY on the shared accounts page — Khed3a has no in-game
 * login form. Signed-out online entry points link there with `return_to`
 * pointing back at this game (room code preserved in the path when
 * joining); the accounts page bounces back with a one-time token hash in
 * the URL fragment (sb_token_hash + sb_type=magiclink), which we redeem
 * via auth.verifyOtp() so this game gets its OWN independent session —
 * refresh-token rotation here can never revoke the accounts page or the
 * other games. The fragment is stripped from the address bar immediately.
 * A legacy access+refresh token fragment is still accepted as a temporary
 * fallback while the accounts page rolls over.
 */

export const GAME_PUBLIC_ORIGIN = "https://khed3a-by-m1ckey.vercel.app";
export const GAME_PROJECT_HOST =
  "khed3a-by-m1ckey-mickeytech12321s-projects.vercel.app";

export const ACCOUNTS_ORIGIN = (
  process.env.NEXT_PUBLIC_ACCOUNTS_URL ||
  "https://games-accounts-by-m1ckey.vercel.app"
).replace(/\/+$/, "");

/** Production (and its project host) invite links use the public origin;
 * preview deployments keep their own origin so scans land back there. */
export function canonicalGameOrigin(origin: string): string {
  return origin === `https://${GAME_PROJECT_HOST}`
    ? GAME_PUBLIC_ORIGIN
    : origin;
}

/** Only same-game paths survive as a post-login destination. */
export function safeReturnPath(path: string | null | undefined): string {
  if (
    !path?.startsWith("/") ||
    path.startsWith("//") ||
    path.includes("\\") ||
    /[\x00-\x1f\x7f]/.test(path)
  ) {
    return "/online";
  }
  return path;
}

/**
 * Central-login URL that returns to `returnPath` on this game afterwards.
 */
export function centralLoginUrl(
  lang: Lang,
  returnPath: string,
  origin?: string
): string {
  const base =
    origin ||
    (typeof window !== "undefined" ? window.location.origin : GAME_PUBLIC_ORIGIN);
  const back = new URL(safeReturnPath(returnPath), base);
  const url = new URL("/auth", ACCOUNTS_ORIGIN);
  url.searchParams.set("return_to", back.href);
  url.searchParams.set("lang", lang);
  return url.href;
}

/**
 * A central-login handoff from the accounts page.
 * - `token_hash`: new protocol — redeem with auth.verifyOtp() to mint a
 *   session that belongs to THIS game only.
 * - `legacy_session`: old protocol — the accounts page's own access +
 *   refresh tokens, adopted via auth.setSession(). Temporary fallback
 *   only; sharing one refresh token across games lets rotation in one
 *   game revoke the session everywhere.
 */
export type FragmentHandoff =
  | { kind: "token_hash"; token_hash: string; type: "magiclink" }
  | { kind: "legacy_session"; access_token: string; refresh_token: string };

const HANDOFF_PARAMS = [
  "sb_token_hash",
  "sb_type",
  "sb_access_token",
  "sb_refresh_token",
] as const;

function stripHandoffParams(params: URLSearchParams) {
  for (const name of HANDOFF_PARAMS) params.delete(name);
  const rest = params.toString();
  window.history.replaceState(
    null,
    "",
    `${window.location.pathname}${window.location.search}${
      rest ? `#${rest}` : ""
    }`
  );
}

/**
 * Consume a login handed off in the URL fragment by the accounts page.
 * Strips every handoff param from the address bar before anything else
 * can read or leak them — even an incomplete/invalid handoff is removed.
 * Returns the handoff, or null when this is a normal landing.
 */
export function consumeFragmentSession(): FragmentHandoff | null {
  try {
    if (typeof window === "undefined") return null;
    if (!window.location.hash || window.location.hash.length < 2) return null;
    const params = new URLSearchParams(window.location.hash.slice(1));
    if (!HANDOFF_PARAMS.some((name) => params.has(name))) return null;
    const tokenHash = params.get("sb_token_hash");
    const type = params.get("sb_type");
    const access = params.get("sb_access_token");
    const refresh = params.get("sb_refresh_token");
    stripHandoffParams(params);
    if (tokenHash && type === "magiclink") {
      return { kind: "token_hash", token_hash: tokenHash, type: "magiclink" };
    }
    if (access && refresh) {
      return {
        kind: "legacy_session",
        access_token: access,
        refresh_token: refresh,
      };
    }
    return null;
  } catch {
    return null;
  }
}

/**
 * Remove any handed-off login params still sitting in the URL fragment.
 * consumeFragmentSession() strips them at client creation, but the Next.js
 * router can restore the landing URL (hash included) on mount, so useAuth
 * calls this again after mount.
 */
export function stripFragmentSession() {
  try {
    if (typeof window === "undefined") return;
    if (!HANDOFF_PARAMS.some((name) => window.location.hash.includes(name))) {
      return;
    }
    stripHandoffParams(new URLSearchParams(window.location.hash.slice(1)));
  } catch {
    /* ignore */
  }
}

/**
 * Khed3a room codes: 6 chars from the room server alphabet
 * (no I/O/0/1 — matches ROOM_CODE_ALPHABET in the Durable Object worker).
 */
export function normalizeInviteCode(value: string): string {
  return value.trim().toUpperCase().replace(/[^A-Z0-9]/g, "");
}

export function isValidRoomCode(value: string): boolean {
  return /^[A-HJ-NP-Z2-9]{6}$/.test(value);
}

/**
 * The deep link encoded in the room QR code AND the copy-link button —
 * the same signed guest invite link in both. Without `inviteToken` it is
 * the plain account deep link (signed-in join by code, as before); with
 * it, a signed-out guest can join with name + avatar, no account.
 */
export function inviteUrlFor(
  code: string,
  origin?: string,
  inviteToken?: string | null
): string {
  const base =
    origin ||
    (typeof window !== "undefined" ? window.location.origin : GAME_PUBLIC_ORIGIN);
  const normalized = normalizeInviteCode(code);
  const url = `${base}/room/${encodeURIComponent(normalized)}?join=${encodeURIComponent(normalized)}`;
  return inviteToken
    ? `${url}&invite=${encodeURIComponent(inviteToken)}`
    : url;
}

const PENDING_JOIN_KEY = "khed3a-pending-join";
const PENDING_JOIN_MAX_AGE_MS = 60 * 60 * 1000;

/** Remember the room a deep link wants us in, across login redirects. */
export function savePendingJoin(code: string) {
  const normalized = normalizeInviteCode(code);
  if (!isValidRoomCode(normalized)) return;
  try {
    localStorage.setItem(
      PENDING_JOIN_KEY,
      JSON.stringify({ code: normalized, at: Date.now() })
    );
  } catch {
    /* storage unavailable */
  }
}

export function readPendingJoin(): string | null {
  try {
    const raw = localStorage.getItem(PENDING_JOIN_KEY);
    if (!raw) return null;
    const value: unknown = JSON.parse(raw);
    if (!value || typeof value !== "object") return null;
    const { code, at } = value as { code?: unknown; at?: unknown };
    if (typeof code !== "string" || !isValidRoomCode(normalizeInviteCode(code))) {
      return null;
    }
    if (typeof at === "number" && Date.now() - at > PENDING_JOIN_MAX_AGE_MS) {
      clearPendingJoin();
      return null;
    }
    return normalizeInviteCode(code);
  } catch {
    return null;
  }
}

export function clearPendingJoin() {
  try {
    localStorage.removeItem(PENDING_JOIN_KEY);
  } catch {
    /* ignore */
  }
}

const CENTRAL_REDIRECT_KEY = "khed3a-central-redirected";

/**
 * Loop guard for the signed-out deep-link auto-redirect: remember (per tab
 * session) that we already sent this room's visitor to the accounts page,
 * so coming back still signed out shows the sign-in button instead of
 * redirecting forever.
 */
export function markCentralRedirect(code: string) {
  try {
    sessionStorage.setItem(CENTRAL_REDIRECT_KEY, normalizeInviteCode(code));
  } catch {
    /* ignore */
  }
}

export function wasCentralRedirected(code: string): boolean {
  try {
    return (
      sessionStorage.getItem(CENTRAL_REDIRECT_KEY) ===
      normalizeInviteCode(code)
    );
  } catch {
    return false;
  }
}

export function clearCentralRedirect() {
  try {
    sessionStorage.removeItem(CENTRAL_REDIRECT_KEY);
  } catch {
    /* ignore */
  }
}
