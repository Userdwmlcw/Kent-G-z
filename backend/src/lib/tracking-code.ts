import { randomInt } from "node:crypto";

/** Karışıklık yaratan karakterler (0/O, 1/I/L) çıkarılmış Crockford benzeri alfabe */
const ALPHABET = "23456789ABCDEFGHJKMNPQRSTUVWXYZ";

/**
 * Vatandaşa gösterilen takip kodu: KG-26-7QF3KM2A
 * 8 karakter × 31 sembol ≈ 8,5 × 10^11 kombinasyon/yıl → çakışma olasılığı ihmal edilebilir;
 * yine de veritabanında UNIQUE kısıtı vardır.
 */
export function generateTrackingCode(now: Date = new Date()): string {
  const year = String(now.getUTCFullYear()).slice(-2);
  let body = "";
  for (let i = 0; i < 8; i++) body += ALPHABET[randomInt(ALPHABET.length)];
  return `KG-${year}-${body}`;
}
