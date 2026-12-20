const PLAYER_ID_KEY = "khed3a_player_id";
const PLAYER_NAME_KEY = "khed3a_player_name";
const HOST_ROOM_PREFIX = "khed3a_host_";

function safeSessionStorage(): Storage | null {
  if (typeof window === "undefined") return null;
  try {
    return window.sessionStorage;
  } catch {
    return null;
  }
}

function safeLocalStorage(): Storage | null {
  if (typeof window === "undefined") return null;
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

function generatePlayerId(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return crypto.randomUUID();
  }
  return `p_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 10)}`;
}

/**
 * معرف اللاعب مخزن في sessionStorage للسماح بفتح أكثر من تبويب
 * واختبار اللعبة الجماعية على نفس الجهاز بسهولة.
 */
export function getOrCreatePlayerId(): string {
  const storage = safeSessionStorage();
  if (!storage) return generatePlayerId();

  const existing = storage.getItem(PLAYER_ID_KEY);
  if (existing) return existing;

  const fresh = generatePlayerId();
  storage.setItem(PLAYER_ID_KEY, fresh);
  return fresh;
}

export function getStoredNickname(): string {
  const session = safeSessionStorage();
  const fromSession = session?.getItem(PLAYER_NAME_KEY);
  if (fromSession) return fromSession;

  const local = safeLocalStorage();
  return local?.getItem(PLAYER_NAME_KEY) ?? "";
}

export function saveNickname(name: string): void {
  const trimmed = name.trim();
  safeSessionStorage()?.setItem(PLAYER_NAME_KEY, trimmed);
  safeLocalStorage()?.setItem(PLAYER_NAME_KEY, trimmed);
}

export function markRoomAsHost(roomCode: string): void {
  safeSessionStorage()?.setItem(
    `${HOST_ROOM_PREFIX}${roomCode.trim().toUpperCase()}`,
    "1"
  );
}

export function isRoomMarkedAsHost(roomCode: string): boolean {
  return (
    safeSessionStorage()?.getItem(
      `${HOST_ROOM_PREFIX}${roomCode.trim().toUpperCase()}`
    ) === "1"
  );
}
