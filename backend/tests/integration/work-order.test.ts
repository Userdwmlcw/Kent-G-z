import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { IssueStatus, NotificationType } from "../../src/generated/prisma/enums.ts";
import { destinationPoint } from "../../src/lib/geo.ts";
import { createOrMergeReport } from "../../src/modules/reports/report.service.ts";
import { assignAndResolveWorkOrder } from "../../src/modules/work-orders/work-order.service.ts";
import { BASE_POINT, createTestEnv, makeJpeg, must, resetDatabase, seedFixtures, type Fixtures, type TestEnv } from "./helpers.ts";

let env: TestEnv;
let fx: Fixtures;
let issueId: string;

beforeAll(async () => {
  env = await createTestEnv();
});
afterAll(async () => {
  await env.close();
});
beforeEach(async () => {
  await resetDatabase(env.prisma);
  fx = await seedFixtures(env.prisma);
  const created = await createOrMergeReport(env.ctx, must(fx.citizens[0]), { categoryId: fx.potholeCategoryId, ...BASE_POINT });
  await createOrMergeReport(env.ctx, must(fx.citizens[1]), {
    categoryId: fx.potholeCategoryId,
    ...destinationPoint(BASE_POINT, 90, 20),
  });
  issueId = created.issue.id;
});

const hoursLater = (h: number) => {
  env.clock.now = new Date(env.clock.now.getTime() + h * 3_600_000);
};

