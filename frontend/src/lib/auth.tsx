import { useCallback, useSyncExternalStore } from "react";
import { api, API_BASE } from "./api";
import { clearSession, readSession, saveSession, subscribeSession, type Session } from "./session";
import type { AuthResult } from "./types";

let cachedRaw: string | null | undefined;
let cachedSession: Session | null = null;

function getSnapshot(): Session | null {
  const current = readSession();
  const raw = current ? current.accessToken : null;
  if (raw !== cachedRaw) {
    cachedRaw = raw;
    cachedSession = current;
  }
  return cachedSession;
}

const getServerSnapshot = (): Session | null => null;

/** Oturum durumu — sessionStorage ile senkron; sunucu render'ında daima null */
export function useSession(): {
  session: Session | null;
  login: (email: string, password: string) => Promise<Session>;
  register: (input: { fullName: string; email: string; password: string; kvkkConsent: true }) => Promise<Session>;
  logout: () => void;
} {
  const session = useSyncExternalStore(subscribeSession, getSnapshot, getServerSnapshot);

  const login = useCallback(async (email: string, password: string) => {
    const result = await api<AuthResult>("/auth/login", { body: { email, password }, anonymous: true });
    return saveSession(result);
  }, []);

  const register = useCallback(
    async (input: { fullName: string; email: string; password: string; kvkkConsent: true }) => {
      const result = await api<AuthResult>("/auth/register", { body: input, anonymous: true });
      return saveSession(result);
    },
    [],
  );

  const logout = useCallback(() => {
    // Yenileme anahtarı ailesini sunucuda da iptal et (çerez httpOnly olduğu için yalnızca sunucu silebilir)
    void fetch(`${API_BASE}/auth/logout`, { method: "POST", credentials: "same-origin" }).catch(() => undefined);
    clearSession();
  }, []);

  return { session, login, register, logout };
}

/** Bileşen istemcide hidrasyonunu tamamladı mı (sessionStorage okumadan önce beklemek için) */
export function useHydrated(): boolean {
  return useSyncExternalStore(
    () => () => {},
    () => true,
    () => false,
  );
}
