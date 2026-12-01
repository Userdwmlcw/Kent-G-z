import { randomUUID } from "node:crypto";
import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import path from "node:path";

/** Dosya depolama soyutlaması — üretimde S3/MinIO sürücüsüyle değiştirilebilir */
export interface StorageDriver {
  put(key: string, data: Buffer, contentType: string): Promise<void>;
  get(key: string): Promise<Buffer>;
  delete(key: string): Promise<void>;
  publicUrl(key: string): string;
}

/** Yalnızca güvenli karakterler ve beklenen yapı: issues/2026/12/<uuid>.webp */
const KEY_PATTERN = /^issues\/\d{4}\/\d{2}\/[0-9a-f-]{36}\.(webp|jpg|png)$/;

export function isValidStorageKey(key: string): boolean {
  return KEY_PATTERN.test(key);
}

export function newImageKey(now: Date, extension: "webp" | "jpg" | "png" = "webp"): string {
  const yyyy = String(now.getUTCFullYear());
  const mm = String(now.getUTCMonth() + 1).padStart(2, "0");
  return `issues/${yyyy}/${mm}/${randomUUID()}.${extension}`;
}

export class LocalDiskStorage implements StorageDriver {
  private readonly root: string;
  private readonly urlPrefix: string;

  constructor(rootDir: string, urlPrefix = "/api/v1/media") {
    this.root = path.resolve(rootDir);
    this.urlPrefix = urlPrefix;
  }

  private resolve(key: string): string {
    if (!isValidStorageKey(key)) throw new Error(`Geçersiz depolama anahtarı: ${key}`);
    const full = path.resolve(this.root, key);
    if (!full.startsWith(this.root + path.sep)) throw new Error("Depolama kökü dışına erişim engellendi.");
    return full;
  }

  async put(key: string, data: Buffer, _contentType: string): Promise<void> {
    const full = this.resolve(key);
    await mkdir(path.dirname(full), { recursive: true });
    await writeFile(full, data, { flag: "wx" });
  }

  async get(key: string): Promise<Buffer> {
    return readFile(this.resolve(key));
  }

  async delete(key: string): Promise<void> {
    await rm(this.resolve(key), { force: true });
  }

  publicUrl(key: string): string {
    return `${this.urlPrefix}/${key}`;
  }
}
