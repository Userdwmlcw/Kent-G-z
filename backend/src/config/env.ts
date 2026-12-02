import "dotenv/config";
import { z } from "zod";

const numberFromEnv = (fallback: number) => z.coerce.number().finite().default(fallback);

const envSchema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  HOST: z.string().default("0.0.0.0"),
  PORT: z.coerce.number().int().min(1).max(65535).default(3000),
  LOG_LEVEL: z.enum(["fatal", "error", "warn", "info", "debug", "trace", "silent"]).default("info"),
  DATABASE_URL: z.string().url(),
  JWT_SECRET: z.string().min(32, "JWT_SECRET en az 32 karakter olmalı"),
  JWT_ACCESS_TTL: z.string().default("15m"),
  CORS_ORIGINS: z.string().default("http://localhost:3001"),
  UPLOAD_DIR: z.string().default("./storage/uploads"),
  MAX_UPLOAD_MB: numberFromEnv(8),
  MAX_PHOTOS_PER_REQUEST: numberFromEnv(5),

  /** Pilot kentin hizmet alanı (varsayılan: Erzurum merkez ilçeleri — Yakutiye, Palandöken, Aziziye) */
  CITY_NAME: z.string().default("Erzurum"),
  CITY_BBOX_MIN_LAT: numberFromEnv(39.78),
  CITY_BBOX_MAX_LAT: numberFromEnv(40.02),
  CITY_BBOX_MIN_LNG: numberFromEnv(41.05),
  CITY_BBOX_MAX_LNG: numberFromEnv(41.45),

  /** Tekilleştirme ve tekrar parametreleri */
  DEFAULT_DEDUP_RADIUS_M: numberFromEnv(50),
  RECURRENCE_WINDOW_DAYS: numberFromEnv(90),
  MAX_LOCATION_ACCURACY_M: numberFromEnv(100),
  CRITICAL_FACILITY_RADIUS_M: numberFromEnv(150),
  REPORTS_PER_USER_PER_HOUR: numberFromEnv(10),

  /** Geliştirme/demo: yeni vatandaş kayıtlarında e-postayı doğrulanmış say (e-posta servisi gelene kadar) */
  AUTO_VERIFY_EMAIL: z.stringbool().default(false),

  /** Saha yönlendirme: konum bu kadar dakikadan eskiyse ekip "sahada" sayılmaz */
  FIELD_LOCATION_TTL_MIN: numberFromEnv(45),
  /** Yeni sorun bu yarıçap içindeki sahadaki ekiplere anında iletilir (km) */
  NEARBY_DISPATCH_RADIUS_KM: numberFromEnv(3),
  /** Kuş uçuşu mesafeyi yol mesafesine çeviren katsayı */
  DISPATCH_ROAD_FACTOR: numberFromEnv(1.35),
  /** Kent içi ortalama ekip aracı hızı (km/sa) */
  DISPATCH_AVG_SPEED_KMH: numberFromEnv(25),

  /** Otomatik kayıtları açan sistem kullanıcısı (sensör / drone) */
  SYSTEM_USER_EMAIL: z.string().default("otomasyon@kentgoz.local"),
  /** Konteyner sensör ağ geçidi anahtarı (X-Device-Key başlığı) — üretimde mutlaka değiştirin */
  IOT_SENSOR_KEY: z.string().min(24).default("dev-iot-sensor-key-change-me-0001"),
  /** Drone yer istasyonu / görüntü analizi hattı anahtarı */
  DRONE_STATION_KEY: z.string().min(24).default("dev-drone-station-key-change-me-01"),
  /** Konteyner dolunca toplama görevini en uygun ekibe otomatik ata */
  AUTO_DISPATCH_FULL_CONTAINERS: z.stringbool().default(true),
  /** Doluluk ≥ "yakında dolu" eşiği ve tahmini dolma bu kadar saat içindeyse taşmadan önce görev açılır */
  PREDICTIVE_DISPATCH_HOURS: numberFromEnv(3),
  /** Bu güvenin üzerindeki drone tespitleri operatör onayı beklemeden kayda dönüşür */
  DRONE_AUTO_CONFIRM_CONFIDENCE: numberFromEnv(0.92),
});

export type AppConfig = z.infer<typeof envSchema>;

export function loadConfig(source: NodeJS.ProcessEnv = process.env): AppConfig {
  const parsed = envSchema.safeParse(source);
  if (!parsed.success) {
    const issues = parsed.error.issues.map((i) => `  - ${i.path.join(".")}: ${i.message}`).join("\n");
    throw new Error(`Geçersiz ortam değişkenleri:\n${issues}`);
  }
  return parsed.data;
}

export const config: AppConfig = loadConfig();
