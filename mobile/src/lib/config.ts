import Constants from "expo-constants";
import { SecureStorage as SecureStore } from "./storage";

const SERVER_KEY = "kentgoz.server";
const MODE_KEY = "kentgoz.mode";

/**
 * Çalışma modu.
 *  - "demo": sunucu gerekmez; API çağrıları cihaz içindeki demo sunucusu tarafından yanıtlanır (varsayılan).
 *  - "server": bilgisayarda/sunucuda çalışan gerçek KentGöz API'sine bağlanılır.
 */
export type Mode = "demo" | "server";
let mode: Mode | null = null;

export function getMode(): Mode {
  mode ??= SecureStore.getItem(MODE_KEY) === "server" ? "server" : "demo";
  return mode;
}

export async function setMode(next: Mode): Promise<void> {
  mode = next;
  await SecureStore.setItemAsync(MODE_KEY, next);
}

export const isDemo = (): boolean => getMode() === "demo";

const SAMPLES_KEY = "kentgoz.demoSamples";

/** Çevrimdışı demoda geçmiş örnek kayıtlar yüklensin mi (varsayılan: hayır, temiz başlangıç) */
export const getDemoSamples = (): boolean => SecureStore.getItem(SAMPLES_KEY) === "1";
export async function setDemoSamples(on: boolean): Promise<void> {
  await SecureStore.setItemAsync(SAMPLES_KEY, on ? "1" : "0");
}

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
export const absolute = (path: string): string => (/^[a-z][a-z0-9+.-]*:/i.test(path) ? path : `${getServer()}${path}`);
