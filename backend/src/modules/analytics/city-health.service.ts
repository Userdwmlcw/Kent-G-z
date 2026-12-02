import type { Prisma } from "../../generated/prisma/client.ts";
import type { CategoryGroup, IssueStatus } from "../../generated/prisma/enums.ts";
import type { ServiceContext } from "../../lib/service-context.ts";
import { EXCLUDED_FROM_STATS, isOpenStatus } from "../issues/issue-status.ts";

/**
 * KENT SAĞLIĞI RAPORU — yönetici analitiği ve kestirimci bakım
 *
 * Sağlık skoru (0–100), bir kayıt kümesi için (kent geneli, mahalle):
 *   0,35 × SLA uyumu (zamanında çözülen / çözülen)
 * + 0,25 × (1 − min(1, 2 × tekrarlama oranı))
 * + 0,25 × (1 − min(1, 2 × gecikmiş açık iş / toplam))
 * + 0,15 × hız (1 − medyan çözüm süresi / 7 gün, 0–1 arası)
 * Veri olmayan bileşen nötr kabul edilir (SLA 0,8; hız 0,5).
 *
 * Kestirimci bakım: aynı noktada (H3 r10 ≈ 65 m) aynı kategoride ≥2 kez yaşanan sorunlar için
 * olaylar arası medyan süreden bir sonraki olası arıza tarihi tahmin edilir; risk puanı tekrar
 * sayısı, yakın tarih, sıklık, hava bağımlılığı ve kategori önemiyle hesaplanır.
 */

const DAY = 86_400_000;
const HOUR = 3_600_000;

export type HealthLevel = "GOOD" | "FAIR" | "POOR" | "CRITICAL";

export function healthLevel(score: number): HealthLevel {
  if (score >= 80) return "GOOD";
  if (score >= 65) return "FAIR";
  if (score >= 50) return "POOR";
  return "CRITICAL";
}

const issueSelect = {
  id: true,
  trackingCode: true,
  status: true,
  firstReportedAt: true,
  assignedAt: true,
  resolvedAt: true,
  slaResolveDue: true,
  recurrenceIndex: true,
  urgencyScore: true,
  h3R10: true,
  latitude: true,
  longitude: true,
  weatherAlertId: true,
  neighbourhoodId: true,
  departmentId: true,
  assignedTeamId: true,
  category: { select: { id: true, code: true, nameTr: true, group: true, baseWeight: true, winterOps: true } },
  neighbourhood: { select: { name: true } },
} satisfies Prisma.IssueSelect;

type IssueRow = Prisma.IssueGetPayload<{ select: typeof issueSelect }>;

// ── İstatistik yardımcıları ────────────────────────────────────────

export function median(values: number[]): number | null {
  if (values.length === 0) return null;
  const s = [...values].sort((a, b) => a - b);
  const mid = Math.floor(s.length / 2);
  return s.length % 2 ? (s[mid] ?? null) : ((s[mid - 1] ?? 0) + (s[mid] ?? 0)) / 2;
}

function mean(values: number[]): number | null {
  return values.length === 0 ? null : values.reduce((a, b) => a + b, 0) / values.length;
}

function ranks(values: number[]): number[] {
  const idx = values.map((v, i) => [v, i] as const).sort((a, b) => a[0] - b[0]);
  const out = new Array<number>(values.length).fill(0);
  for (let i = 0; i < idx.length; ) {
    let j = i;
    while (j + 1 < idx.length && idx[j + 1]?.[0] === idx[i]?.[0]) j++;
    const avg = (i + j) / 2 + 1;
    for (let k = i; k <= j; k++) out[idx[k]?.[1] ?? 0] = avg;
    i = j + 1;
  }
  return out;
}

/** Spearman sıra korelasyonu (eşitlikler ortalama sıra) */
export function spearman(x: number[], y: number[]): number | null {
  if (x.length !== y.length || x.length < 5) return null;
  const rx = ranks(x);
  const ry = ranks(y);
  const mx = mean(rx) ?? 0;
  const my = mean(ry) ?? 0;
  let num = 0;
  let dx = 0;
  let dy = 0;
  for (let i = 0; i < rx.length; i++) {
    const a = (rx[i] ?? 0) - mx;
    const b = (ry[i] ?? 0) - my;
    num += a * b;
    dx += a * a;
    dy += b * b;
  }
  return dx === 0 || dy === 0 ? null : num / Math.sqrt(dx * dy);
}

