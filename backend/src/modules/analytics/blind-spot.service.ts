import type { Prisma } from "../../generated/prisma/client.ts";
import type { CategoryGroup } from "../../generated/prisma/enums.ts";
import { cellCenter, cellOf, cellPolygon } from "../../lib/geo.ts";
import type { ServiceContext } from "../../lib/service-context.ts";
import { EXCLUDED_FROM_STATS, OPEN_STATUSES, isOpenStatus } from "../issues/issue-status.ts";
import {
  classifyReasons,
  computeCellMetrics,
  computeCityStats,
  heatWeight,
  levelFromScore,
  scoreCell,
  type BlindSpotLevel,
  type BlindSpotReason,
  type CellMetrics,
  type CellScores,
  type IssueForScoring,
} from "./blind-spot.scoring.ts";

export interface DetectBlindSpotsOptions {
  /** Analiz penceresi (gün). Varsayılan 30. */
  days?: number | undefined;
  /** H3 çözünürlüğü: 7 (~5 km²) · 8 (~0,74 km²) · 9 (~0,1 km², varsayılan) · 10 (~0,015 km²) */
  resolution?: number | undefined;
  categoryIds?: readonly string[] | undefined;
  groups?: readonly CategoryGroup[] | undefined;
  /** Birim yöneticisi yalnızca kendi biriminin verisini görür */
  departmentId?: string | null | undefined;
  /** Listeye alınacak en düşük yoğunluk skoru (0–100). Varsayılan 35. */
  minScore?: number | undefined;
  /** Dönen kör nokta listesi üst sınırı. Varsayılan 50. */
  limit?: number | undefined;
  /** Pencereden önce açılmış ama hâlâ açık ve gecikmiş kayıtlar dahil edilsin mi. Varsayılan true. */
  includeBacklog?: boolean | undefined;
}

export interface BlindSpot {
  cell: string;
  center: { latitude: number; longitude: number };
  level: BlindSpotLevel;
  reasons: BlindSpotReason[];
  scores: CellScores;
  metrics: CellMetrics;
  neighbourhood: string | null;
  dominantCategory: { id: string; code: string; name: string; share: number };
  topCategories: Array<{ code: string; name: string; count: number }>;
  sampleIssueIds: string[];
}

export interface HexagonFeature {
  type: "Feature";
  id: string;
  geometry: { type: "Polygon"; coordinates: number[][][] };
  properties: {
    cell: string;
    densityScore: number;
    level: BlindSpotLevel;
    issueCount: number;
    overdueCount: number;
    recurrenceCount: number;
    avgDelayHours: number;
    isBlindSpot: boolean;
  };
}

export interface BlindSpotReport {
  window: { from: string; to: string; days: number };
  resolution: number;
  generatedAt: string;
  summary: {
    totalIssues: number;
    cellsAnalyzed: number;
    blindSpotCount: number;
    byLevel: Record<BlindSpotLevel, number>;
    maxDensityScore: number;
    cityMeanIssuesPerCell: number;
  };
  /** Leaflet.heat / deck.gl HeatmapLayer uyumlu: [enlem, boylam, yoğunluk(0–1)] */
  heatmap: { points: Array<[number, number, number]>; maxIntensity: 1 };
  /** Altıgen koroplet katmanı (GeoJSON, [boylam, enlem]) */
  hexagons: { type: "FeatureCollection"; features: HexagonFeature[] };
  blindSpots: BlindSpot[];
}

const DAY_MS = 86_400_000;

/**
 * Son N günde (varsayılan 30) sık arıza veren veya çözümü geciken bölgeleri bulur.
 *
 * 1. Analiz penceresindeki kayıtlar + (isteğe bağlı) pencereden eski ama hâlâ açık ve
 *    SLA'sı aşılmış kayıtlar çekilir. Birleştirilmiş/mükerrer/reddedilmiş kayıtlar dışlanır.
 * 2. Her kayıt H3 altıgen hücresine yerleştirilir (eşit alanlı grid → bölgeler adil karşılaştırılır).
 * 3. Hücre metrikleri ve 0–100 yoğunluk skoru hesaplanır (bkz. blind-spot.scoring.ts).
 * 4. Çıktı: ısı katmanı noktaları, altıgen GeoJSON katmanı ve skora göre sıralı kör nokta listesi.
 */
