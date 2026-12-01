/**
 * Kör nokta skorlama — saf (yan etkisiz) fonksiyonlar. Veritabanından bağımsız test edilir.
 *
 * Her H3 hücresi için 4 alt skor (0–1) hesaplanır:
 *   frequency  = log(1 + sorunSayısı) / log(1 + enYoğunHücreninSorunSayısı)
 *   delay      = 0.6 × gecikmeOranı + 0.4 × min(1, ortalamaGecikmeSaati / 72)
 *   recurrence = min(1, tekrarSayısı / 3)
 *   pressure   = log(1 + bildirimSayısı) / log(1 + enYüksekBildirimSayısı)
 *
 *   yoğunlukSkoru = 100 × (0.45·frequency + 0.30·delay + 0.15·recurrence + 0.10·pressure)
 *
 * Logaritmik ölçek, tek bir aşırı yoğun hücrenin diğer tüm hücreleri "sıfır" göstermesini engeller.
 * Ayrıca hücre sayımlarının kent ortalamasına göre z-skoru verilir (istatistiksel aykırılık).
 */

export interface BlindSpotWeights {
  frequency: number;
  delay: number;
  recurrence: number;
  pressure: number;
}

export const DEFAULT_WEIGHTS: BlindSpotWeights = { frequency: 0.45, delay: 0.3, recurrence: 0.15, pressure: 0.1 };

/** Gecikmenin "tam gecikme" sayıldığı süre (saat) */
export const DELAY_SATURATION_HOURS = 72;

export interface IssueForScoring {
  id: string;
  latitude: number;
  longitude: number;
  isOpen: boolean;
  reportCount: number;
  priorityScore: number;
  firstReportedAt: Date;
  resolvedAt: Date | null;
  slaResolveDue: Date | null;
  isRecurrence: boolean;
  categoryId: string;
  categoryCode: string;
  categoryName: string;
  neighbourhood: string | null;
  /** Analiz penceresinden önce açılmış ama hâlâ açık ve gecikmiş kayıt */
  isBacklog: boolean;
}

export type BlindSpotReason = "FREQUENT_FAILURES" | "DELAYED_RESOLUTION" | "RECURRING" | "HIGH_CITIZEN_PRESSURE";
export type BlindSpotLevel = "CRITICAL" | "HIGH" | "MEDIUM" | "LOW";

export interface CellMetrics {
  issueCount: number;
  openCount: number;
  reportCount: number;
  overdueCount: number;
  overdueRatio: number;
  avgDelayHours: number;
  resolvedCount: number;
  avgResolutionHours: number | null;
  recurrenceCount: number;
  backlogCount: number;
}

export interface CellScores {
  frequency: number;
  delay: number;
  recurrence: number;
  pressure: number;
  densityScore: number;
  zScore: number;
}

/** Bir kaydın gecikme süresi (saat). Gecikmiyorsa 0. */
export function delayHours(issue: Pick<IssueForScoring, "isOpen" | "resolvedAt" | "slaResolveDue">, now: Date): number {
  if (!issue.slaResolveDue) return 0;
  const end = issue.isOpen ? now : issue.resolvedAt ?? now;
  return Math.max(0, (end.getTime() - issue.slaResolveDue.getTime()) / 3_600_000);
}

export function computeCellMetrics(issues: readonly IssueForScoring[], now: Date): CellMetrics {
  let openCount = 0;
  let reportCount = 0;
  let overdueCount = 0;
  let delaySum = 0;
  let resolvedCount = 0;
  let resolutionSum = 0;
  let recurrenceCount = 0;
  let backlogCount = 0;

  for (const issue of issues) {
    if (issue.isOpen) openCount++;
    if (issue.isBacklog) backlogCount++;
    if (issue.isRecurrence) recurrenceCount++;
    reportCount += issue.reportCount;
    const delay = delayHours(issue, now);
    if (delay > 0) {
      overdueCount++;
      delaySum += delay;
    }
    if (!issue.isOpen && issue.resolvedAt) {
      resolvedCount++;
      resolutionSum += (issue.resolvedAt.getTime() - issue.firstReportedAt.getTime()) / 3_600_000;
    }
  }

  const issueCount = issues.length;
  return {
    issueCount,
    openCount,
    reportCount,
    overdueCount,
    overdueRatio: issueCount > 0 ? overdueCount / issueCount : 0,
    avgDelayHours: overdueCount > 0 ? delaySum / overdueCount : 0,
    resolvedCount,
    avgResolutionHours: resolvedCount > 0 ? resolutionSum / resolvedCount : null,
    recurrenceCount,
    backlogCount,
  };
}

