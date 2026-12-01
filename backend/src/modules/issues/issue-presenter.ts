import { IssueStatus, Priority } from "../../generated/prisma/enums.ts";
import { RESOLVED_STATUSES } from "./issue-status.ts";

/**
 * Haritadaki renk sınıfı:
 *   RESOLVED   → çözülmüş işler (yeşil)
 *   RECURRING  → aynı noktada daha önce çözülüp tekrar eden açık işler (mor)
 *   FIRST_TIME → ilk kez bildirilen açık işler (mavi)
 */
export type IssueLifecycle = "FIRST_TIME" | "RECURRING" | "RESOLVED";

/** Aciliyet sınıfı: Kritik = kırmızı, Yüksek = turuncu, Normal = mavi, Çözüldü = yeşil */
export type IssueUrgency = "CRITICAL" | "HIGH" | "NORMAL" | "RESOLVED";

export function lifecycleOf(status: IssueStatus, recurrenceIndex: number): IssueLifecycle {
  if (RESOLVED_STATUSES.includes(status)) return "RESOLVED";
  return recurrenceIndex > 0 ? "RECURRING" : "FIRST_TIME";
}

export function urgencyOf(priority: Priority, status: IssueStatus): IssueUrgency {
  if (RESOLVED_STATUSES.includes(status)) return "RESOLVED";
  if (priority === Priority.P1) return "CRITICAL";
  if (priority === Priority.P2) return "HIGH";
  return "NORMAL";
}

export interface GeoReference {
  latitude: number;
  longitude: number;
  /** "39.905800, 41.274500" — kopyala/yapıştır için ondalık derece */
  decimal: string;
  /** 39°54'20.9"N 41°16'28.2"E — telsiz/telefonla aktarım için */
  dms: string;
  /** Google Haritalar'da noktayı açar (API anahtarı gerektirmez) */
  googleMapsUrl: string;
  /** Google Haritalar yol tarifi (telefonda Google Maps uygulamasını açar) */
  directionsUrl: string;
}

function toDms(value: number, positive: string, negative: string): string {
  const hemisphere = value >= 0 ? positive : negative;
  const abs = Math.abs(value);
  const degrees = Math.floor(abs);
  const minutesFloat = (abs - degrees) * 60;
  const minutes = Math.floor(minutesFloat);
  const seconds = (minutesFloat - minutes) * 60;
  return `${degrees}°${String(minutes).padStart(2, "0")}'${seconds.toFixed(1).padStart(4, "0")}"${hemisphere}`;
}

export function geoReference(latitude: number, longitude: number): GeoReference {
  const lat = latitude.toFixed(6);
  const lng = longitude.toFixed(6);
  return {
    latitude,
    longitude,
    decimal: `${lat}, ${lng}`,
    dms: `${toDms(latitude, "N", "S")} ${toDms(longitude, "E", "W")}`,
    googleMapsUrl: `https://www.google.com/maps/search/?api=1&query=${lat}%2C${lng}`,
    directionsUrl: `https://www.google.com/maps/dir/?api=1&destination=${lat}%2C${lng}&travelmode=driving`,
  };
}

export const ISSUE_STATUS_LABELS: Record<IssueStatus, string> = {
  NEW: "Yeni",
  VERIFIED: "Doğrulandı",
  ASSIGNED: "Ekibe atandı",
  IN_PROGRESS: "Çalışma sürüyor",
  ON_HOLD: "Beklemede",
  RESOLVED: "Çözüldü",
  CLOSED: "Kapatıldı",
  REJECTED: "Reddedildi",
  DUPLICATE: "Mükerrer",
  REOPENED: "Yeniden açıldı",
};
