import type { Prisma } from "../../generated/prisma/client.ts";
import {
  DetectionStatus,
  DetectionType,
  DroneStatus,
  MissionPurpose,
  MissionStatus,
  ReportChannel,
  type MobilityImpact,
} from "../../generated/prisma/enums.ts";
import { AppError, notFound } from "../../lib/errors.ts";
import { isWithinBoundingBox } from "../../lib/geo.ts";
import type { Actor, ServiceContext } from "../../lib/service-context.ts";
import { systemActor } from "../iot/system-actor.ts";
import { processImage } from "../media/image-processing.ts";
import { newImageKey } from "../media/storage.ts";
import { createStaffReport, type StaffReportResult } from "../operations/operations.service.ts";

/**
 * DRONE GÖZETİMİ
 *
 *  - Yer istasyonu, uçuştaki drone'un konumunu/pilini `telemetry` ile gönderir.
 *  - Görüntü analizi hattı (istasyonda veya bulutta çalışan nesne tespiti) her tespiti tür, güven,
 *    konum ve havadan kare ile `detections` ucuna iletir.
 *  - Tespitler "onay bekliyor" kuyruğuna düşer; operatör onaylarsa sorun kaydı (kanal DRONE)
 *    açılır, kare kanıt olarak eklenir ve istenirse ekibe atanır. DRONE_AUTO_CONFIRM_CONFIDENCE
 *    üzerindeki tespitler beklemeden kayda dönüşür (atama operatöre kalır).
 *  - Kayıt, vatandaş bildirimiyle aynı birleştirme algoritmasından geçer: aynı noktada açık
 *    kayıt varsa ona eklenir, mükerrer oluşmaz.
 */

export const DETECTION_CATEGORY: Record<DetectionType, string> = {
  SNOW_ACCUMULATION: "WEATHER.SNOW_ACCUMULATION",
  ROAD_BLOCKED_SNOW: "WEATHER.SNOW_BLOCKED",
  ICE: "WEATHER.ICE",
  ROOF_ICE: "WEATHER.ROOF_ICE",
  LITTERING: "WASTE.LITTERING",
  ILLEGAL_DUMPING: "WASTE.ILLEGAL_DUMPING",
  CONTAINER_OVERFLOW: "WASTE.CONTAINER_OVERFLOW",
  FLOOD: "WEATHER.FLOOD",
  ROAD_DAMAGE: "ROAD.POTHOLE",
  FALLEN_TREE: "WEATHER.TREE_FALL",
  TRAFFIC_CONGESTION: "ROAD.TRAFFIC_DISRUPTION",
};

export const DETECTION_LABEL: Record<DetectionType, string> = {
  SNOW_ACCUMULATION: "Yoğun kar birikimi",
  ROAD_BLOCKED_SNOW: "Kar nedeniyle kapanan yol",
  ICE: "Buzlanma",
  ROOF_ICE: "Çatıda kar / buz kütlesi",
  LITTERING: "Yol kenarına atılmış çöp",
  ILLEGAL_DUMPING: "Kaçak moloz / atık dökümü",
  CONTAINER_OVERFLOW: "Taşan konteyner",
  FLOOD: "Su baskını",
  ROAD_DAMAGE: "Yol hasarı",
  FALLEN_TREE: "Devrilen ağaç",
  TRAFFIC_CONGESTION: "Trafik sıkışıklığı",
};

const DETECTION_MOBILITY: Partial<Record<DetectionType, MobilityImpact>> = {
  ROAD_BLOCKED_SNOW: "BLOCKED",
  SNOW_ACCUMULATION: "VEHICLE_DIFFICULT",
  ICE: "PEDESTRIAN_DIFFICULT",
};

const MAX_IMAGE_BYTES = 6 * 1024 * 1024;

async function droneByCode(ctx: ServiceContext, code: string) {
  const drone = await ctx.prisma.drone.findUnique({ where: { code } });
  if (!drone) throw notFound("Drone");
  return drone;
}

// ── Yer istasyonu uçları ─────────────────────────────────────────