export async function detectBlindSpots(ctx: ServiceContext, options: DetectBlindSpotsOptions = {}): Promise<BlindSpotReport> {
  const now = ctx.now();
  const days = clampInt(options.days ?? 30, 1, 365);
  const resolution = clampInt(options.resolution ?? 9, 7, 10);
  const minScore = Math.min(100, Math.max(0, options.minScore ?? 35));
  const limit = clampInt(options.limit ?? 50, 1, 500);
  const includeBacklog = options.includeBacklog ?? true;
  const since = new Date(now.getTime() - days * DAY_MS);

  const scope: Prisma.IssueWhereInput = {
    mergedIntoId: null,
    status: { notIn: [...EXCLUDED_FROM_STATS] },
    ...(options.departmentId ? { departmentId: options.departmentId } : {}),
    ...(options.categoryIds && options.categoryIds.length > 0 ? { categoryId: { in: [...options.categoryIds] } } : {}),
    ...(options.groups && options.groups.length > 0 ? { category: { group: { in: [...options.groups] } } } : {}),
  };
  const timeFilter: Prisma.IssueWhereInput[] = [{ firstReportedAt: { gte: since, lte: now } }];
  if (includeBacklog) {
    timeFilter.push({
      firstReportedAt: { lt: since },
      status: { in: [...OPEN_STATUSES] },
      slaResolveDue: { lt: now },
    });
  }

  const rows = await ctx.prisma.issue.findMany({
    where: { AND: [scope, { OR: timeFilter }] },
    select: {
      id: true,
      latitude: true,
      longitude: true,
      status: true,
      reportCount: true,
      priorityScore: true,
      firstReportedAt: true,
      resolvedAt: true,
      slaResolveDue: true,
      recurrenceOfId: true,
      category: { select: { id: true, code: true, nameTr: true } },
      neighbourhood: { select: { name: true } },
    },
  });

  const issues: IssueForScoring[] = rows.map((r) => ({
    id: r.id,
    latitude: r.latitude,
    longitude: r.longitude,
    isOpen: isOpenStatus(r.status),
    reportCount: r.reportCount,
    priorityScore: r.priorityScore.toNumber(),
    firstReportedAt: r.firstReportedAt,
    resolvedAt: r.resolvedAt,
    slaResolveDue: r.slaResolveDue,
    isRecurrence: r.recurrenceOfId !== null,
    categoryId: r.category.id,
    categoryCode: r.category.code,
    categoryName: r.category.nameTr,
    neighbourhood: r.neighbourhood?.name ?? null,
    isBacklog: r.firstReportedAt < since,
  }));

  // H3 hücrelerine grupla
  const byCell = new Map<string, IssueForScoring[]>();
  for (const issue of issues) {
    const cell = cellOf(issue, resolution);
    const bucket = byCell.get(cell);
    if (bucket) bucket.push(issue);
    else byCell.set(cell, [issue]);
  }

  const cellMetrics = new Map<string, CellMetrics>();
  for (const [cell, cellIssues] of byCell) cellMetrics.set(cell, computeCellMetrics(cellIssues, now));
  const city = computeCityStats([...cellMetrics.values()]);

  const features: HexagonFeature[] = [];
  const spots: BlindSpot[] = [];
  const byLevel: Record<BlindSpotLevel, number> = { CRITICAL: 0, HIGH: 0, MEDIUM: 0, LOW: 0 };
  let maxDensity = 0;

  for (const [cell, metrics] of cellMetrics) {
    const cellIssues = byCell.get(cell) ?? [];
    const scores = scoreCell(metrics, city);
    const reasons = classifyReasons(metrics);
    const level = levelFromScore(scores.densityScore);
    // Kör nokta: skor eşiği aşılmalı VE ya sık arıza ya da gecikme gerekçesi olmalı
    const isBlindSpot =
      scores.densityScore >= minScore && (reasons.includes("FREQUENT_FAILURES") || reasons.includes("DELAYED_RESOLUTION"));
    maxDensity = Math.max(maxDensity, scores.densityScore);

    features.push({
      type: "Feature",
      id: cell,
      geometry: { type: "Polygon", coordinates: [cellPolygon(cell)] },
      properties: {
        cell,
        densityScore: scores.densityScore,
        level,
        issueCount: metrics.issueCount,
        overdueCount: metrics.overdueCount,
        recurrenceCount: metrics.recurrenceCount,
        avgDelayHours: round1(metrics.avgDelayHours),
        isBlindSpot,
      },
    });

    if (!isBlindSpot) continue;
    byLevel[level]++;

    const categoryCounts = countBy(cellIssues, (i) => i.categoryId);
    const sortedCategories = [...categoryCounts.entries()].sort((a, b) => b[1] - a[1]);
    const [dominantId, dominantCount] = sortedCategories[0] ?? ["", 0];
    const dominant = cellIssues.find((i) => i.categoryId === dominantId);
    const neighbourhoodCounts = countBy(
      cellIssues.filter((i) => i.neighbourhood !== null),
      (i) => i.neighbourhood ?? "",
    );
    const topNeighbourhood = [...neighbourhoodCounts.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] ?? null;

    spots.push({
      cell,
      center: cellCenter(cell),
      level,
      reasons,
      scores,
      metrics: {
        ...metrics,
        overdueRatio: round1(metrics.overdueRatio * 100) / 100,
        avgDelayHours: round1(metrics.avgDelayHours),
        avgResolutionHours: metrics.avgResolutionHours === null ? null : round1(metrics.avgResolutionHours),
      },
      neighbourhood: topNeighbourhood,
      dominantCategory: {
        id: dominantId,
        code: dominant?.categoryCode ?? "",
        name: dominant?.categoryName ?? "",
        share: metrics.issueCount > 0 ? round1((dominantCount / metrics.issueCount) * 100) / 100 : 0,
      },
      topCategories: sortedCategories.slice(0, 3).map(([id, count]) => {
        const sample = cellIssues.find((i) => i.categoryId === id);
        return { code: sample?.categoryCode ?? "", name: sample?.categoryName ?? "", count };
      }),
      sampleIssueIds: [...cellIssues]
        .sort((a, b) => b.priorityScore - a.priorityScore)
        .slice(0, 5)
        .map((i) => i.id),
    });
  }

  spots.sort((a, b) => b.scores.densityScore - a.scores.densityScore || b.metrics.issueCount - a.metrics.issueCount);
  features.sort((a, b) => b.properties.densityScore - a.properties.densityScore);

  // Isı katmanı: her kayıt bir nokta, ağırlık 0–1 aralığına normalize
  const rawWeights = issues.map((issue) => heatWeight(issue, now));
  const maxWeight = rawWeights.length > 0 ? Math.max(...rawWeights) : 1;
  const points: Array<[number, number, number]> = issues.map((issue, index) => [
    round6(issue.latitude),
    round6(issue.longitude),
    Math.round(((rawWeights[index] ?? 0) / maxWeight) * 1000) / 1000,
  ]);

  return {
    window: { from: since.toISOString(), to: now.toISOString(), days },
    resolution,
    generatedAt: now.toISOString(),
    summary: {
      totalIssues: issues.length,
      cellsAnalyzed: cellMetrics.size,
      blindSpotCount: spots.length,
      byLevel,
      maxDensityScore: maxDensity,
      cityMeanIssuesPerCell: round1(city.meanIssueCount),
    },
    heatmap: { points, maxIntensity: 1 },
    hexagons: { type: "FeatureCollection", features },
    blindSpots: spots.slice(0, limit),
  };
}

function countBy<T>(items: readonly T[], key: (item: T) => string): Map<string, number> {
  const map = new Map<string, number>();
  for (const item of items) {
    const k = key(item);
    map.set(k, (map.get(k) ?? 0) + 1);
  }
  return map;
}

function clampInt(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, Math.trunc(value)));
}

const round1 = (value: number): number => Math.round(value * 10) / 10;
const round6 = (value: number): number => Math.round(value * 1e6) / 1e6;
