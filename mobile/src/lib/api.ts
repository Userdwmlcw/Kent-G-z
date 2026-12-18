import { apiBase } from "./config";
import { clearSession, getSession, saveSession } from "./session";
import type { AuthResult } from "./types";

type Envelope<T> =
  | { success: true; data: T }
  | { success: false; error: { code: string; message: string; details?: { field: string; issue: string }[] } };

export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
  ) {
    super(message);
    this.name = "ApiError";
  }
}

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

export async function api<T>(path: string, options: Options = {}, retried = false): Promise<T> {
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
  const data = await api<AuthWithRefresh>("/auth/login", { body: { email, password }, anonymous: true });
  if (!data.refreshToken) throw new ApiError(500, "NO_REFRESH", "Sunucu mobil oturum anahtarı vermedi; backend sürümünü güncelleyin.");
  await saveSession({ accessToken: data.accessToken, refreshToken: data.refreshToken, user: data.user });
}

export async function register(input: { fullName: string; email: string; password: string }): Promise<void> {
  const data = await api<AuthWithRefresh>("/auth/register", { body: { ...input, kvkkConsent: true }, anonymous: true });
  if (!data.refreshToken) throw new ApiError(500, "NO_REFRESH", "Sunucu mobil oturum anahtarı vermedi.");
  await saveSession({ accessToken: data.accessToken, refreshToken: data.refreshToken, user: data.user });
}

export async function logout(): Promise<void> {
  const s = getSession();
  if (s) {
    void send(`${apiBase()}/auth/logout`, {
      method: "POST",
      headers: { ...CLIENT_HEADERS, "Content-Type": "application/json" },
      body: JSON.stringify({ refreshToken: s.refreshToken }),
    }).catch(() => undefined);
  }
  await clearSession();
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