export async function recordTelemetry(
  ctx: ServiceContext,
  code: string,
  t: { latitude: number; longitude: number; altitudeM?: number | undefined; batteryPercent?: number | undefined; headingDeg?: number | undefined; status?: DroneStatus | undefined },
) {
  const drone = await droneByCode(ctx, code);
  const updated = await ctx.prisma.drone.update({
    where: { id: drone.id },
    data: {
      latitude: t.latitude,
      longitude: t.longitude,
      altitudeM: t.altitudeM ?? drone.altitudeM,
      batteryPercent: t.batteryPercent ?? drone.batteryPercent,
      headingDeg: t.headingDeg ?? drone.headingDeg,
      status: t.status ?? DroneStatus.IN_FLIGHT,
      lastTelemetryAt: ctx.now(),
    },
    select: { code: true, status: true, lastTelemetryAt: true },
  });
  return updated;
}

/** İstasyon sıradaki planlanmış görevi alır (görev IN_PROGRESS olur) */
export async function claimNextMission(ctx: ServiceContext, code: string) {
  const drone = await droneByCode(ctx, code);
  const running = await ctx.prisma.droneMission.findFirst({ where: { droneId: drone.id, status: MissionStatus.IN_PROGRESS } });
  if (running) return running;
  const next = await ctx.prisma.droneMission.findFirst({
    where: { droneId: drone.id, status: MissionStatus.PLANNED },
    orderBy: { createdAt: "asc" },
  });
  if (!next) return null;
  return ctx.prisma.droneMission.update({
    where: { id: next.id },
    data: { status: MissionStatus.IN_PROGRESS, startedAt: ctx.now() },
  });
}

export async function completeMission(ctx: ServiceContext, code: string, missionId: string, aborted = false) {
  const drone = await droneByCode(ctx, code);
  const mission = await ctx.prisma.droneMission.findFirst({ where: { id: missionId, droneId: drone.id } });
  if (!mission) throw notFound("Görev");
  await ctx.prisma.drone.update({ where: { id: drone.id }, data: { status: DroneStatus.CHARGING } });
  return ctx.prisma.droneMission.update({
    where: { id: mission.id },
    data: { status: aborted ? MissionStatus.ABORTED : MissionStatus.COMPLETED, endedAt: ctx.now() },
  });
}

export interface DetectionInput {
  type: DetectionType;
  confidence: number;
  latitude: number;
  longitude: number;
  altitudeM?: number | undefined;
  note?: string | undefined;
  detectedAt?: Date | undefined;
  missionId?: string | undefined;
  /** Havadan kare (JPEG/PNG/WEBP, base64) */
  imageBase64?: string | undefined;
}

export async function ingestDetections(ctx: ServiceContext, code: string, items: readonly DetectionInput[]) {
  const drone = await droneByCode(ctx, code);
  const now = ctx.now();
  const bbox = {
    minLat: ctx.config.CITY_BBOX_MIN_LAT,
    maxLat: ctx.config.CITY_BBOX_MAX_LAT,
    minLng: ctx.config.CITY_BBOX_MIN_LNG,
    maxLng: ctx.config.CITY_BBOX_MAX_LNG,
  };
  const created: Array<{ id: string; type: DetectionType; status: DetectionStatus; trackingCode: string | null }> = [];
  const rejected: Array<{ index: number; reason: string }> = [];

  for (const [index, item] of items.entries()) {
    if (!isWithinBoundingBox(item, bbox)) {
      rejected.push({ index, reason: "Konum hizmet alanı dışında" });
      continue;
    }
    let imageKey: string | null = null;
    if (item.imageBase64) {
      const buffer = Buffer.from(item.imageBase64, "base64");
      if (buffer.length > MAX_IMAGE_BYTES) {
        rejected.push({ index, reason: "Görüntü 6 MB sınırını aşıyor" });
        continue;
      }
      try {
        const image = await processImage({ filename: `drone-${index}.jpg`, buffer });
        imageKey = newImageKey(now, image.extension);
        await ctx.storage.put(imageKey, image.buffer, image.mimeType);
      } catch (error) {
        rejected.push({ index, reason: error instanceof AppError ? error.message : "Görüntü işlenemedi" });
        continue;
      }
    }
    const detection = await ctx.prisma.droneDetection.create({
      data: {
        droneId: drone.id,
        missionId: item.missionId ?? null,
        type: item.type,
        confidence: Math.min(1, Math.max(0, item.confidence)),
        latitude: item.latitude,
        longitude: item.longitude,
        altitudeM: item.altitudeM ?? null,
        note: item.note ?? null,
        imageKey,
        detectedAt: item.detectedAt ?? now,
      },
    });
    let trackingCode: string | null = null;
    let status: DetectionStatus = DetectionStatus.PENDING_REVIEW;
    if (detection.confidence >= ctx.config.DRONE_AUTO_CONFIRM_CONFIDENCE) {
      const result = await confirmDetection(ctx, await systemActor(ctx), detection.id, { auto: true });
      trackingCode = result.report.issue.trackingCode;
      status = DetectionStatus.CONFIRMED;
    }
    created.push({ id: detection.id, type: detection.type, status, trackingCode });
  }
  return { accepted: created.length, rejected, detections: created };
}

