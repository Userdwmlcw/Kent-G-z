import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { UserRole } from "../../generated/prisma/enums.ts";
import { ok } from "../../lib/api-response.ts";
import type { ServiceContext } from "../../lib/service-context.ts";
import { requireRoles } from "../../plugins/auth.ts";
import { getContainer, listContainers, openCollectionTask, wasteOverview } from "./waste.service.ts";

const VIEWERS = [UserRole.OPERATOR, UserRole.DEPT_MANAGER, UserRole.ANALYST, UserRole.ADMIN] as const;
const DISPATCHERS = [UserRole.OPERATOR, UserRole.DEPT_MANAGER, UserRole.ADMIN] as const;

export async function wasteRoutes(app: FastifyInstance, ctx: ServiceContext): Promise<void> {
  app.get("/waste/overview", { preHandler: [app.authenticate, requireRoles(...VIEWERS)] }, async () => ok(await wasteOverview(ctx)));

  app.get("/waste/containers", { preHandler: [app.authenticate, requireRoles(...VIEWERS)] }, async () =>
    ok({ items: await listContainers(ctx) }),
  );

  app.get("/waste/containers/:id", { preHandler: [app.authenticate, requireRoles(...VIEWERS)] }, async (request) => {
    const { id } = z.object({ id: z.uuid() }).parse(request.params);
    return ok(await getContainer(ctx, id));
  });

  /** Operatör: sensör eşiğini beklemeden toplama gönder (teamId verilmezse en uygun ekip) */
  app.post("/waste/containers/:id/dispatch", { preHandler: [app.authenticate, requireRoles(...DISPATCHERS)] }, async (request, reply) => {
    const { id } = z.object({ id: z.uuid() }).parse(request.params);
    const { teamId } = z.object({ teamId: z.uuid().optional() }).parse(request.body ?? {});
    const result = await openCollectionTask(ctx, request.user, id, "operatör tarafından toplama gönderildi", teamId ?? "auto");
    void reply.status(201);
    return ok(result);
  });
}
