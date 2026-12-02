import { AlertSeverity, MobilityImpact, Priority } from "../../generated/prisma/enums.ts";

/**
 * Öncelik puanı (0–100) — açıklanabilir, toplamsal bir model.
 *
 * | Bileşen                     | Formül                                  | Maks |
 * |-----------------------------|-----------------------------------------|------|
 * | Kategori önemi              | baseWeight(1–10) × 4                    | 40   |
 * | Bildirim yoğunluğu          | min(20, 7 × log2(reportCount))          | 20   |
 * | "Ben de gördüm" desteği     | min(5, 2 × log2(1 + supportCount))      | 5    |
 * | Vatandaş aciliyet algısı    | (ortalama aciliyet[1–3] − 1) × 2.5      | 5    |
 * | Kritik tesis yakınlığı      | okul/hastane vb. yakınında ise 10       | 10   |
 * | Aktif hava uyarısı          | SARI 5 / TURUNCU 8 / KIRMIZI 10         | 10   |
 * | Kronik nokta (tekrar)       | min(10, 4 × recurrenceIndex)            | 10   |
 * | Ulaşım etkisi (kış)         | yavaş 3 / yaya 5 / araç 7 / kapalı 10   | 10   |
 * | Metin aciliyeti (1–10)      | max(0, (aciliyet − 5) × 2)              | 10   |
 *
 * Toplam 100 ile sınırlanır.
 *
 * Logaritmik bildirim etkisi: 1→2 bildirim büyük fark yaratır, 20→21 bildirim neredeyse hiç
 * yaratmaz. Böylece kalabalık bölgelerdeki sorunlar puanı tek başına domine edemez.
 */
export interface PriorityInput {
  categoryBaseWeight: number;
  reportCount: number;
  supportCount: number;
  averageCitizenUrgency: number;
  nearCriticalFacility: boolean;
  weatherAlertSeverity: AlertSeverity | null;
  recurrenceIndex: number;
  mobilityImpact?: MobilityImpact | null | undefined;
  /** Akıllı sınıflandırmanın 1–10 aciliyet puanı */
  urgencyScore?: number | null | undefined;
}

export interface PriorityBreakdown {
  category: number;
  reports: number;
  supports: number;
  urgency: number;
  criticalFacility: number;
  weather: number;
  recurrence: number;
  mobility: number;
  textUrgency: number;
}

export interface PriorityResult {
  score: number;
  priority: Priority;
  breakdown: PriorityBreakdown;
}

const WEATHER_POINTS: Record<AlertSeverity, number> = {
  [AlertSeverity.YELLOW]: 5,
  [AlertSeverity.ORANGE]: 8,
  [AlertSeverity.RED]: 10,
};

const MOBILITY_POINTS: Record<MobilityImpact, number> = {
  [MobilityImpact.SLOWED]: 3,
  [MobilityImpact.PEDESTRIAN_DIFFICULT]: 5,
  [MobilityImpact.VEHICLE_DIFFICULT]: 7,
  [MobilityImpact.BLOCKED]: 10,
};

const MOBILITY_RANK: Record<MobilityImpact, number> = { SLOWED: 1, PEDESTRIAN_DIFFICULT: 2, VEHICLE_DIFFICULT: 3, BLOCKED: 4 };

/** İki ulaşım etkisinden daha ağır olanı */
export function moreSevereMobility(a: MobilityImpact | null, b: MobilityImpact | null | undefined): MobilityImpact | null {
  if (!b) return a;
  if (!a) return b;
  return MOBILITY_RANK[b] > MOBILITY_RANK[a] ? b : a;
}

const clamp = (value: number, min: number, max: number): number => Math.min(max, Math.max(min, value));
const round2 = (value: number): number => Math.round(value * 100) / 100;

export function computePriority(input: PriorityInput): PriorityResult {
  const breakdown: PriorityBreakdown = {
    category: clamp(input.categoryBaseWeight, 1, 10) * 4,
    reports: Math.min(20, 7 * Math.log2(Math.max(1, input.reportCount))),
    supports: Math.min(5, 2 * Math.log2(1 + Math.max(0, input.supportCount))),
    urgency: (clamp(input.averageCitizenUrgency, 1, 3) - 1) * 2.5,
    criticalFacility: input.nearCriticalFacility ? 10 : 0,
    weather: input.weatherAlertSeverity ? WEATHER_POINTS[input.weatherAlertSeverity] : 0,
    recurrence: Math.min(10, 4 * Math.max(0, input.recurrenceIndex)),
    mobility: input.mobilityImpact ? MOBILITY_POINTS[input.mobilityImpact] : 0,
    textUrgency: input.urgencyScore ? clamp((input.urgencyScore - 5) * 2, 0, 10) : 0,
  };
  const roundedBreakdown = Object.fromEntries(
    Object.entries(breakdown).map(([key, value]) => [key, round2(value)]),
  ) as unknown as PriorityBreakdown;
  const score = round2(clamp(Object.values(breakdown).reduce((sum, v) => sum + v, 0), 0, 100));
  return { score, priority: priorityFromScore(score), breakdown: roundedBreakdown };
}

export function priorityFromScore(score: number): Priority {
  if (score >= 75) return Priority.P1;
  if (score >= 55) return Priority.P2;
  if (score >= 35) return Priority.P3;
  return Priority.P4;
}

const PRIORITY_RANK: Record<Priority, number> = { P1: 1, P2: 2, P3: 3, P4: 4 };

/** İki öncelikten daha acil olanı (P1 > P2 > P3 > P4) */
export function moreUrgent(a: Priority, b: Priority): Priority {
  return PRIORITY_RANK[a] <= PRIORITY_RANK[b] ? a : b;
}

export function isMoreUrgent(candidate: Priority, current: Priority): boolean {
  return PRIORITY_RANK[candidate] < PRIORITY_RANK[current];
}
