import { createHash } from "node:crypto";
import sharp from "sharp";
import { AppError } from "../../lib/errors.ts";

export interface IncomingFile {
  filename: string;
  buffer: Buffer;
}

export interface ProcessedImage {
  buffer: Buffer;
  mimeType: "image/webp";
  extension: "webp";
  width: number;
  height: number;
  sizeBytes: number;
  sha256: string;
}

type DetectedType = "jpeg" | "png" | "webp";

/** İçerik türünü dosya adına/başlığa değil, sihirli baytlara bakarak belirler */
export function detectImageType(buffer: Buffer): DetectedType | null {
  if (buffer.length >= 3 && buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) return "jpeg";
  if (
    buffer.length >= 8 &&
    buffer.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))
  ) {
    return "png";
  }
  if (
    buffer.length >= 12 &&
    buffer.subarray(0, 4).toString("ascii") === "RIFF" &&
    buffer.subarray(8, 12).toString("ascii") === "WEBP"
  ) {
    return "webp";
  }
  return null;
}

const MAX_DIMENSION = 2048;

/**
 * Fotoğrafı güvenli hâle getirir:
 *  1. Sihirli bayt kontrolü (yalnızca JPEG/PNG/WEBP)
 *  2. EXIF yönüne göre döndürme, ardından WebP olarak yeniden kodlama →
 *     EXIF/GPS/cihaz bilgisi gibi tüm meta veriler silinir (KVKK) ve
 *     "polyglot" (resim kılığında betik) dosyalar etkisiz hâle gelir.
 *  3. En uzun kenar 2048 px ile sınırlandırılır.
 */
export async function processImage(file: IncomingFile): Promise<ProcessedImage> {
  const type = detectImageType(file.buffer);
  if (type === null) {
    throw new AppError("UNSUPPORTED_MEDIA_TYPE", `"${file.filename}" desteklenmeyen bir dosya türü. Yalnızca JPEG, PNG veya WEBP yükleyin.`);
  }
  try {
    const { data, info } = await sharp(file.buffer, { failOn: "error", limitInputPixels: 40_000_000 })
      .rotate()
      .resize({ width: MAX_DIMENSION, height: MAX_DIMENSION, fit: "inside", withoutEnlargement: true })
      .webp({ quality: 82 })
      .toBuffer({ resolveWithObject: true });
    return {
      buffer: data,
      mimeType: "image/webp",
      extension: "webp",
      width: info.width,
      height: info.height,
      sizeBytes: data.length,
      sha256: createHash("sha256").update(data).digest("hex"),
    };
  } catch (error) {
    if (error instanceof AppError) throw error;
    throw new AppError("UNSUPPORTED_MEDIA_TYPE", `"${file.filename}" okunamadı veya bozuk bir görsel.`);
  }
}
