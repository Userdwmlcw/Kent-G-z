import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { IssueStatus, NotificationType } from "../../src/generated/prisma/enums.ts";
import { addObservation, getCamera, listCameras } from "../../src/modules/cameras/camera.service.ts";
import { createStaffReport } from "../../src/modules/operations/operations.service.ts";
import { createOrMergeReport } from "../../src/modules/reports/report.service.ts";
import { assignAndResolveWorkOrder } from "../../src/modules/work-orders/work-order.service.ts";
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

describe("kamera izleme ve merkez raporu", () => {
  it("kameradan raporlanan sorun açılır, kamera gözlemi yazılır ve aynı adımda ekibe gönderilir", async () => {
    const result = await createStaffReport(env.ctx, fx.operator, {
      categoryId: fx.snowCategoryId,
      ...BASE_POINT,
      description: "Kavşakta kar birikti, araçlar patinaj yapıyor",
      mobilityImpact: "VEHICLE_DIFFICULT",
      cameraId: fx.cameraId,
      observedCondition: "SNOW_HEAVY",
      assignTeamId: fx.snowTeamId,
      photos: [{ filename: "kamera.jpg", buffer: await makeJpeg("#dddddd") }],
    });

    expect(result.report.outcome).toBe("CREATED");
    expect(result.assignment?.issue.status).toBe(IssueStatus.ASSIGNED);
    expect(result.assignmentSkipped).toBeNull();

    const issue = await env.prisma.issue.findUniqueOrThrow({ where: { id: result.report.issue.id } });
    expect(issue.originChannel).toBe("CAMERA");
    expect(issue.mobilityImpact).toBe("VEHICLE_DIFFICULT");
    const report = await env.prisma.report.findFirstOrThrow({ where: { issueId: issue.id } });
    expect(report.cameraId).toBe(fx.cameraId);

    const camera = await getCamera(env.ctx, fx.cameraId);
    expect(camera.lastCondition).toBe("SNOW_HEAVY");
    expect(camera.observations[0]?.issueId).toBe(issue.id);
    expect(camera.nearbyIssues.map((i) => i.id)).toContain(issue.id);

    const task = await env.prisma.notification.findFirstOrThrow({
      where: { userId: fx.snowAgent.id, type: NotificationType.ISSUE_ASSIGNED },
    });
    expect(task.body).toContain("39.905800, 41.274500");
    // Personel raporunda operatöre "bildiriminiz alındı" düşmez
    expect(await env.prisma.notification.count({ where: { userId: fx.operator.id } })).toBe(0);
  });

  it("aynı noktadaki vatandaş bildirimiyle birleşir; ulaşım etkisi daha ağır olana yükselir", async () => {
    const citizen = await createOrMergeReport(env.ctx, must(fx.citizens[0]), {
      categoryId: fx.snowCategoryId,
      ...BASE_POINT,
      mobilityImpact: "SLOWED",
    });
    const staff = await createStaffReport(env.ctx, fx.operator, {
      categoryId: fx.snowCategoryId,
      ...BASE_POINT,
      mobilityImpact: "BLOCKED",
      cameraId: fx.cameraId,
    });
    expect(staff.report.outcome).toBe("MERGED");
    expect(staff.report.issue.id).toBe(citizen.issue.id);
    const issue = await env.prisma.issue.findUniqueOrThrow({ where: { id: citizen.issue.id } });
    expect(issue.mobilityImpact).toBe("BLOCKED");
    expect(issue.priorityScore.toNumber()).toBeGreaterThan(citizen.issue.priorityScore);
  });

  it("gözlem kaydı kameranın son durumunu günceller ve listede görünür", async () => {
    await addObservation(env.ctx, fx.operator, fx.cameraId, { condition: "ICE", note: "Kaldırımda buzlanma" });
    const cameras = await listCameras(env.ctx);
    expect(cameras[0]?.lastCondition).toBe("ICE");
    expect(cameras[0]?.lastObservation?.note).toBe("Kaldırımda buzlanma");
  });

  it("kış işi, müdahale (küreme/tuzlama) işaretlenmeden kapatılamaz", async () => {
    const { report } = await createStaffReport(env.ctx, fx.operator, {
      categoryId: fx.snowCategoryId,
      ...BASE_POINT,
      assignTeamId: fx.snowTeamId,
    });
    const base = {
      action: "RESOLVE" as const,
      issueId: report.issue.id,
      resolutionNote: "Yol küreme aracıyla açıldı.",
      afterPhotos: [{ filename: "a.jpg", buffer: await makeJpeg() }],
    };
    await expect(assignAndResolveWorkOrder(env.ctx, fx.snowAgent, base)).rejects.toMatchObject({ code: "VALIDATION_ERROR" });
    const done = await assignAndResolveWorkOrder(env.ctx, fx.snowAgent, { ...base, actions: ["SNOW_PLOWING", "SALTING"] });
    expect(done.issue.status).toBe(IssueStatus.RESOLVED);
    const issue = await env.prisma.issue.findUniqueOrThrow({ where: { id: report.issue.id } });
    expect(issue.resolutionActions).toEqual(["SNOW_PLOWING", "SALTING"]);
  });

  it("kış dışı kategoride ulaşım etkisi yok sayılır", async () => {
    const r = await createOrMergeReport(env.ctx, must(fx.citizens[0]), {
      categoryId: fx.potholeCategoryId,
      ...BASE_POINT,
      mobilityImpact: "BLOCKED",
    });
    const issue = await env.prisma.issue.findUniqueOrThrow({ where: { id: r.issue.id } });
    expect(issue.mobilityImpact).toBeNull();
  });
});
