import { describe, expect, it } from "vitest";
import {
  classifyReasons,
  computeCellMetrics,
  computeCityStats,
  delayHours,
  levelFromScore,
  scoreCell,
  type IssueForScoring,
} from "../../src/modules/analytics/blind-spot.scoring.ts";

const NOW = new Date("2026-12-01T12:00:00Z");
const H = 3_600_000;

function issue(partial: Partial<IssueForScoring>): IssueForScoring {
  return {
    id: crypto.randomUUID(),
    latitude: 39.9,
    longitude: 41.27,
    isOpen: false,
    reportCount: 1,
    priorityScore: 40,
    firstReportedAt: new Date(NOW.getTime() - 100 * H),
    resolvedAt: new Date(NOW.getTime() - 80 * H),
    slaResolveDue: new Date(NOW.getTime() - 52 * H),
    isRecurrence: false,
    categoryId: "c",
    categoryCode: "ROAD.POTHOLE",
    categoryName: "Yol çukuru",
    neighbourhood: "Lalapaşa",
    isBacklog: false,
    ...partial,
  };
}

describe("kör nokta skorlama", () => {
  it("açık ve süresi geçmiş kayıt için gecikme şimdiye göre hesaplanır", () => {
    const i = issue({ isOpen: true, resolvedAt: null, slaResolveDue: new Date(NOW.getTime() - 30 * H) });
    expect(delayHours(i, NOW)).toBe(30);
  });

  it("zamanında çözülen kayıtta gecikme 0", () => {
    expect(delayHours(issue({}), NOW)).toBe(0);
  });

  it("hücre metrikleri ve gerekçeler", () => {
    const issues = [
      issue({}),
      issue({ isOpen: true, resolvedAt: null, slaResolveDue: new Date(NOW.getTime() - 48 * H), reportCount: 5 }),
      issue({ isRecurrence: true, reportCount: 4 }),
    ];
    const m = computeCellMetrics(issues, NOW);
    expect(m.issueCount).toBe(3);
    expect(m.openCount).toBe(1);
    expect(m.overdueCount).toBe(1);
    expect(m.reportCount).toBe(10);
    expect(m.avgResolutionHours).toBe(20);
    expect(classifyReasons(m)).toEqual(["FREQUENT_FAILURES", "DELAYED_RESOLUTION", "RECURRING", "HIGH_CITIZEN_PRESSURE"]);
  });

  it("en yoğun hücre en yüksek skoru alır, skor 0–100 aralığında", () => {
    const dense = computeCellMetrics(Array.from({ length: 10 }, () => issue({})), NOW);
    const sparse = computeCellMetrics([issue({})], NOW);
    const city = computeCityStats([dense, sparse]);
    const a = scoreCell(dense, city);
    const b = scoreCell(sparse, city);
    expect(a.densityScore).toBeGreaterThan(b.densityScore);
    expect(a.densityScore).toBeLessThanOrEqual(100);
    expect(a.zScore).toBeGreaterThan(0);
    expect(b.zScore).toBeLessThan(0);
  });

  it("seviye eşikleri", () => {
    expect(levelFromScore(80)).toBe("CRITICAL");
    expect(levelFromScore(60)).toBe("HIGH");
    expect(levelFromScore(40)).toBe("MEDIUM");
    expect(levelFromScore(10)).toBe("LOW");
  });
});
