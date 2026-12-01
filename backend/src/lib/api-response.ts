/**
 * Tüm API yanıtlarının ortak zarfı:
 *   { success: true,  data: T }
 *   { success: false, error: { code, message, details? } }
 */
export interface ApiError {
  code: string;
  message: string;
  /** Yalnızca doğrulama hatalarında: alan bazlı ayrıntılar */
  details?: ReadonlyArray<{ field: string; issue: string }>;
}

export type ApiResponse<T> =
  | { success: true; data: T; error?: never }
  | { success: false; data?: never; error: ApiError };

export function ok<T>(data: T): ApiResponse<T> {
  return { success: true, data };
}

export function fail(error: ApiError): ApiResponse<never> {
  return { success: false, error };
}
