/**
 * Guest QR join identity, kept on this device only.
 *
 * A guest seat is issued by the room server (guestId + signed guestToken)
 * and stored per room so a refresh/reconnect restores the same seat while
 * the room is alive — invite expiry/revoke never affects a guest already
 * inside. The device id is a random per-browser id sent with guest joins
 * (and account joins) so a host kick can ban rejoin attempts by device.
 */

export interface GuestSession {
  guestId: string;
  guestToken: string;
  displayName: string;
  avatarSeed: string;
}

const GUEST_KEY_PREFIX = "khed3a-guest-";
const DEVICE_KEY = "khed3a-device-id";

export function getDeviceId(): string {
  try {
    const existing = localStorage.getItem(DEVICE_KEY);
    if (existing) return existing;
    const id =
      typeof crypto !== "undefined" && "randomUUID" in crypto
        ? crypto.randomUUID()
        : `dev-${Date.now()}-${Math.random().toString(36).slice(2)}`;
    localStorage.setItem(DEVICE_KEY, id);
    return id;
  } catch {
    return "";
  }
}

export function saveGuestSession(code: string, session: GuestSession) {
  try {
    localStorage.setItem(
      `${GUEST_KEY_PREFIX}${code.toUpperCase()}`,
      JSON.stringify(session)
    );
  } catch {
    /* storage unavailable */
  }
}

export function readGuestSession(code: string): GuestSession | null {
  try {
    const raw = localStorage.getItem(
      `${GUEST_KEY_PREFIX}${code.toUpperCase()}`
    );
    if (!raw) return null;
    const value: unknown = JSON.parse(raw);
    if (!value || typeof value !== "object") return null;
    const { guestId, guestToken, displayName, avatarSeed } = value as Record<
      string,
      unknown
    >;
    if (
      typeof guestId !== "string" ||
      !guestId.startsWith("guest:") ||
      typeof guestToken !== "string" ||
      !guestToken
    ) {
      return null;
    }
    return {
      guestId,
      guestToken,
      displayName: typeof displayName === "string" ? displayName : "ضيف",
      avatarSeed: typeof avatarSeed === "string" ? avatarSeed : "portrait-1",
    };
  } catch {
    return null;
  }
}

export function clearGuestSession(code: string) {
  try {
    localStorage.removeItem(`${GUEST_KEY_PREFIX}${code.toUpperCase()}`);
  } catch {
    /* ignore */
  }
}