const r1 = (v: number | null): number | null => (v === null ? null : Math.round(v * 10) / 10);
const r2 = (v: number | null): number | null => (v === null ? null : Math.round(v * 100) / 100);
const clamp01 = (v: number) => Math.min(1, Math.max(0, v));

/** Europe/Istanbul (UTC+3) takvim günü */
function dayKey(d: Date): string {
  return new Date(d.getTime() + 3 * HOUR).toISOString().slice(0, 10);
}

export interface SetMetrics {
  total: number;
  open: number;
  resolved: number;
  openOverdue: number;
  slaCompliance: number | null;
  medianResolutionHours: number | null;
  recurrenceRate: number;
  recurringCount: number;
  avgUrgency: number | null;
  healthScore: number;
}

export function metricsOf(issues: readonly IssueRow[], now: Date): SetMetrics {
  const resolved = issues.filter((i) => i.resolvedAt);
  const onTime = resolved.filter((i) => !i.slaResolveDue || (i.resolvedAt ?? now) <= i.slaResolveDue);
  const open = issues.filter((i) => isOpenStatus(i.status));
  const openOverdue = open.filter((i) => i.slaResolveDue && i.slaResolveDue < now).length;
  const recurringCount = issues.filter((i) => i.recurrenceIndex > 0).length;
  const total = issues.length;
  const slaCompliance = resolved.length > 0 ? onTime.length / resolved.length : null;
  const medianResolutionHours = median(resolved.map((i) => ((i.resolvedAt?.getTime() ?? 0) - i.firstReportedAt.getTime()) / HOUR));
  const recurrenceRate = total > 0 ? recurringCount / total : 0;
  const health =
    total === 0
      ? 100
      : 100 *
        (0.35 * (slaCompliance ?? 0.8) +
          0.25 * (1 - Math.min(1, 2 * recurrenceRate)) +
          0.25 * (1 - Math.min(1, (2 * openOverdue) / total)) +
          0.15 * (medianResolutionHours === null ? 0.5 : clamp01(1 - medianResolutionHours / (7 * 24))));
  const urgencies = issues.map((i) => i.urgencyScore).filter((u): u is number => u !== null);
  return {
    total,
    open: open.length,
    resolved: resolved.length,
    openOverdue,
    slaCompliance: r2(slaCompliance),
    medianResolutionHours: r1(medianResolutionHours),
    recurrenceRate: r2(recurrenceRate) ?? 0,
    recurringCount,
    avgUrgency: r1(mean(urgencies)),
    healthScore: Math.round(health),
  };
}

// ── Kestirimci bakım ───────────────────────────────────────────────

const RECOMMENDATIONS: Array<[test: (code: string, group: CategoryGroup) => boolean, text: string]> = [
  [(c) => c === "INFRA.SEWER_OVERFLOW", "Kanal hattını kamerayla inceletin; geçici açma yerine hat yenileme veya çap büyütme planlayın."],
  [(c) => c === "INFRA.WATER_LEAK", "Şebeke basıncını ve boru yaşını inceleyin; bu kesimde hat yenilemesini yatırım planına alın."],
  [(c) => c === "INFRA.MANHOLE", "Rögar kapağı ve çerçevesini kilitli, trafik sınıfına uygun tiple değiştirin."],
  [(c) => c === "INFRA.STORM_DRAIN", "Izgara kapasitesini artırın; yağış uyarısı öncesi önleyici temizlik rotasına ekleyin."],
  [(c) => c === "WEATHER.FLOOD", "Yağmur suyu drenaj kapasitesi yetersiz; altgeçit pompa/kanal kapasitesi artırılmalı, yoğun yağış uyarısında ekip önceden konuşlandırılmalı."],
  [(c) => c.includes("ROOF") || c.includes("ICICLE"), "Bina sahiplerine tebligat ve kar tutucu uygulaması; kar yağışı sonrası rutin saçak kontrol rotası oluşturun."],
  [(_c, g) => g === "WEATHER", "Önleyici tuzlama programına alın; kar uyarısında bu nokta ilk müdahale listesinde olsun."],
  [(c) => c === "ROAD.POTHOLE", "Tekrarlayan yama yerine yol yüzeyinde kazıma-serme (kalıcı kaplama) uygulayın."],
  [(c) => c === "ROAD.SIDEWALK", "Kaldırım alt zeminini iyileştirin; parke yerine dayanıklı kaplama değerlendirin."],
  [(_c, g) => g === "LIGHTING", "Hat ve armatürleri toplu yenileyin (LED dönüşümü, besleme hattı kontrolü)."],
  [(_c, g) => g === "WASTE", "Konteyner kapasitesini veya toplama sıklığını artırın; gerekiyorsa yer altı konteyneri planlayın."],
];

