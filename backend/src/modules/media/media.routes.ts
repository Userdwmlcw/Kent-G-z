import type { FastifyInstance } from "fastify";
import { UserRole } from "../../generated/prisma/enums.ts";
import { forbidden, notFound } from "../../lib/errors.ts";
import type { ServiceContext } from "../../lib/service-context.ts";
import { isValidStorageKey } from "./storage.ts";

/**
 * Yüklenen fotoğrafları sunar. Personel tüm fotoğrafları; vatandaş yalnızca
 * kendi bildirimine bağlı kayıtların fotoğraflarını görebilir.
 */
export async function mediaRoutes(app: FastifyInstance, ctx: ServiceContext): Promise<void> {
  app.get("/media/*", { preHandler: [app.authenticate] }, async (request, reply) => {
    const key = (request.params as { "*": string })["*"];
    if (!isValidStorageKey(key)) throw notFound("Dosya");

    const attachment = await ctx.prisma.attachment.findUnique({
      where: { storageKey: key },
      select: { mimeType: true, issueId: true, kind: true },
    });
    if (!attachment) throw notFound("Dosya");

    if (request.user.role === UserRole.CITIZEN) {
      if (attachment.kind === "INTERNAL") throw forbidden();
      const follows = await ctx.prisma.report.count({
        where: { issueId: attachment.issueId, reporterId: request.user.id },
      });
      if (follows === 0) throw forbidden();
    }

    const data = await ctx.storage.get(key);
    return reply
      .header("Content-Type", attachment.mimeType)
      .header("Cache-Control", "private, max-age=86400")
      .header("X-Content-Type-Options", "nosniff")
      .send(data);
  });
}
