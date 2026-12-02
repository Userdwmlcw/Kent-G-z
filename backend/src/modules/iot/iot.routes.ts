import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { DetectionType, DroneStatus } from "../../generated/prisma/enums.ts";
import { ok } from "../../lib/api-response.ts";
import type { ServiceContext } from "../../lib/service-context.ts";
import { claimNextMission, completeMission, ingestDetections, recordTelemetry } from "../drones/drone.service.ts";
import { ingestReadings } from "../waste/waste.service.ts";
import { requireDeviceKey } from "./device-auth.ts";

const readingsSchema = z.object({
  readings: z
    .array(
      z.object({
        sensorId: z.string().trim().min(1).max(64),
        fillPercent: z.number().min(0).max(120),
        temperatureC: z.number().min(-60).max(150).optional(),
        batteryPercent: z.number().int().min(0).max(100).optional(),
        recordedAt: z.coerce.date().optional(),
      }),
    )
    .min(1)
    .max(500),
});

const coords = { latitude: z.number().min(-90).max(90), longitude: z.number().min(-180).max(180) };

const telemetrySchema = z.object({
  ...coords,
  altitudeM: z.number().min(-50).max(1000).optional(),
  batteryPercent: z.number().int().min(0).max(100).optional(),
  headingDeg: z.number().int().min(0).max(359).optional(),
  status: z.enum(DroneStatus).optional(),
});

const detectionsSchema = z.object({
  missionId: z.uuid().optional(),
  detections: z
    .array(
      z.object({
        type: z.enum(DetectionType),
        confidence: z.number().min(0).max(1),
        ...coords,
        altitudeM: z.number().min(0).max(1000).optional(),
        note: z.string().trim().max(500).optional(),
        detectedAt: z.coerce.date().optional(),
        imageBase64: z.string().max(9_000_000).optional(),
      }),
    )
    .min(1)
    .max(20),
});

const codeParam = z.object({ code: z.string().trim().min(1).max(32) });

/**
 * Makine uçları — kullanıcı oturumu yerine X-Device-Key ile.
 *   /iot/containers/readings   → konteyner sensör ağ geçidi (IOT_SENSOR_KEY)
 *   /iot/drones/:code/...      → drone yer istasyonu / görüntü analizi hattı (DRONE_STATION_KEY)
 */
export async function iotRoutes(app: FastifyInstance, ctx: ServiceContext): Promise<void> {
  const sensorGuard = requireDeviceKey(() => ctx.config.IOT_SENSOR_KEY);
  const droneGuard = requireDeviceKey(() => ctx.config.DRONE_STATION_KEY);

  app.post(
    "/iot/containers/readings",
    { preHandler: [sensorGuard], config: { rateLimit: { max: 120, timeWindow: "1 minute" } } },
    async (request) => ok(await ingestReadings(ctx, readingsSchema.parse(request.body).readings)),
  );

  app.post("/iot/drones/:code/telemetry", { preHandler: [droneGuard], config: { rateLimit: { max: 600, timeWindow: "1 minute" } } }, async (request) => {
    const { code } = codeParam.parse(request.params);
    return ok(await recordTelemetry(ctx, code, telemetrySchema.parse(request.body)));
  });

  app.get("/iot/drones/:code/mission", { preHandler: [droneGuard] }, async (request) => {
    const { code } = codeParam.parse(request.params);
    return ok({ mission: await claimNextMission(ctx, code) });
  });

  app.post("/iot/drones/:code/missions/:missionId/complete", { preHandler: [droneGuard] }, async (request) => {
    const { code, missionId } = codeParam.extend({ missionId: z.uuid() }).parse(request.params);
    const { aborted } = z.object({ aborted: z.boolean().default(false) }).parse(request.body ?? {});
    return ok(await completeMission(ctx, code, missionId, aborted));
  });

  app.post(
    "/iot/drones/:code/detections",
    { preHandler: [droneGuard], bodyLimit: 30 * 1024 * 1024, config: { rateLimit: { max: 120, timeWindow: "1 minute" } } },
    async (request, reply) => {
      const { code } = codeParam.parse(request.params);
      const body = detectionsSchema.parse(request.body);
      void reply.status(201);
      return ok(await ingestDetections(ctx, code, body.detections.map((d) => ({ ...d, missionId: body.missionId }))));
    },
  );
}