// ── Operatör onayı ────────────────────────────────────────────────

export async function confirmDetection(
  ctx: ServiceContext,
  actor: Actor,
  detectionId: string,
  options: { categoryId?: string | undefined; assignTeamId?: string | undefined; note?: string | undefined; auto?: boolean } = {},
): Promise<StaffReportResult & { detectionId: string }> {
  const d = await ctx.prisma.droneDetection.findUnique({ where: { id: detectionId }, include: { drone: { select: { code: true, name: true } } } });
  if (!d) throw notFound("Tespit");
  if (d.status !== DetectionStatus.PENDING_REVIEW) throw new AppError("CONFLICT", "Bu tespit zaten değerlendirildi.");

  const categoryId =
    options.categoryId ??
    (await ctx.prisma.category.findUnique({ where: { code: DETECTION_CATEGORY[d.type] }, select: { id: true } }))?.id;
  if (!categoryId) throw notFound("Tespit türüne karşılık gelen kategori");

  const photos = d.imageKey ? [{ filename: `${d.drone.code}.webp`, buffer: await ctx.storage.get(d.imageKey) }] : [];
  const description = [
    `Drone tespiti (${d.drone.code} · ${d.drone.name}): ${DETECTION_LABEL[d.type]}, güven %${Math.round(d.confidence * 100)}`,
    d.altitudeM ? `irtifa ${Math.round(d.altitudeM)} m` : null,
    d.note,
    options.note,
  ]
    .filter(Boolean)
    .join(" · ");

  const result = await createStaffReport(ctx, actor, {
    categoryId,
    latitude: d.latitude,
    longitude: d.longitude,
    description,
    mobilityImpact: DETECTION_MOBILITY[d.type],
    citizenUrgency: d.confidence >= 0.85 ? 3 : 2,
    channel: ReportChannel.DRONE,
    assignTeamId: options.assignTeamId,
    photos,
  });
  await ctx.prisma.droneDetection.update({
    where: { id: d.id },
    data: {
      status: DetectionStatus.CONFIRMED,
      issueId: result.report.issue.id,
      reviewedById: options.auto ? null : actor.id,
      reviewedAt: ctx.now(),
      autoConfirmed: options.auto ?? false,
    },
  });
  return { ...result, detectionId: d.id };
}

export async function dismissDetection(ctx: ServiceContext, actor: Actor, detectionId: string, reason?: string) {
  const d = await ctx.prisma.droneDetection.findUnique({ where: { id: detectionId } });
  if (!d) throw notFound("Tespit");
  if (d.status !== DetectionStatus.PENDING_REVIEW) throw new AppError("CONFLICT", "Bu tespit zaten değerlendirildi.");
  return ctx.prisma.droneDetection.update({
    where: { id: d.id },
    data: {
      status: DetectionStatus.DISMISSED,
      reviewedById: actor.id,
      reviewedAt: ctx.now(),
      note: reason ? `${d.note ? `${d.note} · ` : ""}Reddedildi: ${reason}` : d.note,
    },
    select: { id: true, status: true },
  });
}

// ── Sorgular ──────────────────────────────────────────────────────

