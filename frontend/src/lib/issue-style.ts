import type {
  BlindSpotLevel,
  CameraCondition,
  CategoryGroup,
  IssueLifecycle,
  IssueUrgency,
  MobilityImpact,
  ReportChannel,
  ResolutionAction,
  TeamDutyStatus,
} from "./types";

/**
 * Harita sembolojisi
 *  - Pin dolgu rengi = YAŞAM DÖNGÜSÜ: ilk kez (mavi) · tekrar eden (mor) · çözüldü (yeşil)
 *  - Pin halkası     = ACİLİYET (yalnız açık işler): kritik (kırmızı, nabız) · yüksek (turuncu)
 */
export const LIFECYCLE: Record<IssueLifecycle, { label: string; short: string; color: string; cssVar: string }> = {
  FIRST_TIME: { label: "İlk kez bildirilen", short: "İlk kez", color: "#2563eb", cssVar: "var(--normal)" },
  RECURRING: { label: "Tekrar eden", short: "Tekrarlayan", color: "#9333ea", cssVar: "var(--recurring)" },
  RESOLVED: { label: "Çözüldü", short: "Çözüldü", color: "#16a34a", cssVar: "var(--resolved)" },
};

export const URGENCY: Record<IssueUrgency, { label: string; color: string; cssVar: string; rank: number }> = {
  CRITICAL: { label: "Kritik", color: "#dc2626", cssVar: "var(--critical)", rank: 0 },
  HIGH: { label: "Yüksek", color: "#ea580c", cssVar: "var(--high)", rank: 1 },
  NORMAL: { label: "Normal", color: "#2563eb", cssVar: "var(--normal)", rank: 2 },
  RESOLVED: { label: "Çözüldü", color: "#16a34a", cssVar: "var(--resolved)", rank: 3 },
};

export const BLIND_SPOT_LEVEL: Record<BlindSpotLevel, { label: string; rgba: [number, number, number, number] }> = {
  CRITICAL: { label: "Kritik", rgba: [220, 38, 38, 150] },
  HIGH: { label: "Yüksek", rgba: [234, 88, 12, 130] },
  MEDIUM: { label: "Orta", rgba: [234, 179, 8, 110] },
  LOW: { label: "Düşük", rgba: [100, 116, 139, 40] },
};

export const DUTY: Record<TeamDutyStatus, { label: string; cssVar: string }> = {
  AVAILABLE: { label: "Sahada · müsait", cssVar: "var(--resolved)" },
  ON_TASK: { label: "Sahada · işte", cssVar: "var(--high)" },
  OFF_DUTY: { label: "Merkezde / vardiya dışı", cssVar: "var(--muted)" },
};

/**
 * Vatandaş portalındaki ana kategori kutuları. Birden fazla backend grubunu kapsayabilir
 * (ör. "Park / Aydınlatma" = PARKS + LIGHTING).
 */
export interface CitizenCategoryTile {
  key: string;
  label: string;
  hint: string;
  groups: CategoryGroup[];
  icon: "road" | "trash" | "droplets" | "lamp" | "snow";
}

export const CITIZEN_TILES: CitizenCategoryTile[] = [
  { key: "road", label: "Karayolu / Asfalt", hint: "Çukur, kaldırım, trafik ışığı, levha", groups: ["ROAD"], icon: "road" },
  { key: "waste", label: "Atık / Temizlik", hint: "Taşan konteyner, yol kenarına atılan çöp, moloz", groups: ["WASTE"], icon: "trash" },
  { key: "infra", label: "Su / Altyapı", hint: "Su patlağı, kanalizasyon, rögar", groups: ["INFRASTRUCTURE"], icon: "droplets" },
  { key: "park", label: "Park / Aydınlatma", hint: "Sokak lambası, oyun alanı, kablo", groups: ["LIGHTING", "PARKS"], icon: "lamp" },
  { key: "weather", label: "Kar / Buz / Çatı buzu", hint: "Kar birikimi, buzlanma, çatıdaki buz kütlesi, su baskını", groups: ["WEATHER"], icon: "snow" },
];

export const GROUP_LABEL: Record<CategoryGroup, string> = {
  INFRASTRUCTURE: "Su / Altyapı",
  WASTE: "Atık / Temizlik",
  ROAD: "Karayolu",
  LIGHTING: "Aydınlatma",
  PARKS: "Park",
  WEATHER: "Meteorolojik",
  OTHER: "Diğer",
};

/** Kış koşullarında ulaşım etkisi */
export const MOBILITY: Record<MobilityImpact, { label: string; short: string; cssVar: string }> = {
  SLOWED: { label: "Ulaşım yavaşladı", short: "Yavaş", cssVar: "var(--warning)" },
  PEDESTRIAN_DIFFICULT: { label: "Yaya geçişi zor / tehlikeli", short: "Yaya zor", cssVar: "var(--high)" },
  VEHICLE_DIFFICULT: { label: "Araç geçişi zor", short: "Araç zor", cssVar: "var(--high)" },
  BLOCKED: { label: "Yol / geçiş kapandı", short: "Kapalı", cssVar: "var(--critical)" },
};
export const MOBILITY_ORDER: MobilityImpact[] = ["SLOWED", "PEDESTRIAN_DIFFICULT", "VEHICLE_DIFFICULT", "BLOCKED"];