function recommendationFor(code: string, group: CategoryGroup): string {
  return RECOMMENDATIONS.find(([test]) => test(code, group))?.[1] ?? "Kök neden analizi yapın ve kalıcı çözüm planlayın.";
}

export interface MaintenanceItem {
  key: string;
  category: { code: string; name: string; group: CategoryGroup };
  neighbourhood: string | null;
  latitude: number;
  longitude: number;
  occurrences: number;
  firstAt: string;
  lastAt: string;
  medianIntervalDays: number | null;
  predictedNextAt: string | null;
  daysUntilNext: number | null;
  isOpenNow: boolean;
  weatherLinkedShare: number;
  riskScore: number;
  riskLevel: "HIGH" | "MEDIUM" | "LOW";
  recommendation: string;
  trigger: string | null;
  trackingCodes: string[];
}

export function maintenanceForecast(issues: readonly IssueRow[], now: Date, limit = 20): MaintenanceItem[] {
  const groups = new Map<string, IssueRow[]>();
  for (const i of issues) {
    const key = `${i.h3R10}|${i.category.id}`;
    const list = groups.get(key);
    if (list) list.push(i);
    else groups.set(key, [i]);
  }
  const items: MaintenanceItem[] = [];
  for (const [key, list] of groups) {
    if (list.length < 2) continue;
    list.sort((a, b) => a.firstReportedAt.getTime() - b.firstReportedAt.getTime());
    const first = list[0];
    const last = list[list.length - 1];
    if (!first || !last) continue;
    const intervals: number[] = [];
    for (let k = 1; k < list.length; k++) {
      intervals.push(((list[k]?.firstReportedAt.getTime() ?? 0) - (list[k - 1]?.firstReportedAt.getTime() ?? 0)) / DAY);
    }
    const medianInterval = median(intervals);
    const isOpenNow = list.some((i) => isOpenStatus(i.status));
    const predicted = !isOpenNow && medianInterval !== null ? new Date(last.firstReportedAt.getTime() + medianInterval * DAY) : null;
    const daysUntil = predicted ? (predicted.getTime() - now.getTime()) / DAY : null;
    const weatherShare = list.filter((i) => i.weatherAlertId !== null).length / list.length;

    const recurrencePart = 25 * Math.min(1, (list.length - 1) / 3);
    const proximityPart = isOpenNow
      ? 30
      : daysUntil === null
        ? 0
        : daysUntil <= 0
          ? 30
          : daysUntil <= 14
            ? 30 * (1 - (daysUntil / 14) * 0.5)
            : 15 * Math.max(0, 1 - (daysUntil - 14) / 60);
    const frequencyPart = 20 * clamp01(1 - (medianInterval ?? 365) / 120);
    const risk = Math.round(
      Math.min(100, recurrencePart + proximityPart + frequencyPart + 15 * weatherShare + (10 * last.category.baseWeight) / 10),
    );

    let trigger: string | null = null;
    if (isOpenNow) trigger = "Sorun şu an yine açık";
    else if (daysUntil !== null && daysUntil <= 0) trigger = "Beklenen tekrar tarihi geçti — her an yeniden oluşabilir";
    else if (weatherShare >= 0.5) trigger = "Hava kaynaklı: yağış/kar uyarısında önleyici müdahale";
    else if (daysUntil !== null && daysUntil <= 14) trigger = "Önümüzdeki 2 hafta içinde tekrar bekleniyor";

    items.push({
      key,
      category: { code: last.category.code, name: last.category.nameTr, group: last.category.group },
      neighbourhood: last.neighbourhood?.name ?? null,
      latitude: last.latitude,
      longitude: last.longitude,
      occurrences: list.length,
      firstAt: first.firstReportedAt.toISOString(),
      lastAt: last.firstReportedAt.toISOString(),
      medianIntervalDays: r1(medianInterval),
      predictedNextAt: predicted?.toISOString() ?? null,
      daysUntilNext: daysUntil === null ? null : Math.round(daysUntil),
      isOpenNow,
      weatherLinkedShare: r2(weatherShare) ?? 0,
      riskScore: risk,
      riskLevel: risk >= 65 ? "HIGH" : risk >= 40 ? "MEDIUM" : "LOW",
      recommendation: recommendationFor(last.category.code, last.category.group),
      trigger,
      trackingCodes: list.map((i) => i.trackingCode),
    });
  }
  return items.sort((a, b) => b.riskScore - a.riskScore || b.occurrences - a.occurrences).slice(0, limit);
}