export async function listDrones(ctx: ServiceContext) {
  const now = ctx.now();
  const drones = await ctx.prisma.drone.findMany({
    orderBy: { code: "asc" },
    include: {
      department: { select: { name: true } },
      missions: { where: { status: { in: [MissionStatus.IN_PROGRESS, MissionStatus.PLANNED] } }, orderBy: { createdAt: "asc" } },
      _count: { select: { detections: { where: { status: DetectionStatus.PENDING_REVIEW } } } },
    },
  });
  return drones.map((d) => {
    const stale = !d.lastTelemetryAt || now.getTime() - d.lastTelemetryAt.getTime() > 10 * 60_000;
    return {
      id: d.id,
      code: d.code,
      name: d.name,
      model: d.model,
      department: d.department?.name ?? null,
      status: d.status === DroneStatus.IN_FLIGHT && stale ? DroneStatus.OFFLINE : d.status,
      batteryPercent: d.batteryPercent,
      position: d.latitude !== null && d.longitude !== null ? { latitude: d.latitude, longitude: d.longitude, altitudeM: d.altitudeM } : null,
      headingDeg: d.headingDeg,
      base: { latitude: d.baseLatitude, longitude: d.baseLongitude },
      lastTelemetryAt: d.lastTelemetryAt?.toISOString() ?? null,
      activeMission: d.missions.find((m) => m.status === MissionStatus.IN_PROGRESS) ?? null,
      plannedMissions: d.missions.filter((m) => m.status === MissionStatus.PLANNED).length,
      pendingDetections: d._count.detections,
    };
  });
}

export async function listDetections(ctx: ServiceContext, status: DetectionStatus | "ALL", limit: number) {
  const rows = await ctx.prisma.droneDetection.findMany({
    where: status === "ALL" ? {} : { status },
    orderBy: [{ detectedAt: "desc" }],
    take: limit,
    include: {
      drone: { select: { code: true, name: true } },
      mission: { select: { name: true } },
      issue: { select: { id: true, trackingCode: true, status: true, assignedTeam: { select: { name: true } } } },
      reviewedBy: { select: { fullName: true } },
    },
  });
  return rows.map((d) => ({
    id: d.id,
    type: d.type,
    typeLabel: DETECTION_LABEL[d.type],
    categoryCode: DETECTION_CATEGORY[d.type],
    confidence: d.confidence,
    latitude: d.latitude,
    longitude: d.longitude,
    altitudeM: d.altitudeM,
    note: d.note,
    imageUrl: d.imageKey ? ctx.storage.publicUrl(d.imageKey) : null,
    status: d.status,
    autoConfirmed: d.autoConfirmed,
    detectedAt: d.detectedAt.toISOString(),
    drone: d.drone,
    mission: d.mission?.name ?? null,
    issue: d.issue,
    reviewedBy: d.reviewedBy?.fullName ?? null,
  }));
}

export async function listMissions(ctx: ServiceContext, limit = 30) {
  return ctx.prisma.droneMission.findMany({
    orderBy: { createdAt: "desc" },
    take: limit,
    include: { drone: { select: { code: true, name: true } }, _count: { select: { detections: true } } },
  });
}

export async function planMission(
  ctx: ServiceContext,
  actor: Actor,
  input: { droneId: string; name: string; purpose: MissionPurpose; waypoints: Array<{ latitude: number; longitude: number; altitudeM?: number | undefined }> },
) {
  const drone = await ctx.prisma.drone.findUnique({ where: { id: input.droneId } });
  if (!drone) throw notFound("Drone");
  if (drone.status === DroneStatus.MAINTENANCE) throw new AppError("CONFLICT", "Drone bakımda, görev planlanamaz.");
  const bbox = {
    minLat: ctx.config.CITY_BBOX_MIN_LAT,
    maxLat: ctx.config.CITY_BBOX_MAX_LAT,
    minLng: ctx.config.CITY_BBOX_MIN_LNG,
    maxLng: ctx.config.CITY_BBOX_MAX_LNG,
  };
  if (input.waypoints.some((w) => !isWithinBoundingBox(w, bbox))) {
    throw new AppError("OUT_OF_SERVICE_AREA", "Rota noktalarından biri hizmet alanı dışında.");
  }
  return ctx.prisma.droneMission.create({
    data: {
      droneId: drone.id,
      name: input.name,
      purpose: input.purpose,
      waypoints: input.waypoints.map((w) => ({ latitude: w.latitude, longitude: w.longitude, altitudeM: w.altitudeM ?? 80 })) as Prisma.InputJsonValue,
      createdById: actor.id,
    },
  });
}
