import argon2 from "argon2";
import type { FastifyInstance } from "fastify";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { buildApp } from "../../src/app.ts";
import { config } from "../../src/config/env.ts";
import { UserRole } from "../../src/generated/prisma/enums.ts";
import { destinationPoint } from "../../src/lib/geo.ts";
import { createOrMergeReport } from "../../src/modules/reports/report.service.ts";
import { findDuplicateSuspects } from "../../src/modules/triage/duplicate-detector.ts";
import { mergeIssues } from "../../src/modules/triage/merge.service.ts";
import { BASE_POINT, createTestEnv, must, resetDatabase, seedFixtures, type Fixtures, type TestEnv } from "./helpers.ts";

let env: TestEnv;
let fx: Fixtures;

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

describe("akıllı sınıflandırma — bildirim akışı", () => {
  it("bildirimde metin aciliyeti hesaplanır, kayda yazılır ve öncelik puanına katılır", async () => {
    const calm = await createOrMergeReport(env.ctx, must(fx.citizens[0]), {
      categoryId: fx.potholeCategoryId,
      ...BASE_POINT,
      description: "Yolda küçük bir çukur var",
    });
    const urgent = await createOrMergeReport(env.ctx, must(fx.citizens[1]), {
      categoryId: fx.potholeCategoryId,
      ...destinationPoint(BASE_POINT, 0, 400),
      description: "Okul önünde derin çukur, bir öğrenci düştü ve yaralandı!",
    });
    expect(urgent.triage?.score).toBeGreaterThan(calm.triage?.score ?? 10);
    expect(urgent.issue.priorityScore).toBeGreaterThan(calm.issue.priorityScore);
    const issue = await env.prisma.issue.findUniqueOrThrow({ where: { id: urgent.issue.id } });
    expect(issue.urgencyScore).toBe(urgent.triage?.score);
    const report = await env.prisma.report.findFirstOrThrow({ where: { issueId: urgent.issue.id } });
    expect(report.aiSignals).toEqual(expect.arrayContaining([expect.objectContaining({ label: "Yaralanma" })]));
  });

  it("kış kategorisinde seçilmeyen ulaşım etkisi metinden çıkarılır", async () => {
    const r = await createOrMergeReport(env.ctx, must(fx.citizens[0]), {
      categoryId: fx.snowCategoryId,
      ...BASE_POINT,
      description: "Cadde kürenmemiş, yol kapandı",
    });
    const issue = await env.prisma.issue.findUniqueOrThrow({ where: { id: r.issue.id } });
    expect(issue.mobilityImpact).toBe("BLOCKED");
  });
});

describe("mükerrer tespiti ve birleştirme", () => {
  it("yarıçap dışındaki benzer kaydı metin + konumla muhtemel mükerrer bulur, operatör birleştirir", async () => {
    const a = await createOrMergeReport(env.ctx, must(fx.citizens[0]), {
      categoryId: fx.potholeCategoryId,
      ...BASE_POINT,
      description: "Cumhuriyet caddesinde derin çukur var",
    });
    // 70 m: otomatik birleştirme yarıçapı (50 m) dışında
    const b = await createOrMergeReport(env.ctx, must(fx.citizens[1]), {
      categoryId: fx.potholeCategoryId,
      ...destinationPoint(BASE_POINT, 90, 70),
      description: "Cumhuriyet caddesindeki derin çukur büyüdü",
    });
    expect(b.outcome).toBe("CREATED");

    const suspects = await findDuplicateSuspects(env.ctx, {
      categoryId: fx.potholeCategoryId,
      point: destinationPoint(BASE_POINT, 90, 70),
      text: "Cumhuriyet caddesindeki derin çukur büyüdü",
      excludeIssueId: b.issue.id,
    });
    expect(suspects[0]?.issueId).toBe(a.issue.id);
    expect(suspects[0]?.likely).toBe(true);
    expect(suspects[0]?.reasons.join(" ")).toContain("Açıklama benzerliği");

    const merged = await mergeIssues(env.ctx, fx.operator, b.issue.id, a.issue.id);
    expect(merged.target.reportCount).toBe(2);
    expect(merged.movedReports).toBe(1);
    const source = await env.prisma.issue.findUniqueOrThrow({ where: { id: b.issue.id } });
    expect(source.status).toBe("DUPLICATE");
    expect(source.mergedIntoId).toBe(a.issue.id);
    const note = await env.prisma.notification.findFirst({
      where: { userId: must(fx.citizens[1]).id, type: "ISSUE_MERGED" },
    });
    expect(note?.body).toContain(a.issue.trackingCode);
  });

  it("farklı kategori grubundaki kayıtlar birleştirilemez; vatandaş birleştiremez", async () => {
    const a = await createOrMergeReport(env.ctx, must(fx.citizens[0]), { categoryId: fx.potholeCategoryId, ...BASE_POINT });
    const b = await createOrMergeReport(env.ctx, must(fx.citizens[1]), { categoryId: fx.lightCategoryId, ...BASE_POINT });
    await expect(mergeIssues(env.ctx, fx.operator, b.issue.id, a.issue.id)).rejects.toMatchObject({ code: "VALIDATION_ERROR" });
    await expect(mergeIssues(env.ctx, must(fx.citizens[0]), b.issue.id, a.issue.id)).rejects.toMatchObject({ code: "FORBIDDEN" });
  });
});

