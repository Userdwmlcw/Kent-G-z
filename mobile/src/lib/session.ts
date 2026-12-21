import { SecureStorage as SecureStore } from "./storage";
import { useSyncExternalStore } from "react";
import type { SessionUser, UserRole } from "./types";

/**
 * Oturum: kısa ömürlü erişim anahtarı bellekte, yenileme anahtarı ve kullanıcı bilgisi cihazın güvenli
 * deposunda (iOS Keychain / Android Keystore). Uygulama yeniden açıldığında yenileme anahtarıyla
 * sessizce yeni erişim anahtarı alınır.
 */
export interface Session {
  accessToken: string | null;
  refreshToken: string;
  user: SessionUser;
}

const KEY = "kentgoz.session";
let session: Session | null = null;
let loaded = false;
const listeners = new Set<() => void>();

function emit(): void {
  for (const l of listeners) l();
}

export function loadSession(): Session | null {
  if (!loaded) {
    loaded = true;
    try {
      const raw = SecureStore.getItem(KEY);
      if (raw) {
        const stored = JSON.parse(raw) as Omit<Session, "accessToken">;
        session = { ...stored, accessToken: null };
      }
    } catch {
      session = null;
    }
  }
  return session;
}

export function getSession(): Session | null {
  return loadSession();
}

export async function saveSession(next: Session): Promise<void> {
  session = next;
  await SecureStore.setItemAsync(KEY, JSON.stringify({ refreshToken: next.refreshToken, user: next.user }));
  emit();
}

export async function clearSession(): Promise<void> {
  session = null;
  await SecureStore.deleteItemAsync(KEY);
  emit();
}

export function useSession(): Session | null {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    loadSession,
  );
}

/** Rol → başlangıç ekranı */
export function homeForRole(role: UserRole): "/vatandas" | "/saha" | "/merkez" {
  if (role === "CITIZEN") return "/vatandas";
  if (role === "FIELD_AGENT") return "/saha";
  return "/merkez";
}
