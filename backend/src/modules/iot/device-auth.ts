import { timingSafeEqual } from "node:crypto";
import type { FastifyRequest, preHandlerHookHandler } from "fastify";
import { AppError } from "../../lib/errors.ts";

function safeEqual(a: string, b: string): boolean {
  const x = Buffer.from(a);
  const y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
}

/**
 * Makine-makine kimlik doğrulama: sensör ağ geçidi ve drone yer istasyonu `X-Device-Key`
 * başlığıyla gelir. Anahtar sabit zamanlı karşılaştırılır; kullanıcı JWT'si bu uçlarda geçmez.
 */
export function requireDeviceKey(expected: () => string): preHandlerHookHandler {
  return async function deviceGuard(request: FastifyRequest) {
    const key = request.headers["x-device-key"];
    if (typeof key !== "string" || !safeEqual(key, expected())) {
      throw new AppError("UNAUTHORIZED", "Geçersiz cihaz anahtarı.");
    }
  };
}
