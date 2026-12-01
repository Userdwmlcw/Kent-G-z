import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { NotificationType, TeamDutyStatus } from "../../src/generated/prisma/enums.ts";
import { destinationPoint } from "../../src/lib/geo.ts";
import { setDutyStatus, suggestTeams, updateFieldLocation } from "../../src/modules/dispatch/dispatch.service.ts";
import { createOrMergeReport } from "../../src/modules/reports/report.service.ts";
import { assignAndResolveWorkOrder } from "../../src/modules/work-orders/work-order.service.ts";
import { BASE_POINT, createTestEnv, makeJpeg, must, resetDatabase, seedFixtures, type Fixtures, type TestEnv } from "./helpers.ts";

let env: TestEnv;
let fx: Fixtures;
let secondTeamId: string;

beforeAll(async () => {
  env = await createTestEnv();
});
afterAll(async () => {
  await env.close();
});
beforeEach(async () => {
  await resetDatabase(env.prisma);
  fx = await seedFixtures(env.prisma);
  // Şantiye soruna ~4 km uzakta
  const depot = destinationPoint(BASE_POINT, 0, 4000);
  await env.prisma.team.update({
    where: { id: fx.teamId },
    data: { baseLatitude: depot.latitude, baseLongitude: depot.longitude },
  });
  const second = await env.prisma.team.create({
    data: { departmentId: fx.departmentId, name: "Asfalt Ekibi 2", baseLatitude: depot.latitude, baseLongitude: depot.longitude },
  });
  secondTeamId = second.id;
});

describe("saha öncelikli yönlendirme", () => {
  it("sahadaki yakın ekibi merkezdeki ekibin önüne koyar ve tasarrufu hesaplar", async () => {
    await updateFieldLocation(env.ctx, fx.agent, { ...destinationPoint(BASE_POINT, 90, 600), accuracyM: 10 });
    const created = await createOrMergeReport(env.ctx, must(fx.citizens[0]), { categoryId: fx.potholeCategoryId, ...BASE_POINT });

    const result = await suggestTeams(env.ctx, fx.operator, created.issue.id);
    const [first, second] = result.suggestions;
    expect(first?.team.id).toBe(fx.teamId);
    expect(first?.recommended).toBe(true);
    expect(first?.source).toBe("FIELD");
    expect(first?.distanceKm).toBeCloseTo(0.6 * env.ctx.config.DISPATCH_ROAD_FACTOR, 1);
    expect(first?.savings?.km).toBeGreaterThan(4);
    expect(first?.savings?.costTry).toBeGreaterThan(0);
    expect(second?.team.id).toBe(secondTeamId);
    expect(second?.source).toBe("BASE");
  });

  it("yakındaki sahadaki ekibe yeni sorun anında bildirilir", async () => {
    await updateFieldLocation(env.ctx, fx.agent, destinationPoint(BASE_POINT, 180, 800));
    const created = await createOrMergeReport(env.ctx, must(fx.citizens[0]), { categoryId: fx.potholeCategoryId, ...BASE_POINT });

    expect(created.nearbyFieldStaffNotified).toBe(1);
    const note = await env.prisma.notification.findFirstOrThrow({
      where: { userId: fx.agent.id, type: NotificationType.NEARBY_ISSUE },
    });
    expect(note.body).toContain(created.issue.trackingCode);
    expect(note.payload).toMatchObject({ directionsUrl: expect.stringContaining("google.com/maps/dir") });
  });

  it("konumu bayatlamış veya vardiya dışı ekip sahada sayılmaz", async () => {
    await updateFieldLocation(env.ctx, fx.agent, destinationPoint(BASE_POINT, 90, 500));
    env.clock.now = new Date(env.clock.now.getTime() + 2 * 3_600_000);
    const created = await createOrMergeReport(env.ctx, must(fx.citizens[0]), { categoryId: fx.potholeCategoryId, ...BASE_POINT });
    expect(created.nearbyFieldStaffNotified).toBe(0);
    const result = await suggestTeams(env.ctx, fx.operator, created.issue.id);
    expect(result.suggestions.every((s) => !s.isInField)).toBe(true);

    await updateFieldLocation(env.ctx, fx.agent, destinationPoint(BASE_POINT, 90, 500));
    await setDutyStatus(env.ctx, fx.agent, TeamDutyStatus.OFF_DUTY);
    const again = await suggestTeams(env.ctx, fx.operator, created.issue.id);
    expect(again.suggestions.find((s) => s.team.id === fx.teamId)?.isInField).toBe(false);
  });

  it("işe başlayınca ekip ON_TASK, çözünce AVAILABLE olur", async () => {
    await updateFieldLocation(env.ctx, fx.agent, BASE_POINT);
    const created = await createOrMergeReport(env.ctx, must(fx.citizens[0]), { categoryId: fx.potholeCategoryId, ...BASE_POINT });
    await assignAndResolveWorkOrder(env.ctx, fx.operator, { action: "ASSIGN", issueId: created.issue.id, teamId: fx.teamId });
    await assignAndResolveWorkOrder(env.ctx, fx.agent, { action: "START", issueId: created.issue.id });
    expect((await env.prisma.team.findUniqueOrThrow({ where: { id: fx.teamId } })).dutyStatus).toBe(TeamDutyStatus.ON_TASK);
    await assignAndResolveWorkOrder(env.ctx, fx.agent, {
      action: "RESOLVE",
      issueId: created.issue.id,
      resolutionNote: "Yama yapıldı ve alan temizlendi.",
      afterPhotos: [{ filename: "a.jpg", buffer: await makeJpeg() }],
    });
    expect((await env.prisma.team.findUniqueOrThrow({ where: { id: fx.teamId } })).dutyStatus).toBe(TeamDutyStatus.AVAILABLE);
  });

  it("atama bildirimi ekibe koordinat ve yol tarifi bağlantısı taşır", async () => {
    const created = await createOrMergeReport(env.ctx, must(fx.citizens[0]), { categoryId: fx.potholeCategoryId, ...BASE_POINT });
    await assignAndResolveWorkOrder(env.ctx, fx.operator, { action: "ASSIGN", issueId: created.issue.id, teamId: fx.teamId });
    const note = await env.prisma.notification.findFirstOrThrow({
      where: { userId: fx.agent.id, type: NotificationType.ISSUE_ASSIGNED },
    });
    expect(note.body).toContain("39.905800, 41.274500");
    expect(note.body).toMatch(/39°54'\d{2}\.\d"N/);
  });

  it("ekibi olmayan kullanıcı konum gönderemez", async () => {
    await expect(updateFieldLocation(env.ctx, fx.operator, BASE_POINT)).rejects.toMatchObject({ code: "FORBIDDEN" });
  });
});
