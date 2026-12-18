import Constants from "expo-constants";
import * as SecureStore from "expo-secure-store";

const SERVER_KEY = "kentgoz.server";

/**
 * API sunucusu adresi.
 *
 * Geliştirmede telefon, Expo geliştirme sunucusunun çalıştığı bilgisayara bağlanır; backend de aynı
 * bilgisayarda 8000 portundadır. Bu yüzden varsayılan adres `hostUri`'den türetilir
 * (ör. 192.168.1.42:8081 → http://192.168.1.42:8000). Kullanıcı giriş ekranından değiştirebilir.
 */
export function defaultServer(): string {
  const host = Constants.expoConfig?.hostUri?.split(":")[0];
  if (host && host !== "localhost" && host !== "127.0.0.1") return `http://${host}:8000`;
  return "http://192.168.1.10:8000";
}

let current: string | null = null;

export function normalizeServer(input: string): string {
  let s = input.trim().replace(/\/+$/, "");
  if (!/^https?:\/\//i.test(s)) s = `http://${s}`;
  if (!/:\d+$/.test(s.replace(/^https?:\/\//i, "")) && s.startsWith("http://")) s = `${s}:8000`;
  return s;
}

export function getServer(): string {
  current ??= SecureStore.getItem(SERVER_KEY) ?? defaultServer();
  return current;
}

export async function setServer(value: string): Promise<string> {
  current = normalizeServer(value);
  await SecureStore.setItemAsync(SERVER_KEY, current);
  return current;
}

export const apiBase = (): string => `${getServer()}/api/v1`;
/** `/api/v1/media/...` gibi göreli adresi tam adrese çevirir */
export const absolute = (path: string): string => (path.startsWith("http") ? path : `${getServer()}${path}`);