describe("HTTP: analiz ve Kent Sağlığı Raporu", () => {
  let app: FastifyInstance;
  let citizenToken = "";
  let analystToken = "";

  beforeEach(async () => {
    app = await buildApp({ config, ctx: env.ctx, logger: false });
    const hash = await argon2.hash("Test!12345");
    for (const [email, role] of [
      ["v@test.local", UserRole.CITIZEN],
      ["a@test.local", UserRole.ANALYST],
    ] as const) {
      await env.prisma.user.create({
        data: { email, passwordHash: hash, fullName: email, role, emailVerifiedAt: new Date(), kvkkConsentAt: new Date() },
      });
    }
    const login = async (email: string) =>
      (await app.inject({ method: "POST", url: "/api/v1/auth/login", payload: { email, password: "Test!12345" } })).json().data
        .accessToken as string;
    citizenToken = await login("v@test.local");
    analystToken = await login("a@test.local");
  });

  it("POST /triage/analyze aciliyet, gerekçe ve kategori önerisi döner", async () => {
    const res = await app.inject({
      method: "POST",
      url: "/api/v1/triage/analyze",
      headers: { authorization: `Bearer ${citizenToken}` },
      payload: { categoryId: fx.potholeCategoryId, text: "Rögar kapağı açık, çocuklar düşebilir!!", ...BASE_POINT },
    });
    expect(res.statusCode).toBe(200);
    const data = res.json().data;
    expect(data.urgency.score).toBeGreaterThanOrEqual(7);
    expect(data.urgency.signals.length).toBeGreaterThan(0);
    expect(data.duplicates).toEqual([]);
  });

  it("GET /analytics/city-health rapor yapısını döner; vatandaş erişemez", async () => {
    await app.close();
    app = await buildApp({ config, ctx: env.ctx, logger: false });
    await createOrMergeReport(env.ctx, must(fx.citizens[0]), { categoryId: fx.potholeCategoryId, ...BASE_POINT });
    const res = await app.inject({
      method: "GET",
      url: "/api/v1/analytics/city-health?days=30",
      headers: { authorization: `Bearer ${analystToken}` },
    });
    expect(res.statusCode).toBe(200);
    const d = res.json().data;
    expect(d.kpis.total).toBe(1);
    expect(d.neighbourhoods.length).toBeGreaterThan(0);
    expect(d.weeklyTrend.length).toBeGreaterThanOrEqual(4);
    expect(d.weather.series).toHaveLength(31);
    const denied = await app.inject({
      method: "GET",
      url: "/api/v1/analytics/city-health",
      headers: { authorization: `Bearer ${citizenToken}` },
    });
    expect(denied.statusCode).toBe(403);
    await app.close();
  });
});
