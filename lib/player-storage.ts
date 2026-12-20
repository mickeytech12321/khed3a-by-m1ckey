const PLAYER_NAME_KEY = "khed3a_player_name";
const ROOM_NAME_PREFIX = "khed3a_room_name_";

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

/**
 * الاسم المفضل للاعب (يُستخدم كقيمة ابتدائية عند إنشاء الغرف أو الانضمام).
 * هوية اللاعب الأونلاين نفسها هي حساب Supabase، وليست قيمة محلية.
 */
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

/**
 * الاسم الذي دخل به اللاعب غرفة معينة في هذا التبويب، حتى يعيد الدخول
 * تلقائياً عند تحديث الصفحة دون إعادة كتابة الاسم.
 */
export function getRoomDisplayName(roomCode: string): string {
  const code = roomCode.trim().toUpperCase();
  if (!code) return "";
  return safeSessionStorage()?.getItem(`${ROOM_NAME_PREFIX}${code}`) ?? "";
}

export function saveRoomDisplayName(roomCode: string, name: string): void {
  const code = roomCode.trim().toUpperCase();
  if (!code) return;
  safeSessionStorage()?.setItem(`${ROOM_NAME_PREFIX}${code}`, name.trim());
}
