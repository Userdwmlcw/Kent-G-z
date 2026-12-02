import { clearSession, readSession, saveSession } from "./session";
import type { AuthResult } from "./types";

/** Backend'in standart yanıt zarfı */
type Envelope<T> =
  | { success: true; data: T }
  | { success: false; error: { code: string; message: string; details?: Array<{ field: string; issue: string }> } };

export class ApiError extends Error {
  readonly code: string;
  readonly status: number;
  readonly details: Array<{ field: string; issue: string }>;

  constructor(status: number, code: string, message: string, details: Array<{ field: string; issue: string }> = []) {
    super(message);
    this.name = "ApiError";
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

export const API_BASE = "/api/v1";

interface RequestOptions {
  method?: "GET" | "POST" | "PATCH" | "DELETE";
  body?: unknown;
  form?: FormData;
  headers?: Record<string, string>;
  /** Oturum anahtarı eklenmesin (herkese açık uçlar) */
  anonymous?: boolean;
  signal?: AbortSignal;
}

let refreshing: Promise<boolean> | null = null;

/**
 * Erişim anahtarının süresi dolduğunda httpOnly çerezdeki yenileme anahtarıyla yeni anahtar alır.
 * Aynı anda gelen 401'ler tek bir yenileme isteğini paylaşır (yenileme anahtarı tek kullanımlıktır).
 */
export function refreshSession(): Promise<boolean> {
  refreshing ??= (async () => {
    try {
      const response = await fetch(`${API_BASE}/auth/refresh`, { method: "POST", credentials: "same-origin" });
      if (!response.ok) return false;
      const payload = (await response.json()) as Envelope<AuthResult>;
      if (!payload.success) return false;
      saveSession(payload.data);
      return true;
    } catch {
      return false;
    } finally {
      setTimeout(() => (refreshing = null), 0);
    }
  })();
  return refreshing;
}

/** 401 alındığında oturumu temizleyip giriş sayfasına yönlendirir */
function handleUnauthorized(): void {
  clearSession();
  if (typeof window !== "undefined" && !window.location.pathname.startsWith("/giris")) {
    const next = encodeURIComponent(window.location.pathname);
    // React dışı modül: tam sayfa yönlendirme önbellekteki tüm oturumlu verileri de temizler
    window.location.assign(`/giris?next=${next}&expired=1`);
  }
}

export async function api<T>(path: string, options: RequestOptions = {}, retried = false): Promise<T> {
  const headers: Record<string, string> = { Accept: "application/json", ...options.headers };
  const session = options.anonymous ? null : readSession();
  if (session) headers.Authorization = `Bearer ${session.accessToken}`;

  let body: BodyInit | undefined;
  if (options.form) body = options.form;
  else if (options.body !== undefined) {
    headers["Content-Type"] = "application/json";
    body = JSON.stringify(options.body);
  }

  let response: Response;
  try {
    response = await fetch(`${API_BASE}${path}`, {
      method: options.method ?? (body ? "POST" : "GET"),
      headers,
      body,
      signal: options.signal,
      credentials: "same-origin",
    });
  } catch (error) {
    if ((error as Error).name === "AbortError") throw error;
    throw new ApiError(0, "NETWORK_ERROR", "Sunucuya ulaşılamadı. İnternet bağlantınızı kontrol edin.");
  }

  let payload: Envelope<T> | null;
  try {
    payload = (await response.json()) as Envelope<T>;
  } catch {
    payload = null;
  }

  if (!payload) {
    throw new ApiError(response.status, "BAD_RESPONSE", `Sunucudan beklenmeyen yanıt (HTTP ${response.status}).`);
  }
  if (!payload.success) {
    if (response.status === 401 && session) {
      if (!retried && (await refreshSession())) return api<T>(path, options, true);
      handleUnauthorized();
    }
    throw new ApiError(response.status, payload.error.code, payload.error.message, payload.error.details ?? []);
  }
  return payload.data;
}

/** Kimlik doğrulamalı görseli blob olarak indirir (img etiketi Authorization başlığı gönderemez) */
export async function fetchAuthorizedBlob(url: string, signal?: AbortSignal, retried = false): Promise<Blob> {
  const session = readSession();
  const response = await fetch(url, {
    headers: session ? { Authorization: `Bearer ${session.accessToken}` } : {},
    signal,
  });
  if (response.status === 401 && !retried && (await refreshSession())) return fetchAuthorizedBlob(url, signal, true);
  if (!response.ok) throw new ApiError(response.status, "MEDIA_ERROR", "Görsel yüklenemedi.");
  return response.blob();
}

export function errorMessage(error: unknown): string {
  if (error instanceof ApiError) {
    if (error.details.length > 0) {
      return `${error.message} (${error.details.map((d) => d.issue).join(", ")})`;
    }
    return error.message;
  }
  if (error instanceof Error) return error.message;
  return "Beklenmeyen bir hata oluştu.";
}
