import type { AuthResult, SessionUser, UserRole } from "./types";

/**
 * Kısa ömürlü erişim anahtarı sekme kapanınca silinen sessionStorage'da tutulur.
 * Uzun ömürlü yenileme anahtarı ise JavaScript'in okuyamadığı httpOnly + SameSite=Strict çerezdedir;
 * erişim anahtarının süresi dolunca `refreshSession` sessizce yenisini alır.
 */
const KEY = "kentgoz.session";
const EVENT = "kentgoz:session";

export interface Session {
  accessToken: string;
  user: SessionUser;
}

export function readSession(): Session | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = window.sessionStorage.getItem(KEY);
    return raw ? (JSON.parse(raw) as Session) : null;
  } catch {
    return null;
  }
}

export function saveSession(result: AuthResult): Session {
  const session: Session = { accessToken: result.accessToken, user: result.user };
  try {
    window.sessionStorage.setItem(KEY, JSON.stringify(session));
  } catch {
    /* depolama kapalıysa oturum yalnızca bellekte kalır */
  }
  window.dispatchEvent(new Event(EVENT));
  return session;
}

export function clearSession(): void {
  if (typeof window === "undefined") return;
  try {
    window.sessionStorage.removeItem(KEY);
  } catch {
    /* yok say */
  }
  window.dispatchEvent(new Event(EVENT));
}

export function subscribeSession(listener: () => void): () => void {
  window.addEventListener(EVENT, listener);
  window.addEventListener("storage", listener);
  return () => {
    window.removeEventListener(EVENT, listener);
    window.removeEventListener("storage", listener);
  };
}

/** Rol → varsayılan ekran */
export function homeForRole(role: UserRole): string {
  switch (role) {
    case "CITIZEN":
      return "/vatandas";
    case "FIELD_AGENT":
      return "/saha";
    default:
      return "/komuta";
  }
}
