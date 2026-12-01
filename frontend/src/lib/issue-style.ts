import type { BlindSpotLevel, CategoryGroup, IssueLifecycle, IssueUrgency, TeamDutyStatus } from "./types";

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
  { key: "waste", label: "Atık / Temizlik", hint: "Taşan konteyner, moloz dökümü", groups: ["WASTE"], icon: "trash" },
  { key: "infra", label: "Su / Altyapı", hint: "Su patlağı, kanalizasyon, rögar", groups: ["INFRASTRUCTURE"], icon: "droplets" },
  { key: "park", label: "Park / Aydınlatma", hint: "Sokak lambası, oyun alanı, kablo", groups: ["LIGHTING", "PARKS"], icon: "lamp" },
  { key: "weather", label: "Kar / Buz / Su baskını", hint: "Buzlanma, saçak buzu, devrilen ağaç", groups: ["WEATHER"], icon: "snow" },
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
