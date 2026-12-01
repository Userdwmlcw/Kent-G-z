import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { TeamDutyStatus, UserRole } from "../../generated/prisma/enums.ts";
import { ok } from "../../lib/api-response.ts";
import type { ServiceContext } from "../../lib/service-context.ts";
import { requireRoles } from "../../plugins/auth.ts";
import { getFieldStatus, setDutyStatus, suggestTeams, updateFieldLocation } from "./dispatch.service.ts";

const locationBody = z.object({
  latitude: z.number().min(-90).max(90),
  longitude: z.number().min(-180).max(180),
  accuracyM: z.number().min(0).max(10_000).optional(),
});

export async function dispatchRoutes(app: FastifyInstance, ctx: ServiceContext): Promise<void> {
  /** "Ekip Ata" paneli: sahadaki en yakın ekip önce */
  app.get(
    "/work-orders/:issueId/team-suggestions",
    { preHandler: [app.authenticate, requireRoles(UserRole.OPERATOR, UserRole.DEPT_MANAGER, UserRole.ADMIN)] },
    async (request) => {
      const { issueId } = z.object({ issueId: z.uuid() }).parse(request.params);
      return ok(await suggestTeams(ctx, request.user, issueId));
    },
  );

  app.get("/field/me", { preHandler: [app.authenticate, requireRoles(UserRole.FIELD_AGENT)] }, async (request) =>
    ok(await getFieldStatus(ctx, request.user)),
  );

  /** Saha uygulaması bu ucu açıkken ~1 dakikada bir çağırır */
  app.post(
    "/field/location",
    {
      preHandler: [app.authenticate, requireRoles(UserRole.FIELD_AGENT)],
      config: { rateLimit: { max: 20, timeWindow: "1 minute" } },
    },
    async (request) => ok(await updateFieldLocation(ctx, request.user, locationBody.parse(request.body))),
  );

  app.post("/field/duty", { preHandler: [app.authenticate, requireRoles(UserRole.FIELD_AGENT)] }, async (request) => {
    const { dutyStatus } = z.object({ dutyStatus: z.enum(TeamDutyStatus) }).parse(request.body);
    return ok(await setDutyStatus(ctx, request.user, dutyStatus));
  });
}
