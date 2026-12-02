import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { DetectionStatus, MissionPurpose, UserRole } from "../../generated/prisma/enums.ts";
import { ok } from "../../lib/api-response.ts";
import type { ServiceContext } from "../../lib/service-context.ts";
import { requireRoles } from "../../plugins/auth.ts";
import { confirmDetection, dismissDetection, listDetections, listDrones, listMissions, planMission } from "./drone.service.ts";

const VIEWERS = [UserRole.OPERATOR, UserRole.DEPT_MANAGER, UserRole.ANALYST, UserRole.ADMIN] as const;
const DISPATCHERS = [UserRole.OPERATOR, UserRole.DEPT_MANAGER, UserRole.ADMIN] as const;

export async function droneRoutes(app: FastifyInstance, ctx: ServiceContext): Promise<void> {
  app.get("/drones", { preHandler: [app.authenticate, requireRoles(...VIEWERS)] }, async () => ok({ items: await listDrones(ctx) }));

  app.get("/drones/detections", { preHandler: [app.authenticate, requireRoles(...VIEWERS)] }, async (request) => {
    const q = z
      .object({
        status: z.union([z.enum(DetectionStatus), z.literal("ALL")]).default("PENDING_REVIEW"),
        limit: z.coerce.number().int().min(1).max(200).default(60),
      })
      .parse(request.query);
    return ok({ items: await listDetections(ctx, q.status, q.limit) });
  });

  app.post("/drones/detections/:id/confirm", { preHandler: [app.authenticate, requireRoles(...DISPATCHERS)] }, async (request) => {
    const { id } = z.object({ id: z.uuid() }).parse(request.params);
    const body = z
      .object({ categoryId: z.uuid().optional(), assignTeamId: z.uuid().optional(), note: z.string().trim().max(500).optional() })
      .parse(request.body ?? {});
    return ok(await confirmDetection(ctx, request.user, id, body));
  });

  app.post("/drones/detections/:id/dismiss", { preHandler: [app.authenticate, requireRoles(...DISPATCHERS)] }, async (request) => {
    const { id } = z.object({ id: z.uuid() }).parse(request.params);
    const { reason } = z.object({ reason: z.string().trim().max(200).optional() }).parse(request.body ?? {});
    return ok(await dismissDetection(ctx, request.user, id, reason));
  });

  app.get("/drones/missions", { preHandler: [app.authenticate, requireRoles(...VIEWERS)] }, async () => ok({ items: await listMissions(ctx) }));

  app.post("/drones/missions", { preHandler: [app.authenticate, requireRoles(...DISPATCHERS)] }, async (request, reply) => {
    const body = z
      .object({
        droneId: z.uuid(),
        name: z.string().trim().min(3).max(160),
        purpose: z.enum(MissionPurpose),
        waypoints: z
          .array(z.object({ latitude: z.number(), longitude: z.number(), altitudeM: z.number().min(20).max(120).optional() }))
          .min(2)
          .max(100),
      })
      .parse(request.body);
    void reply.status(201);
    return ok(await planMission(ctx, request.user, body));
  });
}
