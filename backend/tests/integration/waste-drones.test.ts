import type { FastifyInstance } from "fastify";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { buildApp } from "../../src/app.ts";
import { CategoryGroup, UserRole } from "../../src/generated/prisma/enums.ts";
import { destinationPoint } from "../../src/lib/geo.ts";
import { confirmDetection, dismissDetection, ingestDetections } from "../../src/modules/drones/drone.service.ts";
import { createOrMergeReport } from "../../src/modules/reports/report.service.ts";
import { ingestReadings, registerWasteAutomation } from "../../src/modules/waste/waste.service.ts";
import { assignAndResolveWorkOrder } from "../../src/modules/work-orders/work-order.service.ts";
import { BASE_POINT, createTestEnv, makeJpeg, must, resetDatabase, seedFixtures, type Fixtures, type TestEnv } from "./helpers.ts";

let env: TestEnv;
let fx: Fixtures;
let teamId: string;
let agentId: string;
let containerId: string;
let stopAutomation: () => void;

const HOUR = 3_600_000;

beforeAll(async () => {
  env = await createTestEnv();
});
afterAll(async () => {
  await env.close();
});

beforeEach(async () => {
  stopAutomation?.();
  await resetDatabase(env.prisma);
  fx = await seedFixtures(env.prisma);
  const temizlik = await env.prisma.department.create({ data: { code: "TEMIZLIK", name: "Temizlik İşleri" } });
  for (const [code, name, weight] of [
    ["WASTE.CONTAINER_FULL", "Dolu konteyner (sensör)", 5],
    ["WASTE.LITTERING", "Konteyner dışına atılmış çöp", 4],
  ] as const) {
    await env.prisma.category.create({
      data: { code, group: CategoryGroup.WASTE, nameTr: name, nameEn: name, defaultDepartmentId: temizlik.id, baseWeight: weight, dedupRadiusM: 15 },
    });
  }
  const team = await env.prisma.team.create({
    data: { departmentId: temizlik.id, name: "Çöp Toplama — Merkez", baseLatitude: 39.93, baseLongitude: 41.25 },
  });
  teamId = team.id;
  const agent = await env.prisma.user.create({
    data: {
      email: `copcu-${Date.now()}@test.local`,
      passwordHash: "unused",
      fullName: "Çöp Ekibi",
      role: UserRole.FIELD_AGENT,
      departmentId: temizlik.id,
      emailVerifiedAt: new Date(),
      kvkkConsentAt: new Date(),
    },
  });
  agentId = agent.id;
  await env.prisma.teamMember.create({ data: { teamId: team.id, userId: agent.id } });
  const container = await env.prisma.wasteContainer.create({
    data: { code: "K-001", sensorId: "SNS-1", latitude: BASE_POINT.latitude, longitude: BASE_POINT.longitude },
  });
  containerId = container.id;
  const near = destinationPoint(BASE_POINT, 90, 120);
  await env.prisma.wasteContainer.create({
    data: { code: "K-002", sensorId: "SNS-2", latitude: near.latitude, longitude: near.longitude, fillPercent: 74, lastReadingAt: env.clock.now },
  });
  await env.prisma.drone.create({ data: { code: "DRN-T", name: "Test Drone", baseLatitude: 39.93, baseLongitude: 41.26 } });
  stopAutomation = registerWasteAutomation(env.ctx, () => {});
});

const reading = (fill: number, hoursAgo: number, sensorId = "SNS-1") => ({
  sensorId,
  fillPercent: fill,
  recordedAt: new Date(env.clock.now.getTime() - hoursAgo * HOUR),
});