// ── Rapor ──────────────────────────────────────────────────────────

const WATER_CODES = new Set(["WEATHER.FLOOD", "INFRA.SEWER_OVERFLOW", "INFRA.STORM_DRAIN", "INFRA.WATER_LEAK"]);

export async function cityHealthReport(ctx: ServiceContext, options: { days: number; departmentId?: string | null }) {
  const now = ctx.now();
  const days = Math.min(365, Math.max(7, Math.trunc(options.days)));
  const since = new Date(now.getTime() - days * DAY);
  const prevSince = new Date(since.getTime() - days * DAY);
  const scope: Prisma.IssueWhereInput = {
    mergedIntoId: null,
    status: { notIn: [...EXCLUDED_FROM_STATS] as IssueStatus[] },
    ...(options.departmentId ? { departmentId: options.departmentId } : {}),
  };

  const [all, neighbourhoods, teams, departments, weather, openBacklog] = await Promise.all([
    ctx.prisma.issue.findMany({ where: scope, select: issueSelect }),
    ctx.prisma.neighbourhood.findMany({ select: { id: true, name: true, population: true, district: { select: { name: true } } } }),
    ctx.prisma.team.findMany({
      where: { isActive: true, ...(options.departmentId ? { departmentId: options.departmentId } : {}) },
      select: { id: true, name: true, department: { select: { name: true } } },
    }),
    ctx.prisma.department.findMany({ select: { id: true, name: true } }),
    ctx.prisma.weatherObservation.findMany({
      where: { neighbourhoodId: null, observedAt: { gte: since, lte: now } },
      select: { observedAt: true, precipitationMm: true, snowfallCm: true, temperatureC: true },
      orderBy: { observedAt: "asc" },
    }),
    ctx.prisma.issue.groupBy({
      by: ["assignedTeamId"],
      where: { ...scope, status: { in: ["ASSIGNED", "IN_PROGRESS", "ON_HOLD"] }, assignedTeamId: { not: null } },
      _count: { _all: true },
    }),
  ]);

  const current = all.filter((i) => i.firstReportedAt >= since && i.firstReportedAt <= now);
  const previous = all.filter((i) => i.firstReportedAt >= prevSince && i.firstReportedAt < since);
  const kpis = metricsOf(current, now);
  const prev = metricsOf(previous, since);

  // Haftalık eğilim (Pazartesi başlangıçlı)
  const weekStart = (d: Date) => {
    const local = new Date(d.getTime() + 3 * HOUR);
    const dow = (local.getUTCDay() + 6) % 7;
    local.setUTCHours(0, 0, 0, 0);
    return new Date(local.getTime() - dow * DAY - 3 * HOUR);
  };
  const weeks: Array<{ week: string; opened: number; resolved: number; resolvedLate: number }> = [];
  for (let w = weekStart(since); w <= now; w = new Date(w.getTime() + 7 * DAY)) {
    const end = new Date(w.getTime() + 7 * DAY);
    weeks.push({
      week: dayKey(w),
      opened: current.filter((i) => i.firstReportedAt >= w && i.firstReportedAt < end).length,
      resolved: all.filter((i) => i.resolvedAt && i.resolvedAt >= w && i.resolvedAt < end).length,
      resolvedLate: all.filter((i) => i.resolvedAt && i.resolvedAt >= w && i.resolvedAt < end && i.slaResolveDue && i.resolvedAt > i.slaResolveDue)
        .length,
    });
  }

  // Kategori grupları
  const groupMap = new Map<CategoryGroup, IssueRow[]>();
  for (const i of current) groupMap.set(i.category.group, [...(groupMap.get(i.category.group) ?? []), i]);
  const categoryGroups = [...groupMap.entries()]
    .map(([group, list]) => ({ group, ...metricsOf(list, now) }))
    .sort((a, b) => b.total - a.total);

  // Mahalleler
  const byNeighbourhood = new Map<string, IssueRow[]>();
  for (const i of current) if (i.neighbourhoodId) byNeighbourhood.set(i.neighbourhoodId, [...(byNeighbourhood.get(i.neighbourhoodId) ?? []), i]);
  const neighbourhoodRows = neighbourhoods
    .map((n) => {
      const list = byNeighbourhood.get(n.id) ?? [];
      const m = metricsOf(list, now);
      const cats = new Map<string, number>();
      for (const i of list) cats.set(i.category.nameTr, (cats.get(i.category.nameTr) ?? 0) + 1);
      const top = [...cats.entries()].sort((a, b) => b[1] - a[1])[0];
      return {
        id: n.id,
        name: n.name,
        district: n.district.name,
        population: n.population,
        per10k: n.population ? r1((m.total / n.population) * 10_000) : null,
        topCategory: top ? { name: top[0], count: top[1] } : null,
        level: healthLevel(m.healthScore),
        ...m,
      };
    })
    .sort((a, b) => (b.per10k ?? 0) - (a.per10k ?? 0));

  // Ekipler (müdahale süreleri ve SLA)
  const backlog = new Map(openBacklog.map((b) => [b.assignedTeamId, b._count._all]));
  const teamRows = teams
    .map((t) => {
      const list = current.filter((i) => i.assignedTeamId === t.id && i.assignedAt);
      const resolved = list.filter((i) => i.resolvedAt);
      const onTime = resolved.filter((i) => !i.slaResolveDue || (i.resolvedAt ?? now) <= i.slaResolveDue);
      return {
        id: t.id,
        name: t.name,
        department: t.department.name,
        assigned: list.length,
        resolved: resolved.length,
        openBacklog: backlog.get(t.id) ?? 0,
        avgWaitHours: r1(mean(list.map((i) => ((i.assignedAt?.getTime() ?? 0) - i.firstReportedAt.getTime()) / HOUR))),
        avgFieldHours: r1(mean(resolved.map((i) => ((i.resolvedAt?.getTime() ?? 0) - (i.assignedAt?.getTime() ?? 0)) / HOUR))),
        medianResolutionHours: r1(median(resolved.map((i) => ((i.resolvedAt?.getTime() ?? 0) - i.firstReportedAt.getTime()) / HOUR))),
        slaCompliance: resolved.length > 0 ? r2(onTime.length / resolved.length) : null,
      };
    })
    .filter((t) => t.assigned > 0 || t.openBacklog > 0)
    .sort((a, b) => (b.avgFieldHours ?? 0) - (a.avgFieldHours ?? 0));

  const departmentRows = departments
    .map((d) => ({ id: d.id, name: d.name, ...metricsOf(current.filter((i) => i.departmentId === d.id), now) }))
    .filter((d) => d.total > 0)
    .sort((a, b) => (a.slaCompliance ?? 1) - (b.slaCompliance ?? 1));

  // Hava – arıza ilişkisi (günlük)
  const daily = new Map<string, { precipitationMm: number; snowfallCm: number; waterIssues: number; winterIssues: number }>();
  for (let d = new Date(since); d <= now; d = new Date(d.getTime() + DAY)) {
    daily.set(dayKey(d), { precipitationMm: 0, snowfallCm: 0, waterIssues: 0, winterIssues: 0 });
  }
  for (const w of weather) {
    const row = daily.get(dayKey(w.observedAt));
    if (row) {
      row.precipitationMm += w.precipitationMm ?? 0;
      row.snowfallCm += w.snowfallCm ?? 0;
    }
  }
  for (const i of current) {
    const row = daily.get(dayKey(i.firstReportedAt));
    if (!row) continue;
    if (WATER_CODES.has(i.category.code)) row.waterIssues++;
    if (i.category.winterOps) row.winterIssues++;
  }
  const weatherSeries = [...daily.entries()].map(([date, v]) => ({
    date,
    precipitationMm: r1(v.precipitationMm) ?? 0,
    snowfallCm: r1(v.snowfallCm) ?? 0,
    waterIssues: v.waterIssues,
    winterIssues: v.winterIssues,
  }));
  const precip = weatherSeries.map((d) => d.precipitationMm);
  const water = weatherSeries.map((d) => d.waterIssues);

  return {
    window: { from: since.toISOString(), to: now.toISOString(), days },
    generatedAt: now.toISOString(),
    kpis: {
      ...kpis,
      level: healthLevel(kpis.healthScore),
      previous: {
        total: prev.total,
        slaCompliance: prev.slaCompliance,
        medianResolutionHours: prev.medianResolutionHours,
        healthScore: prev.total > 0 ? prev.healthScore : null,
      },
    },
    weeklyTrend: weeks,
    categoryGroups,
    neighbourhoods: neighbourhoodRows,
    teams: teamRows,
    departments: departmentRows,
    weather: {
      series: weatherSeries,
      correlation: {
        sameDay: r2(spearman(precip, water)),
        nextDay: r2(spearman(precip.slice(0, -1), water.slice(1))),
        days: weatherSeries.length,
      },
    },
    maintenance: maintenanceForecast(all, now),
  };
}

export type CityHealthReport = Awaited<ReturnType<typeof cityHealthReport>>;