export interface CityStats {
  maxIssueCount: number;
  maxReportCount: number;
  meanIssueCount: number;
  stdIssueCount: number;
}

export function computeCityStats(cells: readonly CellMetrics[]): CityStats {
  if (cells.length === 0) return { maxIssueCount: 0, maxReportCount: 0, meanIssueCount: 0, stdIssueCount: 0 };
  const counts = cells.map((c) => c.issueCount);
  const mean = counts.reduce((a, b) => a + b, 0) / counts.length;
  const variance = counts.reduce((acc, c) => acc + (c - mean) ** 2, 0) / counts.length;
  return {
    maxIssueCount: Math.max(...counts),
    maxReportCount: Math.max(...cells.map((c) => c.reportCount)),
    meanIssueCount: mean,
    stdIssueCount: Math.sqrt(variance),
  };
}

const logRatio = (value: number, max: number): number => (max > 0 ? Math.log1p(value) / Math.log1p(max) : 0);
const round = (value: number, digits = 2): number => Math.round(value * 10 ** digits) / 10 ** digits;

export function scoreCell(m: CellMetrics, city: CityStats, weights: BlindSpotWeights = DEFAULT_WEIGHTS): CellScores {
  const frequency = logRatio(m.issueCount, city.maxIssueCount);
  const delay = 0.6 * m.overdueRatio + 0.4 * Math.min(1, m.avgDelayHours / DELAY_SATURATION_HOURS);
  const recurrence = Math.min(1, m.recurrenceCount / 3);
  const pressure = logRatio(m.reportCount, city.maxReportCount);
  const density =
    100 *
    (weights.frequency * frequency + weights.delay * delay + weights.recurrence * recurrence + weights.pressure * pressure);
  const zScore = city.stdIssueCount > 0 ? (m.issueCount - city.meanIssueCount) / city.stdIssueCount : 0;
  return {
    frequency: round(frequency, 3),
    delay: round(delay, 3),
    recurrence: round(recurrence, 3),
    pressure: round(pressure, 3),
    densityScore: round(Math.min(100, density), 1),
    zScore: round(zScore, 2),
  };
}

export interface ReasonThresholds {
  minIssuesForFrequent: number;
  minOverdueRatio: number;
  minAvgDelayHours: number;
  pressureReportsPerIssue: number;
}

export const DEFAULT_THRESHOLDS: ReasonThresholds = {
  minIssuesForFrequent: 3,
  minOverdueRatio: 0.34,
  minAvgDelayHours: 24,
  pressureReportsPerIssue: 3,
};

export function classifyReasons(m: CellMetrics, t: ReasonThresholds = DEFAULT_THRESHOLDS): BlindSpotReason[] {
  const reasons: BlindSpotReason[] = [];
  if (m.issueCount >= t.minIssuesForFrequent) reasons.push("FREQUENT_FAILURES");
  if (m.overdueCount > 0 && (m.overdueRatio >= t.minOverdueRatio || m.avgDelayHours >= t.minAvgDelayHours)) {
    reasons.push("DELAYED_RESOLUTION");
  }
  if (m.recurrenceCount > 0) reasons.push("RECURRING");
  if (m.issueCount > 0 && m.reportCount / m.issueCount >= t.pressureReportsPerIssue) reasons.push("HIGH_CITIZEN_PRESSURE");
  return reasons;
}

export function levelFromScore(score: number): BlindSpotLevel {
  if (score >= 75) return "CRITICAL";
  if (score >= 55) return "HIGH";
  if (score >= 35) return "MEDIUM";
  return "LOW";
}

/**
 * Isı katmanı için tek bir kaydın ağırlığı (normalize edilmeden önce).
 * Gecikmiş, tekrarlayan ve yüksek öncelikli kayıtlar haritada daha "sıcak" görünür.
 */
export function heatWeight(issue: IssueForScoring, now: Date): number {
  const delay = Math.min(1, delayHours(issue, now) / DELAY_SATURATION_HOURS);
  return 1 + issue.priorityScore / 100 + delay + (issue.isRecurrence ? 0.5 : 0) + Math.log2(Math.max(1, issue.reportCount)) * 0.25;
}
