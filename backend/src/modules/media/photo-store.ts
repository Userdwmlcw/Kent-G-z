import { processImage, type IncomingFile, type ProcessedImage } from "./image-processing.ts";
import { newImageKey, type StorageDriver } from "./storage.ts";

export interface StoredPhoto extends Omit<ProcessedImage, "buffer"> {
  storageKey: string;
}

/**
 * Fotoğrafları işleyip depoya yazar. Herhangi biri başarısız olursa o ana kadar yazılanlar
 * silinir (ya hep ya hiç). Veritabanı işlemi sonradan başarısız olursa çağıran taraf
 * `discardPhotos` ile temizlik yapar.
 */
export async function storePhotos(storage: StorageDriver, files: readonly IncomingFile[], now: Date): Promise<StoredPhoto[]> {
  const processed = await Promise.all(files.map((file) => processImage(file)));
  const stored: StoredPhoto[] = [];
  try {
    for (const image of processed) {
      const storageKey = newImageKey(now, image.extension);
      await storage.put(storageKey, image.buffer, image.mimeType);
      const { buffer: _buffer, ...meta } = image;
      stored.push({ ...meta, storageKey });
    }
    return stored;
  } catch (error) {
    await discardPhotos(storage, stored);
    throw error;
  }
}

export async function discardPhotos(storage: StorageDriver, photos: readonly StoredPhoto[]): Promise<void> {
  await Promise.allSettled(photos.map((photo) => storage.delete(photo.storageKey)));
}
