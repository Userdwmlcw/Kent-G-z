import type { CategoryGroup, IssueLifecycle, IssueStatus, IssueUrgency, MobilityImpact, ReportChannel, ResolutionAction } from "./types";

/** Harita sembolojisi web ile aynı: dolgu = yaşam döngüsü, halka = aciliyet */
export const LIFECYCLE: Record<IssueLifecycle, { label: string; color: string }> = {
  FIRST_TIME: { label: "İlk kez", color: "#2563eb" },
  RECURRING: { label: "Tekrarlayan", color: "#9333ea" },
  RESOLVED: { label: "Çözüldü", color: "#16a34a" },
};
export const URGENCY: Record<IssueUrgency, { label: string; color: string; rank: number }> = {
  CRITICAL: { label: "Kritik", color: "#dc2626", rank: 0 },
  HIGH: { label: "Yüksek", color: "#ea580c", rank: 1 },
  NORMAL: { label: "Normal", color: "#2563eb", rank: 2 },
  RESOLVED: { label: "Çözüldü", color: "#16a34a", rank: 3 },
};
export const STATUS_LABEL: Record<IssueStatus, string> = {
  NEW: "Yeni", VERIFIED: "Doğrulandı", ASSIGNED: "Ekibe atandı", IN_PROGRESS: "Çalışma sürüyor", ON_HOLD: "Beklemede",
  RESOLVED: "Çözüldü", CLOSED: "Kapatıldı", REJECTED: "Reddedildi", DUPLICATE: "Mükerrer", REOPENED: "Yeniden açıldı",
};
export const GROUP_LABEL: Record<CategoryGroup, string> = {
  INFRASTRUCTURE: "Su / Altyapı", WASTE: "Atık / Temizlik", ROAD: "Karayolu", LIGHTING: "Aydınlatma", PARKS: "Park", WEATHER: "Kar / Buz / Hava", OTHER: "Diğer",
};
export const GROUP_EMOJI: Record<CategoryGroup, string> = {
  INFRASTRUCTURE: "💧", WASTE: "🗑️", ROAD: "🚧", LIGHTING: "💡", PARKS: "🌳", WEATHER: "❄️", OTHER: "📍",
};
export const CHANNEL_LABEL: Record<ReportChannel, string> = {
  WEB: "Vatandaş", PWA: "Vatandaş (mobil)", OPERATOR_PHONE: "Telefon", CAMERA: "Kamera", STAFF_OBSERVATION: "Merkez gözlemi", IOT_SENSOR: "Sensör", DRONE: "Drone",
};
export const MOBILITY_LABEL: Record<MobilityImpact, string> = {
  SLOWED: "Ulaşım yavaşladı", PEDESTRIAN_DIFFICULT: "Yaya geçişi zor", VEHICLE_DIFFICULT: "Araç geçişi zor", BLOCKED: "Yol kapandı",
};
export const ACTION_LABEL: Record<ResolutionAction, string> = {
  SNOW_PLOWING: "Kar küreme", SALTING: "Tuzlama", GRITTING: "Kum serpme", SNOW_HAULING: "Kar taşıma", ICICLE_REMOVAL: "Saçak buzu kırma",
  ROOF_SNOW_REMOVAL: "Çatıdan kar indirme", SAFETY_CORDON: "Güvenlik şeridi", DRAIN_CLEARING: "Izgara açma",
};
export function actionsForCategory(code: string): ResolutionAction[] {
  if (code.includes("ROOF") || code.includes("ICICLE")) return ["SAFETY_CORDON", "ICICLE_REMOVAL", "ROOF_SNOW_REMOVAL"];
  if (code.includes("ICE")) return ["SALTING", "GRITTING", "SNOW_PLOWING"];
  return ["SNOW_PLOWING", "SALTING", "GRITTING", "SNOW_HAULING"];
}
export const CONTAINER_COLOR = { FULL: "#dc2626", NEAR_FULL: "#ea580c", OK: "#16a34a", OFFLINE: "#64748b" } as const;
export const CONTAINER_LABEL = { FULL: "Dolu", NEAR_FULL: "Dolmak üzere", OK: "Normal", OFFLINE: "Sensör çevrimdışı" } as const;

export function relativeTime(iso: string, now = Date.now()): string {
  const diff = (now - new Date(iso).getTime()) / 1000;
  const future = diff < 0;
  const s = Math.abs(diff);
  const text = s < 60 ? "az" : s < 3600 ? `${Math.round(s / 60)} dk` : s < 86400 ? `${Math.round(s / 3600)} saat` : `${Math.round(s / 86400)} gün`;
  if (text === "az") return future ? "birazdan" : "az önce";
  return future ? `${text} sonra` : `${text} önce`;
}
export function formatDate(iso: string): string {
  return new Date(iso).toLocaleString("tr-TR", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
}
