import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { IssueStatus, NotificationType } from "../../src/generated/prisma/enums.ts";
import { AppError } from "../../src/lib/errors.ts";
import { destinationPoint } from "../../src/lib/geo.ts";
import { createOrMergeReport, findDuplicateCandidates } from "../../src/modules/reports/report.service.ts";
import { BASE_POINT, createTestEnv, makeJpeg, must, resetDatabase, seedFixtures, type Fixtures, type TestEnv } from "./helpers.ts";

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

const citizen = (i: number) => must(fx.citizens[i]);

describe("createOrMergeReport", () => {
  it("yakında açık kayıt yoksa yeni kayıt açar", async () => {
    const result = await createOrMergeReport(env.ctx, citizen(0), {
      categoryId: fx.potholeCategoryId,
      ...BASE_POINT,
      description: "Derin çukur, araçlar zarar görüyor",
    });

    expect(result.outcome).toBe("CREATED");
    expect(result.issue.reportCount).toBe(1);
    expect(result.issue.status).toBe(IssueStatus.NEW);
    expect(result.issue.trackingCode).toMatch(/^KG-26-[2-9A-Z]{8}$/);
    expect(result.issue.neighbourhood).toBe("Lalapaşa");

    const issue = await env.prisma.issue.findUniqueOrThrow({ where: { id: result.issue.id } });
    expect(issue.departmentId).toBe(fx.departmentId);
    expect(issue.slaResolveDue).not.toBeNull();
    const history = await env.prisma.issueStatusHistory.findMany({ where: { issueId: issue.id } });
    expect(history).toHaveLength(1);
    const notification = await env.prisma.notification.findFirstOrThrow({ where: { userId: citizen(0).id } });
    expect(notification.type).toBe(NotificationType.ISSUE_CREATED);
  });

  it("50 m içindeki aynı kategorideki açık kayda birleştirir, reportCount ve priorityScore artar", async () => {
    const first = await createOrMergeReport(env.ctx, citizen(0), { categoryId: fx.potholeCategoryId, ...BASE_POINT });
    const near = destinationPoint(BASE_POINT, 90, 30);
    const second = await createOrMergeReport(env.ctx, citizen(1), {
      categoryId: fx.potholeCategoryId,
      ...near,
      citizenUrgency: 3,
    });

    expect(second.outcome).toBe("MERGED");
    expect(second.issue.id).toBe(first.issue.id);
    expect(second.issue.reportCount).toBe(2);
    expect(second.issue.priorityScore).toBeGreaterThan(first.issue.priorityScore);
    expect(second.merge?.distanceM).toBeGreaterThan(25);
    expect(second.merge?.distanceM).toBeLessThan(35);
    expect(await env.prisma.issue.count()).toBe(1);
    expect(await env.prisma.report.count({ where: { issueId: first.issue.id } })).toBe(2);
  });

  it("50 m dışındaki bildirim ayrı kayıt açar", async () => {
    await createOrMergeReport(env.ctx, citizen(0), { categoryId: fx.potholeCategoryId, ...BASE_POINT });
    const far = destinationPoint(BASE_POINT, 0, 80);
    const result = await createOrMergeReport(env.ctx, citizen(1), { categoryId: fx.potholeCategoryId, ...far });
    expect(result.outcome).toBe("CREATED");
    expect(await env.prisma.issue.count()).toBe(2);
  });

  it("farklı kategori aynı noktada olsa da birleştirilmez", async () => {
    await createOrMergeReport(env.ctx, citizen(0), { categoryId: fx.potholeCategoryId, ...BASE_POINT });
    const result = await createOrMergeReport(env.ctx, citizen(1), { categoryId: fx.lightCategoryId, ...BASE_POINT });
    expect(result.outcome).toBe("CREATED");
    expect(await env.prisma.issue.count()).toBe(2);
  });

  it("tekilleştirmesi kapalı kategoride her bildirim yeni kayıttır", async () => {
    await createOrMergeReport(env.ctx, citizen(0), { categoryId: fx.parkCategoryId, ...BASE_POINT });
    const result = await createOrMergeReport(env.ctx, citizen(1), { categoryId: fx.parkCategoryId, ...BASE_POINT });
    expect(result.outcome).toBe("CREATED");
  });

  it("aynı vatandaş aynı sorunu ikinci kez bildirirse sayaç artmaz", async () => {
    const first = await createOrMergeReport(env.ctx, citizen(0), { categoryId: fx.potholeCategoryId, ...BASE_POINT });
    const again = await createOrMergeReport(env.ctx, citizen(0), {
      categoryId: fx.potholeCategoryId,
      ...destinationPoint(BASE_POINT, 180, 10),
    });
    expect(again.outcome).toBe("ALREADY_REPORTED");
    expect(again.issue.reportCount).toBe(1);
    expect(again.issue.id).toBe(first.issue.id);
  });

  it("aynı idempotency anahtarı ikinci kez kayıt oluşturmaz", async () => {
    const input = { categoryId: fx.potholeCategoryId, ...BASE_POINT, idempotencyKey: "abc12345-retry" };
    const first = await createOrMergeReport(env.ctx, citizen(0), input);
    const replay = await createOrMergeReport(env.ctx, citizen(0), input);
    expect(replay.replayed).toBe(true);
    expect(replay.reportId).toBe(first.reportId);
    expect(await env.prisma.report.count()).toBe(1);
  });

  it("eşzamanlı 6 bildirim tek kayıtta birleşir (yarış durumu yok)", async () => {
    const results = await Promise.all(
      fx.citizens.slice(0, 6).map((actor, i) =>
        createOrMergeReport(env.ctx, actor, {
          categoryId: fx.potholeCategoryId,
          ...destinationPoint(BASE_POINT, i * 60, 15),
        }),
      ),
    );
    expect(await env.prisma.issue.count()).toBe(1);
    expect(results.filter((r) => r.outcome === "CREATED")).toHaveLength(1);
    const issue = await env.prisma.issue.findFirstOrThrow();
    expect(issue.reportCount).toBe(6);
  });

  it("aynı noktada yakın zamanda çözülmüş sorun varsa yeni kaydı tekrar olarak işaretler", async () => {
    const first = await createOrMergeReport(env.ctx, citizen(0), { categoryId: fx.potholeCategoryId, ...BASE_POINT });
    await env.prisma.issue.update({
      where: { id: first.issue.id },
      data: { status: IssueStatus.RESOLVED, resolvedAt: new Date(env.clock.now.getTime() - 5 * 86_400_000) },
    });
    const result = await createOrMergeReport(env.ctx, citizen(1), { categoryId: fx.potholeCategoryId, ...BASE_POINT });
    expect(result.outcome).toBe("CREATED");
    expect(result.recurrence?.previousIssueId).toBe(first.issue.id);
    expect(result.recurrence?.recurrenceIndex).toBe(1);
    expect(result.priorityBreakdown?.recurrence).toBe(4);
  });

  it("fotoğrafları EXIF'ten arındırıp kaydeder", async () => {
    const result = await createOrMergeReport(env.ctx, citizen(0), {
      categoryId: fx.potholeCategoryId,
      ...BASE_POINT,
      photos: [{ filename: "cukur.jpg", buffer: await makeJpeg() }],
    });
    expect(result.photoCount).toBe(1);
    const attachment = await env.prisma.attachment.findFirstOrThrow({ where: { issueId: result.issue.id } });
    expect(attachment.mimeType).toBe("image/webp");
    const stored = await env.ctx.storage.get(attachment.storageKey);
    expect(stored.includes(Buffer.from("GPS-Leak 3000"))).toBe(false);
  });

  it("hizmet alanı dışındaki konumu reddeder", async () => {
    await expect(
      createOrMergeReport(env.ctx, citizen(0), { categoryId: fx.potholeCategoryId, latitude: 41.0082, longitude: 28.9784 }),
    ).rejects.toMatchObject({ code: "OUT_OF_SERVICE_AREA" } satisfies Partial<AppError>);
  });

  it("düşük GPS doğruluğunda haritadan işaretleme ister", async () => {
    await expect(
      createOrMergeReport(env.ctx, citizen(0), { categoryId: fx.potholeCategoryId, ...BASE_POINT, locationAccuracyM: 450 }),
    ).rejects.toMatchObject({ code: "LOW_LOCATION_ACCURACY" });
  });

  it("gönderim öncesi yakın açık kayıtları önerir", async () => {
    await createOrMergeReport(env.ctx, citizen(0), { categoryId: fx.potholeCategoryId, ...BASE_POINT });
    const candidates = await findDuplicateCandidates(env.ctx, {
      categoryId: fx.potholeCategoryId,
      ...destinationPoint(BASE_POINT, 45, 70),
    });
    expect(candidates).toHaveLength(1);
    expect(must(candidates[0]).distanceM).toBeGreaterThan(65);
  });
});
