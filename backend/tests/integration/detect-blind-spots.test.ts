import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { IssueStatus, Priority } from "../../src/generated/prisma/enums.ts";
import { cellCenter, cellOf, destinationPoint, h3Indexes, type LatLng } from "../../src/lib/geo.ts";
import { detectBlindSpots } from "../../src/modules/analytics/blind-spot.service.ts";
import { BASE_POINT, createTestEnv, must, resetDatabase, seedFixtures, type Fixtures, type TestEnv } from "./helpers.ts";

let env: TestEnv;
let fx: Fixtures;
const DAY = 86_400_000;
let codeCounter = 0;

beforeAll(async () => {
  env = await createTestEnv();
});
afterAll(async () => {
  await env.close();
});
beforeEach(async () => {
  await resetDatabase(env.prisma);
  fx = await seedFixtures(env.prisma);
});

async function insertIssue(opts: {
  point: LatLng;
  categoryId: string;
  departmentId: string;
  daysAgo: number;
  status: IssueStatus;
  resolvedAfterHours?: number;
  slaHours: number;
  reportCount?: number;
  recurrenceOfId?: string;
  neighbourhood?: string;
}): Promise<string> {
  const neighbourhood = opts.neighbourhood
    ? await env.prisma.neighbourhood.findFirstOrThrow({ where: { name: opts.neighbourhood } })
    : null;
  const reportedAt = new Date(env.clock.now.getTime() - opts.daysAgo * DAY);
  const issue = await env.prisma.issue.create({
    data: {
      trackingCode: `KG-26-T${String(++codeCounter).padStart(7, "0")}`,
      categoryId: opts.categoryId,
      departmentId: opts.departmentId,
      status: opts.status,
      priority: Priority.P3,
      priorityScore: 40,
      title: "test",
      latitude: opts.point.latitude,
      longitude: opts.point.longitude,
      ...h3Indexes(opts.point),
      reportCount: opts.reportCount ?? 1,
      firstReportedAt: reportedAt,
      resolvedAt:
        opts.resolvedAfterHours !== undefined ? new Date(reportedAt.getTime() + opts.resolvedAfterHours * 3_600_000) : null,
      slaResolveDue: new Date(reportedAt.getTime() + opts.slaHours * 3_600_000),
      recurrenceOfId: opts.recurrenceOfId ?? null,
      neighbourhoodId: neighbourhood?.id ?? null,
    },
  });
  return issue.id;
}

describe("detectBlindSpots", () => {
  it("sık arıza veren bölgeyi en yüksek skorla döndürür ve ısı katmanı üretir", async () => {
    // Yoğun küme: 6 çukur, 40 m çapında. Küme, H3 r9 hücresinin merkezine yerleştirilir
    // (sabit grid sınırı kümeyi ikiye bölmesin; r9 hücresinin iç yarıçapı ~150 m).
    const center = cellCenter(cellOf(BASE_POINT, 9));
    for (let i = 0; i < 6; i++) {
      await insertIssue({
        point: destinationPoint(center, i * 60, 20),
        neighbourhood: "Lalapaşa",
        categoryId: fx.potholeCategoryId,
        departmentId: fx.departmentId,
        daysAgo: 2 + i * 3,
        status: IssueStatus.CLOSED,
        resolvedAfterHours: 20,
        slaHours: 48,
        reportCount: 3,
      });
    }
    // Uzakta tek bir kayıt
    await insertIssue({
      point: { latitude: 39.8875, longitude: 41.2705 },
      categoryId: fx.potholeCategoryId,
      departmentId: fx.departmentId,
      daysAgo: 4,
      status: IssueStatus.CLOSED,
      resolvedAfterHours: 10,
      slaHours: 48,
    });

    const report = await detectBlindSpots(env.ctx, { days: 30, resolution: 9 });
    const top = must(report.blindSpots[0]);
    expect(top.metrics.issueCount).toBe(6);
    expect(top.reasons).toContain("FREQUENT_FAILURES");
    expect(top.dominantCategory.code).toBe("ROAD.POTHOLE");
    expect(top.neighbourhood).toBe("Lalapaşa");
    expect(report.summary.totalIssues).toBe(7);
    expect(report.heatmap.points).toHaveLength(7);
    expect(Math.max(...report.heatmap.points.map((p) => p[2]))).toBe(1);
    expect(report.hexagons.features.length).toBeGreaterThanOrEqual(2);
    const ring = must(report.hexagons.features[0]).geometry.coordinates[0];
    expect(must(ring).length).toBeGreaterThanOrEqual(7); // kapalı altıgen halkası
  });

  it("çözümü geciken bölgeyi DELAYED_RESOLUTION olarak işaretler", async () => {
    const dadaskent = cellCenter(cellOf({ latitude: 39.9195, longitude: 41.2235 }, 9));
    for (let i = 0; i < 3; i++) {
      await insertIssue({
        point: destinationPoint(dadaskent, i * 120, 30),
        neighbourhood: "Dadaşkent",
        categoryId: fx.lightCategoryId,
        departmentId: fx.otherDepartmentId,
        daysAgo: 10 + i,
        status: IssueStatus.ASSIGNED,
        slaHours: 72,
      });
    }
    const report = await detectBlindSpots(env.ctx, { days: 30 });
    const spot = must(report.blindSpots.find((s) => s.neighbourhood === "Dadaşkent"));
    expect(spot.reasons).toContain("DELAYED_RESOLUTION");
    expect(spot.metrics.overdueCount).toBe(3);
    expect(spot.metrics.avgDelayHours).toBeGreaterThan(100);
  });

  it("pencere dışındaki çözülmüş kayıtları saymaz ama gecikmiş açık kayıtları (backlog) sayar", async () => {
    await insertIssue({
      point: BASE_POINT,
      categoryId: fx.potholeCategoryId,
      departmentId: fx.departmentId,
      daysAgo: 60,
      status: IssueStatus.CLOSED,
      resolvedAfterHours: 5,
      slaHours: 48,
    });
    await insertIssue({
      point: BASE_POINT,
      categoryId: fx.potholeCategoryId,
      departmentId: fx.departmentId,
      daysAgo: 45,
      status: IssueStatus.IN_PROGRESS,
      slaHours: 48,
    });
    const withBacklog = await detectBlindSpots(env.ctx, { days: 30, minScore: 0 });
    expect(withBacklog.summary.totalIssues).toBe(1);
    const withoutBacklog = await detectBlindSpots(env.ctx, { days: 30, includeBacklog: false });
    expect(withoutBacklog.summary.totalIssues).toBe(0);
  });

  it("birim filtresi uygulanır (birim yöneticisi yalnızca kendi verisini görür)", async () => {
    await insertIssue({
      point: BASE_POINT,
      categoryId: fx.potholeCategoryId,
      departmentId: fx.departmentId,
      daysAgo: 3,
      status: IssueStatus.NEW,
      slaHours: 48,
    });
    await insertIssue({
      point: BASE_POINT,
      categoryId: fx.lightCategoryId,
      departmentId: fx.otherDepartmentId,
      daysAgo: 3,
      status: IssueStatus.NEW,
      slaHours: 48,
    });
    const report = await detectBlindSpots(env.ctx, { departmentId: fx.otherDepartmentId });
    expect(report.summary.totalIssues).toBe(1);
  });

  it("veri yoksa boş ama geçerli bir rapor döner", async () => {
    const report = await detectBlindSpots(env.ctx);
    expect(report.summary.totalIssues).toBe(0);
    expect(report.blindSpots).toEqual([]);
    expect(report.heatmap.points).toEqual([]);
    expect(report.hexagons.features).toEqual([]);
  });
});
