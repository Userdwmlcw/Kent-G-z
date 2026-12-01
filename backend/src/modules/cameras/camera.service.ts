import { Prisma } from "../../generated/prisma/client.ts";
import type { CameraCondition } from "../../generated/prisma/enums.ts";
import { notFound } from "../../lib/errors.ts";
import type { Actor, ServiceContext } from "../../lib/service-context.ts";
import { OPEN_STATUSES } from "../issues/issue-status.ts";
import { geoReference, lifecycleOf, urgencyOf } from "../issues/issue-presenter.ts";

/** Kamera görüş alanı yaklaşık yarıçapı — "yakındaki açık işler" bu mesafeyle bulunur */
export const CAMERA_VIEW_RADIUS_M = 300;

const statusList = Prisma.join(OPEN_STATUSES.map((s) => Prisma.sql`${s}::"IssueStatus"`));

const cameraSelect = {
  id: true,
  code: true,
  name: true,
  latitude: true,
  longitude: true,
  headingDeg: true,
  streamType: true,
  streamUrl: true,
  simulationProfile: true,
  status: true,
  lastCondition: true,
  lastConditionAt: true,
  neighbourhood: { select: { name: true } },
  department: { select: { id: true, name: true } },
  observations: {
    orderBy: { createdAt: "desc" },
    take: 1,
    select: { createdAt: true, condition: true, note: true, observer: { select: { fullName: true } } },
  },
} satisfies Prisma.CameraSelect;

type CameraRow = Prisma.CameraGetPayload<{ select: typeof cameraSelect }>;

function present(row: CameraRow, nearbyOpenIssues: number) {
  const last = row.observations[0];
  return {
    id: row.id,
    code: row.code,
    name: row.name,
    latitude: row.latitude,
    longitude: row.longitude,
    headingDeg: row.headingDeg,
    streamType: row.streamType,
    streamUrl: row.streamUrl,
    simulationProfile: row.simulationProfile,
    status: row.status,
    neighbourhood: row.neighbourhood?.name ?? null,
    department: row.department,
    lastCondition: row.lastCondition,
    lastConditionAt: row.lastConditionAt?.toISOString() ?? null,
    lastObservation: last
      ? { at: last.createdAt.toISOString(), condition: last.condition, note: last.note, observer: last.observer.fullName }
      : null,
    nearbyOpenIssues,
    geo: geoReference(row.latitude, row.longitude),
  };
}

export type CameraSummary = ReturnType<typeof present>;

async function nearbyCounts(ctx: ServiceContext, ids: string[]): Promise<Map<string, number>> {
  if (ids.length === 0) return new Map();
  const rows = await ctx.prisma.$queryRaw<Array<{ id: string; n: number }>>`
    SELECT c.id, COUNT(i.id)::int AS n
    FROM cameras c
    LEFT JOIN issues i
      ON i.merged_into_id IS NULL
     AND i.status IN (${statusList})
     AND ST_DWithin(i.location, ST_SetSRID(ST_MakePoint(c.longitude, c.latitude), 4326)::geography, ${CAMERA_VIEW_RADIUS_M}::float8)
    WHERE c.id IN (${Prisma.join(ids.map((id) => Prisma.sql`${id}::uuid`))})
    GROUP BY c.id`;
  return new Map(rows.map((r) => [r.id, r.n]));
}

export async function listCameras(ctx: ServiceContext): Promise<CameraSummary[]> {
  const rows = await ctx.prisma.camera.findMany({
    where: { isActive: true },
    orderBy: [{ code: "asc" }],
    select: cameraSelect,
  });
  const counts = await nearbyCounts(
    ctx,
    rows.map((r) => r.id),
  );
  return rows.map((r) => present(r, counts.get(r.id) ?? 0));
}

export async function getCamera(ctx: ServiceContext, id: string) {
  const row = await ctx.prisma.camera.findUnique({ where: { id }, select: cameraSelect });
  if (!row) throw notFound("Kamera");
  const [observations, nearby] = await Promise.all([
    ctx.prisma.cameraObservation.findMany({
      where: { cameraId: id },
      orderBy: { createdAt: "desc" },
      take: 20,
      select: { id: true, condition: true, note: true, issueId: true, createdAt: true, observer: { select: { fullName: true } } },
    }),
    ctx.prisma.$queryRaw<
      Array<{
        id: string;
        tracking_code: string;
        title: string;
        status: string;
        priority: string;
        recurrence_index: number;
        latitude: number;
        longitude: number;
        distance_m: number;
      }>
    >`
      SELECT i.id, i.tracking_code, i.title, i.status, i.priority, i.recurrence_index, i.latitude, i.longitude,
             ST_Distance(i.location, ST_SetSRID(ST_MakePoint(${row.longitude}::float8, ${row.latitude}::float8), 4326)::geography)::float8 AS distance_m
      FROM issues i
      WHERE i.merged_into_id IS NULL
        AND i.status IN (${statusList})
        AND ST_DWithin(i.location, ST_SetSRID(ST_MakePoint(${row.longitude}::float8, ${row.latitude}::float8), 4326)::geography, ${CAMERA_VIEW_RADIUS_M}::float8)
      ORDER BY distance_m
      LIMIT 10`,
  ]);
  return {
    ...present(row, nearby.length),
    observations: observations.map((o) => ({
      id: o.id,
      condition: o.condition,
      note: o.note,
      issueId: o.issueId,
      at: o.createdAt.toISOString(),
      observer: o.observer.fullName,
    })),
    nearbyIssues: nearby.map((i) => ({
      id: i.id,
      trackingCode: i.tracking_code,
      title: i.title,
      status: i.status,
      urgency: urgencyOf(i.priority as never, i.status as never),
      lifecycle: lifecycleOf(i.status as never, i.recurrence_index),
      distanceM: Math.round(i.distance_m),
    })),
  };
}

/** Kamera başındaki personelin gözlemi — kameranın son durumunu günceller (değişkenlik izleme) */
export async function addObservation(
  ctx: ServiceContext,
  actor: Actor,
  cameraId: string,
  input: { condition: CameraCondition; note?: string | undefined; issueId?: string | undefined },
) {
  const camera = await ctx.prisma.camera.findUnique({ where: { id: cameraId }, select: { id: true } });
  if (!camera) throw notFound("Kamera");
  const now = ctx.now();
  const [observation] = await ctx.prisma.$transaction([
    ctx.prisma.cameraObservation.create({
      data: {
        cameraId,
        observerId: actor.id,
        condition: input.condition,
        note: input.note ?? null,
        issueId: input.issueId ?? null,
        createdAt: now,
      },
    }),
    ctx.prisma.camera.update({ where: { id: cameraId }, data: { lastCondition: input.condition, lastConditionAt: now } }),
  ]);
  return { id: observation.id, condition: observation.condition, at: observation.createdAt.toISOString() };
}
