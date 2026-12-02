import { describe, expect, it } from "vitest";
import { healthLevel, maintenanceForecast, median, metricsOf, spearman } from "../../src/modules/analytics/city-health.service.ts";

const NOW = new Date("2026-12-01T12:00:00Z");
const DAY = 86_400_000;

type Row = Parameters<typeof metricsOf>[0][number];

function row(p: Partial<Row> & { daysAgo: number }): Row {
  const first = new Date(NOW.getTime() - p.daysAgo * DAY);
  return {
    id: crypto.randomUUID(),
    trackingCode: "KG-26-TEST0000",
    status: "CLOSED",
    firstReportedAt: first,
    assignedAt: new Date(first.getTime() + 3_600_000),
    resolvedAt: new Date(first.getTime() + 24 * 3_600_000),
    slaResolveDue: new Date(first.getTime() + 48 * 3_600_000),
    recurrenceIndex: 0,
    urgencyScore: 5,
    h3R10: "8a2d0b2a0007fff",
    latitude: 39.9,
    longitude: 41.27,
    weatherAlertId: null,
    neighbourhoodId: null,
    departmentId: "d",
    assignedTeamId: "t",
    category: { id: "c1", code: "INFRA.SEWER_OVERFLOW", nameTr: "Kanalizasyon taşması", group: "INFRASTRUCTURE", baseWeight: 8, winterOps: false },
    neighbourhood: { name: "Yenişehir" },
    ...p,
  } as Row;
}

describe("istatistik yardımcıları", () => {
  it("medyan", () => {
    expect(median([5, 1, 3])).toBe(3);
    expect(median([4, 1, 3, 2])).toBe(2.5);
    expect(median([])).toBeNull();
  });

  it("Spearman: tam monoton ilişki 1, ters ilişki −1", () => {
    expect(spearman([1, 2, 3, 4, 5], [2, 4, 6, 8, 10])).toBeCloseTo(1);
    expect(spearman([1, 2, 3, 4, 5], [9, 7, 5, 3, 1])).toBeCloseTo(-1);
    expect(spearman([1, 2], [1, 2])).toBeNull();
  });
});

describe("sağlık skoru", () => {
  it("zamanında çözülen, tekrarsız işlerde skor yüksek", () => {
    const m = metricsOf([row({ daysAgo: 5 }), row({ daysAgo: 8 })], NOW);
    expect(m.slaCompliance).toBe(1);
    expect(m.healthScore).toBeGreaterThanOrEqual(90);
    expect(healthLevel(m.healthScore)).toBe("GOOD");
  });

  it("gecikmiş açık ve tekrarlayan işler skoru düşürür", () => {
    const late = row({ daysAgo: 10, status: "IN_PROGRESS", resolvedAt: null, recurrenceIndex: 2 });
    const m = metricsOf([late, row({ daysAgo: 4, resolvedAt: new Date(NOW.getTime() - 1 * DAY), recurrenceIndex: 1 })], NOW);
    expect(m.openOverdue).toBe(1);
    expect(m.recurrenceRate).toBe(1);
    expect(m.healthScore).toBeLessThan(50);
  });
});

describe("kestirimci bakım", () => {
  it("aynı noktada tekrarlayan arıza için sonraki tarihi tahmin eder", () => {
    const items = maintenanceForecast([row({ daysAgo: 90 }), row({ daysAgo: 60 }), row({ daysAgo: 30 })], NOW);
    expect(items).toHaveLength(1);
    const item = items[0]!;
    expect(item.occurrences).toBe(3);
    expect(item.medianIntervalDays).toBe(30);
    expect(item.daysUntilNext).toBe(0);
    expect(item.riskLevel).toBe("HIGH");
    expect(item.recommendation).toContain("Kanal hattını");
  });

  it("tek seferlik arıza listeye girmez; farklı nokta ayrı gruplanır", () => {
    const items = maintenanceForecast([row({ daysAgo: 10 }), row({ daysAgo: 5, h3R10: "8a2d0b2a0017fff" })], NOW);
    expect(items).toHaveLength(0);
  });

  it("şu an açık tekrar 'yine açık' tetikleyicisini alır", () => {
    const items = maintenanceForecast([row({ daysAgo: 40 }), row({ daysAgo: 2, status: "ASSIGNED", resolvedAt: null })], NOW);
    expect(items[0]?.isOpenNow).toBe(true);
    expect(items[0]?.trigger).toContain("açık");
  });
});