describe("akıllı konteyner", () => {
  it("eşik altında görev açmaz, hız ve tahmini dolma zamanını hesaplar", async () => {
    const r = await ingestReadings(env.ctx, [reading(20, 4), reading(30, 3), reading(40, 2), reading(50, 1)]);
    expect(r.accepted).toBe(4);
    expect(r.tasksOpened).toHaveLength(0);
    const c = await env.prisma.wasteContainer.findUniqueOrThrow({ where: { id: containerId } });
    expect(c.fillPercent).toBe(50);
    expect(c.fillRatePerHour).toBeCloseTo(10);
    expect(c.predictedFullAt).not.toBeNull();
  });

  it("dolunca görev açar, en uygun ekibe atar ve yakındaki konteyneri aynı tura önerir", async () => {
    const r = await ingestReadings(env.ctx, [reading(60, 3), reading(75, 2), reading(91, 0)]);
    expect(r.tasksOpened).toHaveLength(1);
    expect(r.tasksOpened[0]?.team).toBe("Çöp Toplama — Merkez");
    const c = await env.prisma.wasteContainer.findUniqueOrThrow({ where: { id: containerId }, include: { activeIssue: true } });
    expect(c.activeIssue?.status).toBe("ASSIGNED");
    expect(c.activeIssue?.originChannel).toBe("IOT_SENSOR");
    expect(c.activeIssue?.description).toContain("K-002 (%74");

    // Aynı konteynerden gelen yeni okuma ikinci görev açmaz
    const again = await ingestReadings(env.ctx, [reading(95, -0.01)]);
    expect(again.tasksOpened).toHaveLength(0);
  });

  it("taşmadan önce önleyici görev: %70 üstü ve 3 saat içinde dolacak", async () => {
    const r = await ingestReadings(env.ctx, [reading(45, 3), reading(57, 2), reading(66, 1), reading(76, 0)]);
    expect(r.tasksOpened).toHaveLength(1);
    expect(r.tasksOpened[0]?.reason).toContain("önleyici");
  });

  it("ekip görevi kapatınca konteyner boşaltılmış olur", async () => {
    await ingestReadings(env.ctx, [reading(80, 2), reading(92, 0)]);
    const c = await env.prisma.wasteContainer.findUniqueOrThrow({ where: { id: containerId } });
    await assignAndResolveWorkOrder(env.ctx, { id: agentId, role: UserRole.FIELD_AGENT, departmentId: null }, {
      action: "RESOLVE",
      issueId: must(c.activeIssueId),
      resolutionNote: "Konteyner boşaltıldı ve çevresi temizlendi.",
      afterPhotos: [{ filename: "a.jpg", buffer: await makeJpeg() }],
    });
    await new Promise((r) => setTimeout(r, 200)); // olay aboneliği asenkron
    const after = await env.prisma.wasteContainer.findUniqueOrThrow({ where: { id: containerId } });
    expect(after.activeIssueId).toBeNull();
    expect(after.fillPercent).toBe(5);
    expect(after.lastEmptiedAt).not.toBeNull();
  });

  it("dolu konteyner yanında çöp bildirilince hemen toplama açılır", async () => {
    await env.prisma.wasteContainer.update({ where: { id: containerId }, data: { fillPercent: 78, lastReadingAt: env.clock.now } });
    const litter = await env.prisma.category.findUniqueOrThrow({ where: { code: "WASTE.LITTERING" } });
    await createOrMergeReport(env.ctx, must(fx.citizens[0]), {
      categoryId: litter.id,
      ...destinationPoint(BASE_POINT, 0, 20),
      description: "Konteyner dolu, poşetler yol kenarına atılmış",
    });
    await new Promise((r) => setTimeout(r, 400));
    const c = await env.prisma.wasteContainer.findUniqueOrThrow({ where: { id: containerId }, include: { activeIssue: true } });
    expect(c.activeIssue?.description).toContain("konteyner dışı çöp");
  });

  it("bilinmeyen sensör ve yinelenen okuma ayrı raporlanır", async () => {
    const r = await ingestReadings(env.ctx, [reading(10, 1), reading(10, 1), reading(10, 1, "SNS-YOK")]);
    expect(r.accepted).toBe(1);
    expect(r.duplicates).toBe(1);
    expect(r.unknownSensors).toEqual(["SNS-YOK"]);
  });
});

