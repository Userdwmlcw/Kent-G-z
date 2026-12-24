import { apiBase, getDemoSamples, isDemo } from "./config";
import { configureDemo, demoLogin, demoRegister, handle as demoHandle, setAccountPersistence, type StoredAccount } from "./demo/server";
import { ApiError } from "./errors";
import { queryClient } from "./query-client";
import { SecureStorage } from "./storage";
import { clearSession, getSession, saveSession } from "./session";
import type { AuthResult, SessionUser } from "./types";

export { ApiError };

type Envelope<T> =
  | { success: true; data: T }
  | { success: false; error: { code: string; message: string; details?: { field: string; issue: string }[] } };

type AuthWithRefresh = AuthResult & { refreshToken: string | null };

const CLIENT_HEADERS = { "X-Client": "mobile", Accept: "application/json" };
let refreshing: Promise<boolean> | null = null;

async function parse<T>(response: Response): Promise<T> {
  let payload: Envelope<T> | null;
  try {
    payload = (await response.json()) as Envelope<T>;
  } catch {
    throw new ApiError(response.status, "BAD_RESPONSE", `Sunucudan beklenmeyen yanıt (HTTP ${response.status}).`);
  }
  if (!payload.success) throw new ApiError(response.status, payload.error.code, payload.error.message);
  return payload.data;
}

async function send(url: string, init: RequestInit): Promise<Response> {
  try {
    return await fetch(url, init);
  } catch {
    throw new ApiError(0, "NETWORK_ERROR", "Sunucuya ulaşılamadı. Telefon ile bilgisayar aynı Wi-Fi ağında mı, sunucu adresi doğru mu?");
  }
}

/** Yenileme anahtarıyla yeni erişim anahtarı alır (eşzamanlı istekler tek yenilemeyi paylaşır) */
export function refreshSession(): Promise<boolean> {
  if (isDemo()) return Promise.resolve(!!getSession());
  refreshing ??= (async () => {
    const current = getSession();
    if (!current) return false;
    try {
      const response = await send(`${apiBase()}/auth/refresh`, {
        method: "POST",
        headers: { ...CLIENT_HEADERS, "Content-Type": "application/json" },
        body: JSON.stringify({ refreshToken: current.refreshToken }),
      });
      if (response.status === 401) {
        await clearSession();
        return false;
      }
      const data = await parse<AuthWithRefresh>(response);
      await saveSession({ accessToken: data.accessToken, refreshToken: data.refreshToken ?? current.refreshToken, user: data.user });
      return true;
    } catch {
      return false;
    } finally {
      refreshing = null;
    }
  })();
  return refreshing;
}

export async function authHeaders(): Promise<Record<string, string>> {
  if (isDemo()) return {};
  let s = getSession();
  if (s && !s.accessToken) {
    await refreshSession();
    s = getSession();
  }
  return s?.accessToken ? { Authorization: `Bearer ${s.accessToken}` } : {};
}

interface Options {
  method?: "GET" | "POST";
  body?: unknown;
  form?: FormData;
  anonymous?: boolean;
  headers?: Record<string, string>;
}

// ── Çevrimdışı demo ──
const pause = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** RN FormData → düz nesne: metin alanları değer, dosya alanları URI listesi olur */
function formToObject(form: FormData): Record<string, unknown> {
  const rn = form as unknown as { getParts?: () => { fieldName: string; string?: string; uri?: string }[] };
  // React Native: getParts(); tarayıcı (Expo web): standart entries()
  const parts = rn.getParts
    ? rn.getParts()
    : [...(form as unknown as { entries: () => Iterable<[string, unknown]> }).entries()].map(([fieldName, v]) =>
        typeof v === "string" ? { fieldName, string: v } : { fieldName, uri: (v as { uri?: string }).uri ?? "web-file" },
      );
  const out: Record<string, unknown> = {};
  for (const p of parts) {
    if (p.uri !== undefined) {
      const list = (out[p.fieldName] as string[] | undefined) ?? [];
      list.push(p.uri);
      out[p.fieldName] = list;
    } else out[p.fieldName] = p.string;
  }
  return out;
}

