import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { ok } from "../../lib/api-response.ts";
import { notFound } from "../../lib/errors.ts";
import type { ServiceContext } from "../../lib/service-context.ts";

export async function notificationRoutes(app: FastifyInstance, ctx: ServiceContext): Promise<void> {
  app.get("/notifications", { preHandler: [app.authenticate] }, async (request) => {
    const query = z
      .object({ unreadOnly: z.stringbool().default(false), limit: z.coerce.number().int().min(1).max(100).default(30) })
      .parse(request.query);
    const [items, unreadCount] = await Promise.all([
      ctx.prisma.notification.findMany({
        where: { userId: request.user.id, ...(query.unreadOnly ? { readAt: null } : {}) },
        orderBy: { createdAt: "desc" },
        take: query.limit,
      }),
      ctx.prisma.notification.count({ where: { userId: request.user.id, readAt: null } }),
    ]);
    return ok({ items, unreadCount });
  });

  app.post("/notifications/:id/read", { preHandler: [app.authenticate] }, async (request) => {
    const { id } = z.object({ id: z.uuid() }).parse(request.params);
    const { count } = await ctx.prisma.notification.updateMany({
      where: { id, userId: request.user.id, readAt: null },
      data: { readAt: ctx.now() },
    });
    if (count === 0) {
      const exists = await ctx.prisma.notification.count({ where: { id, userId: request.user.id } });
      if (exists === 0) throw notFound("Bildirim");
    }
    return ok({ id, read: true });
  });
}