describe("drone gözetimi", () => {
  it("tespit görüntüyle alınır, onay kuyruğuna düşer; onaylanınca DRONE kanallı kayıt açılır", async () => {
    const image = (await makeJpeg("#eeeeee")).toString("base64");
    const r = await ingestDetections(env.ctx, "DRN-T", [
      { type: "LITTERING", confidence: 0.8, ...BASE_POINT, imageBase64: image },
      { type: "LITTERING", confidence: 0.8, latitude: 41.0, longitude: 29.0 },
    ]);
    expect(r.accepted).toBe(1);
    expect(r.rejected[0]?.reason).toContain("hizmet alanı");
    const det = await env.prisma.droneDetection.findFirstOrThrow();
    expect(det.status).toBe("PENDING_REVIEW");
    expect(det.imageKey).toMatch(/\.webp$/);

    const confirmed = await confirmDetection(env.ctx, fx.operator, det.id, { assignTeamId: teamId });
    expect(confirmed.assignment?.issue.status).toBe("ASSIGNED");
    const issue = await env.prisma.issue.findUniqueOrThrow({ where: { id: confirmed.report.issue.id }, include: { attachments: true } });
    expect(issue.originChannel).toBe("DRONE");
    expect(issue.attachments).toHaveLength(1);
    await expect(confirmDetection(env.ctx, fx.operator, det.id)).rejects.toMatchObject({ code: "CONFLICT" });
  });

  it("yüksek güvenli tespit beklemeden kayda dönüşür; düşük güvenli reddedilebilir", async () => {
    const r = await ingestDetections(env.ctx, "DRN-T", [
      { type: "SNOW_ACCUMULATION", confidence: 0.97, ...BASE_POINT },
      { type: "FALLEN_TREE", confidence: 0.4, ...destinationPoint(BASE_POINT, 0, 500) },
    ]);
    expect(r.detections[0]?.status).toBe("CONFIRMED");
    expect(r.detections[0]?.trackingCode).toMatch(/^KG-/);
    const dismissed = await dismissDetection(env.ctx, fx.operator, must(r.detections[1]).id, "Gölge");
    expect(dismissed.status).toBe("DISMISSED");
  });
});

describe("cihaz uçları (HTTP)", () => {
  let app: FastifyInstance;
  beforeEach(async () => {
    app = await buildApp({ config: env.ctx.config, ctx: env.ctx, logger: false });
  });

  it("inceleme bekleyen drone görüntüsü personele sunulur, vatandaşa sunulmaz", async () => {
    const image = (await makeJpeg("#dddddd")).toString("base64");
    await ingestDetections(env.ctx, "DRN-T", [{ type: "ROAD_DAMAGE", confidence: 0.7, ...BASE_POINT, imageBase64: image }]);
    const det = await env.prisma.droneDetection.findFirstOrThrow();
    const url = `/api/v1/media/${must(det.imageKey)}`;
    const staff = app.jwt.sign({ sub: fx.operator.id, role: fx.operator.role, dept: null });
    const citizen = must(fx.citizens[0]);
    const citizenToken = app.jwt.sign({ sub: citizen.id, role: citizen.role, dept: null });

    const ok = await app.inject({ method: "GET", url, headers: { authorization: `Bearer ${staff}` } });
    expect(ok.statusCode).toBe(200);
    expect(ok.headers["content-type"]).toBe("image/webp");
    const denied = await app.inject({ method: "GET", url, headers: { authorization: `Bearer ${citizenToken}` } });
    expect(denied.statusCode).toBe(404);
  });

  it("yanlış cihaz anahtarı reddedilir, doğru anahtarla okuma kabul edilir", async () => {
    const bad = await app.inject({
      method: "POST",
      url: "/api/v1/iot/containers/readings",
      headers: { "x-device-key": "yanlis-anahtar-yanlis-anahtar" },
      payload: { readings: [{ sensorId: "SNS-1", fillPercent: 40 }] },
    });
    expect(bad.statusCode).toBe(401);
    const good = await app.inject({
      method: "POST",
      url: "/api/v1/iot/containers/readings",
      headers: { "x-device-key": env.ctx.config.IOT_SENSOR_KEY },
      payload: { readings: [{ sensorId: "SNS-1", fillPercent: 40 }] },
    });
    expect(good.statusCode).toBe(200);
    expect(good.json().data.accepted).toBe(1);

    const tele = await app.inject({
      method: "POST",
      url: "/api/v1/iot/drones/DRN-T/telemetry",
      headers: { "x-device-key": env.ctx.config.DRONE_STATION_KEY },
      payload: { latitude: 39.9, longitude: 41.27, altitudeM: 80, batteryPercent: 70 },
    });
    expect(tele.statusCode).toBe(200);
    expect(tele.json().data.status).toBe("IN_FLIGHT");
    // Sensör anahtarı drone ucunda geçmez
    const cross = await app.inject({
      method: "POST",
      url: "/api/v1/iot/drones/DRN-T/telemetry",
      headers: { "x-device-key": env.ctx.config.IOT_SENSOR_KEY },
      payload: { latitude: 39.9, longitude: 41.27 },
    });
    expect(cross.statusCode).toBe(401);
    await app.close();
  });
});