/** Saha ekibinin işaretlediği müdahaleler */
export const ACTIONS: Record<ResolutionAction, string> = {
  SNOW_PLOWING: "Kar küreme",
  SALTING: "Tuzlama",
  GRITTING: "Kum / mıcır serpme",
  SNOW_HAULING: "Kar yükleme / taşıma",
  ICICLE_REMOVAL: "Saçak buzu kırma",
  ROOF_SNOW_REMOVAL: "Çatıdan kar / buz indirme",
  SAFETY_CORDON: "Güvenlik şeridi çekildi",
  DRAIN_CLEARING: "Yağmur ızgarası açıldı",
};

/** Kategoriye göre önerilen müdahaleler (çatı / buz / kar) */
export function actionsForCategory(code: string): ResolutionAction[] {
  if (code.includes("ROOF") || code.includes("ICICLE")) return ["SAFETY_CORDON", "ICICLE_REMOVAL", "ROOF_SNOW_REMOVAL"];
  if (code.includes("ICE")) return ["SALTING", "GRITTING", "SNOW_PLOWING"];
  return ["SNOW_PLOWING", "SALTING", "GRITTING", "SNOW_HAULING"];
}

export const CHANNEL: Record<ReportChannel, { label: string; staff: boolean }> = {
  WEB: { label: "Vatandaş", staff: false },
  PWA: { label: "Vatandaş (mobil)", staff: false },
  OPERATOR_PHONE: { label: "Telefon", staff: true },
  CAMERA: { label: "Kamera izleme", staff: true },
  STAFF_OBSERVATION: { label: "Merkez gözlemi", staff: true },
  IOT_SENSOR: { label: "Sensör (otomatik)", staff: true },
  DRONE: { label: "Drone tespiti", staff: true },
};

export const CONTAINER_STATE: Record<"OK" | "NEAR_FULL" | "FULL" | "OFFLINE", { label: string; cssVar: string; color: string }> = {
  FULL: { label: "Dolu", cssVar: "var(--critical)", color: "#dc2626" },
  NEAR_FULL: { label: "Dolmak üzere", cssVar: "var(--high)", color: "#ea580c" },
  OK: { label: "Normal", cssVar: "var(--resolved)", color: "#16a34a" },
  OFFLINE: { label: "Sensör çevrimdışı", cssVar: "var(--muted)", color: "#64748b" },
};

export const DRONE_STATUS: Record<"IDLE" | "IN_FLIGHT" | "CHARGING" | "MAINTENANCE" | "OFFLINE", { label: string; cssVar: string }> = {
  IN_FLIGHT: { label: "Uçuşta", cssVar: "var(--resolved)" },
  IDLE: { label: "Hazır", cssVar: "var(--normal)" },
  CHARGING: { label: "Şarjda", cssVar: "var(--warning)" },
  MAINTENANCE: { label: "Bakımda", cssVar: "var(--muted)" },
  OFFLINE: { label: "Bağlantı yok", cssVar: "var(--critical)" },
};

export const CAMERA_CONDITION: Record<CameraCondition, { label: string; color: string }> = {
  CLEAR: { label: "Normal", color: "#64748b" },
  SNOW_LIGHT: { label: "Hafif kar", color: "#38bdf8" },
  SNOW_HEAVY: { label: "Yoğun kar birikimi", color: "#2563eb" },
  ICE: { label: "Buzlanma", color: "#0891b2" },
  ROOF_ICE: { label: "Çatı / saçak buzu", color: "#7c3aed" },
  FLOOD: { label: "Su birikintisi", color: "#1d4ed8" },
  TRAFFIC_JAM: { label: "Trafik yoğun", color: "#ea580c" },
  ACCIDENT: { label: "Kaza", color: "#dc2626" },
  OTHER: { label: "Diğer", color: "#475569" },
};
export const CAMERA_CONDITION_ORDER: CameraCondition[] = [
  "CLEAR",
  "SNOW_LIGHT",
  "SNOW_HEAVY",
  "ICE",
  "ROOF_ICE",
  "FLOOD",
  "TRAFFIC_JAM",
  "ACCIDENT",
  "OTHER",
];

/** Kamera durumundan önerilen kategori kodu (rapor formunu ön doldurmak için) */
export const CONDITION_CATEGORY: Partial<Record<CameraCondition, string>> = {
  SNOW_HEAVY: "WEATHER.SNOW_ACCUMULATION",
  SNOW_LIGHT: "WEATHER.SNOW_ACCUMULATION",
  ICE: "WEATHER.ICE",
  ROOF_ICE: "WEATHER.ROOF_ICE",
  FLOOD: "WEATHER.FLOOD",
};

/** Akıllı sınıflandırma aciliyet seviyeleri (1–10) */
export const URGENCY_LEVEL: Record<"LOW" | "MEDIUM" | "HIGH" | "CRITICAL", { label: string; cssVar: string }> = {
  LOW: { label: "Düşük", cssVar: "var(--muted)" },
  MEDIUM: { label: "Orta", cssVar: "var(--normal)" },
  HIGH: { label: "Yüksek", cssVar: "var(--high)" },
  CRITICAL: { label: "Kritik", cssVar: "var(--critical)" },
};

export function urgencyLevelOf(score: number): "LOW" | "MEDIUM" | "HIGH" | "CRITICAL" {
  if (score >= 9) return "CRITICAL";
  if (score >= 7) return "HIGH";
  if (score >= 4) return "MEDIUM";
  return "LOW";
}