let demoConfigured = false;
/** Demo seçeneklerini (örnek veri var/yok) ilk kullanımda cihaz ayarından okur */
// Kayıtlı demo hesapları güvenli depoda: her hesap ayrı anahtarda (iOS'ta tek değerin 2 KB sınırı aşılmasın diye)
const ACCOUNT_COUNT_KEY = "kentgoz.demoAccounts.count";
const accountKey = (i: number) => `kentgoz.demoAccount.${i}`;
const demoAccountStore = {
  load(): StoredAccount[] {
    const n = Number(SecureStorage.getItem(ACCOUNT_COUNT_KEY) ?? 0);
    const out: StoredAccount[] = [];
    for (let i = 0; i < n; i++) {
      try {
        const raw = SecureStorage.getItem(accountKey(i));
        if (raw) out.push(JSON.parse(raw) as StoredAccount);
      } catch {
        // bozuk kayıt atlanır
      }
    }
    return out;
  },
  save(accounts: StoredAccount[]): void {
    accounts.forEach((a, i) => void SecureStorage.setItemAsync(accountKey(i), JSON.stringify(a)));
    void SecureStorage.setItemAsync(ACCOUNT_COUNT_KEY, String(accounts.length));
  },
};

function prepareDemo(): void {
  if (demoConfigured) return;
  setAccountPersistence(demoAccountStore);
  configureDemo({ samples: getDemoSamples() });
  demoConfigured = true;
}

async function demoApi<T>(path: string, options: Options): Promise<T> {
  prepareDemo();
  // Ağ gecikmesi taklidi: yükleniyor durumları sunumda da görünür
  await pause(options.method === "POST" || options.body !== undefined || options.form ? 350 : 120);
  const body = options.form ? formToObject(options.form) : ((options.body as Record<string, unknown> | undefined) ?? {});
  const method = options.method ?? (options.form || options.body !== undefined ? "POST" : "GET");
  // Yanıt kopyalanır: React Query önbelleği ile demo durumu birbirini değiştirmesin
  return JSON.parse(JSON.stringify(demoHandle({ method, path, body, user: getSession()?.user ?? null }))) as T;
}

async function demoSession(user: SessionUser): Promise<void> {
  await pause(300);
  queryClient.clear();
  await saveSession({ accessToken: "demo", refreshToken: "demo", user });
}

export async function api<T>(path: string, options: Options = {}, retried = false): Promise<T> {
  if (isDemo()) return demoApi<T>(path, options);
  const headers: Record<string, string> = { ...CLIENT_HEADERS, ...options.headers, ...(options.anonymous ? {} : await authHeaders()) };
  let body: FormData | string | undefined;
  if (options.form) body = options.form;
  else if (options.body !== undefined) {
    headers["Content-Type"] = "application/json";
    body = JSON.stringify(options.body);
  }
  const response = await send(`${apiBase()}${path}`, { method: options.method ?? (body ? "POST" : "GET"), headers, body });
  if (response.status === 401 && !options.anonymous && !retried && (await refreshSession())) return api<T>(path, options, true);
  return parse<T>(response);
}

export async function login(email: string, password: string): Promise<void> {
  if (isDemo()) {
    prepareDemo();
    return demoSession(demoLogin(email, password));
  }
  const data = await api<AuthWithRefresh>("/auth/login", { body: { email, password }, anonymous: true });
  if (!data.refreshToken) throw new ApiError(500, "NO_REFRESH", "Sunucu mobil oturum anahtarı vermedi; backend sürümünü güncelleyin.");
  await saveSession({ accessToken: data.accessToken, refreshToken: data.refreshToken, user: data.user });
}

export async function register(input: { fullName: string; email: string; password: string }): Promise<void> {
  if (isDemo()) {
    prepareDemo();
    return demoSession(demoRegister(input));
  }
  const data = await api<AuthWithRefresh>("/auth/register", { body: { ...input, kvkkConsent: true }, anonymous: true });
  if (!data.refreshToken) throw new ApiError(500, "NO_REFRESH", "Sunucu mobil oturum anahtarı vermedi.");
  await saveSession({ accessToken: data.accessToken, refreshToken: data.refreshToken, user: data.user });
}

export async function logout(): Promise<void> {
  const s = getSession();
  if (s && !isDemo()) {
    void send(`${apiBase()}/auth/logout`, {
      method: "POST",
      headers: { ...CLIENT_HEADERS, "Content-Type": "application/json" },
      body: JSON.stringify({ refreshToken: s.refreshToken }),
    }).catch(() => undefined);
  }
  await clearSession();
  // Bir sonraki kullanıcı öncekinin verisini görmesin
  queryClient.clear();
}

export async function ping(): Promise<boolean> {
  try {
    const r = await fetch(`${apiBase().replace(/\/api\/v1$/, "")}/health`);
    return r.ok;
  } catch {
    return false;
  }
}

export function errorMessage(error: unknown): string {
  if (error instanceof Error) return error.message;
  return "Beklenmeyen bir hata oluştu.";
}