describe("assignAndResolveWorkOrder", () => {
  it("operatör ataması: NEW → VERIFIED → ASSIGNED, ekip ve vatandaşlar bilgilendirilir", async () => {
    const result = await assignAndResolveWorkOrder(env.ctx, fx.operator, { action: "ASSIGN", issueId, teamId: fx.teamId });

    expect(result.issue.status).toBe(IssueStatus.ASSIGNED);
    expect(result.issue.previousStatus).toBe(IssueStatus.NEW);
    expect(result.issue.assignedTeam?.name).toBe("Asfalt Ekibi 1");
    expect(result.notifiedCitizenCount).toBe(2);
    expect(result.notifiedStaffCount).toBe(1);

    const history = await env.prisma.issueStatusHistory.findMany({ where: { issueId }, orderBy: { createdAt: "asc" } });
    expect(history.map((h) => h.toStatus)).toEqual([IssueStatus.NEW, IssueStatus.VERIFIED, IssueStatus.ASSIGNED]);
    const citizenNotes = await env.prisma.notification.findMany({
      where: { userId: must(fx.citizens[1]).id, type: NotificationType.ISSUE_STATUS_CHANGED },
    });
    expect(citizenNotes).toHaveLength(1);
  });

  it("saha ekibi fotoğraf ve notla çözer; vatandaşlara çözüm bildirimi düşer", async () => {
    await assignAndResolveWorkOrder(env.ctx, fx.operator, { action: "ASSIGN", issueId, teamId: fx.teamId });
    hoursLater(2);
    await assignAndResolveWorkOrder(env.ctx, fx.agent, { action: "START", issueId });
    hoursLater(3);
    const result = await assignAndResolveWorkOrder(env.ctx, fx.agent, {
      action: "RESOLVE",
      issueId,
      resolutionNote: "Çukur kesilip sıcak asfaltla yamandı.",
      afterPhotos: [{ filename: "sonra.jpg", buffer: await makeJpeg("#333333") }],
      beforePhotos: [{ filename: "once.jpg", buffer: await makeJpeg("#aa0000") }],
    });

    expect(result.issue.status).toBe(IssueStatus.RESOLVED);
    expect(result.issue.resolutionHours).toBe(5);
    expect(result.issue.slaBreached).toBe(false);
    expect(result.attachments.map((a) => a.kind).sort()).toEqual(["AFTER", "BEFORE"]);
    expect(result.notifiedCitizenCount).toBe(2);

    const resolvedNote = await env.prisma.notification.findFirstOrThrow({
      where: { userId: must(fx.citizens[0]).id, type: NotificationType.ISSUE_RESOLVED },
    });
    expect(resolvedNote.body).toContain("çözüldü");
    const issue = await env.prisma.issue.findUniqueOrThrow({ where: { id: issueId } });
    expect(issue.resolvedById).toBe(fx.agent.id);
    expect(issue.resolutionNote).toBe("Çukur kesilip sıcak asfaltla yamandı.");
  });

  it("başlatılmadan çözülen işte örtük başlangıç tarihçeye düşer", async () => {
    await assignAndResolveWorkOrder(env.ctx, fx.operator, { action: "ASSIGN", issueId, teamId: fx.teamId });
    await assignAndResolveWorkOrder(env.ctx, fx.agent, {
      action: "RESOLVE",
      issueId,
      resolutionNote: "Yerinde müdahale edildi ve kapatıldı.",
      afterPhotos: [{ filename: "a.jpg", buffer: await makeJpeg() }],
    });
    const statuses = (await env.prisma.issueStatusHistory.findMany({ where: { issueId }, orderBy: { createdAt: "asc" } })).map(
      (h) => h.toStatus,
    );
    expect(statuses).toContain(IssueStatus.IN_PROGRESS);
    expect(statuses.at(-1)).toBe(IssueStatus.RESOLVED);
  });

  it("fotoğrafsız çözüm reddedilir", async () => {
    await assignAndResolveWorkOrder(env.ctx, fx.operator, { action: "ASSIGN", issueId, teamId: fx.teamId });
    await expect(
      assignAndResolveWorkOrder(env.ctx, fx.agent, {
        action: "RESOLVE",
        issueId,
        resolutionNote: "Fotoğraf eklemeyi unuttum ama yaptım.",
        afterPhotos: [],
      }),
    ).rejects.toMatchObject({ code: "PHOTO_REQUIRED" });
  });

  it("başka ekibin personeli işi kapatamaz", async () => {
    await assignAndResolveWorkOrder(env.ctx, fx.operator, { action: "ASSIGN", issueId, teamId: fx.teamId });
    await expect(
      assignAndResolveWorkOrder(env.ctx, fx.outsiderAgent, {
        action: "RESOLVE",
        issueId,
        resolutionNote: "Yetkisiz kapatma denemesi yapılıyor.",
        afterPhotos: [{ filename: "a.jpg", buffer: await makeJpeg() }],
      }),
    ).rejects.toMatchObject({ code: "NOT_TEAM_MEMBER" });
  });

  it("atanmamış iş saha ekibince başlatılamaz", async () => {
    await expect(assignAndResolveWorkOrder(env.ctx, fx.agent, { action: "START", issueId })).rejects.toMatchObject({
      code: "INVALID_TRANSITION",
    });
  });

  it("birim yöneticisi başka birimin ekibine atayamaz", async () => {
    await expect(
      assignAndResolveWorkOrder(env.ctx, fx.manager, { action: "ASSIGN", issueId, teamId: fx.otherTeamId }),
    ).rejects.toMatchObject({ code: "TEAM_DEPARTMENT_MISMATCH" });
  });

  it("eski sürümle yapılan değişiklik 409 VERSION_CONFLICT verir", async () => {
    const issue = await env.prisma.issue.findUniqueOrThrow({ where: { id: issueId } });
    await assignAndResolveWorkOrder(env.ctx, fx.operator, { action: "ASSIGN", issueId, teamId: fx.teamId });
    await expect(
      assignAndResolveWorkOrder(env.ctx, fx.operator, {
        action: "ASSIGN",
        issueId,
        teamId: fx.otherTeamId,
        expectedVersion: issue.version,
      }),
    ).rejects.toMatchObject({ code: "VERSION_CONFLICT" });
  });

  it("SLA süresi aşıldıktan sonra çözülen iş slaBreached olarak işaretlenir", async () => {
    await assignAndResolveWorkOrder(env.ctx, fx.operator, { action: "ASSIGN", issueId, teamId: fx.teamId });
    hoursLater(24 * 30);
    const result = await assignAndResolveWorkOrder(env.ctx, fx.agent, {
      action: "RESOLVE",
      issueId,
      resolutionNote: "Gecikmeli olarak tamamlandı.",
      afterPhotos: [{ filename: "a.jpg", buffer: await makeJpeg() }],
    });
    expect(result.issue.slaBreached).toBe(true);
  });
});
