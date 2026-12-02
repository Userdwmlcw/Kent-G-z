import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { MobilityImpact, UserRole } from "../../generated/prisma/enums.ts";
import { ok } from "../../lib/api-response.ts";
import { forbidden, notFound } from "../../lib/errors.ts";
import type { ServiceContext } from "../../lib/service-context.ts";
import { requireRoles } from "../../plugins/auth.ts";
import { triage } from "./classifier.ts";
import { findDuplicateSuspects } from "./duplicate-detector.ts";
import { mergeIssues } from "./merge.service.ts";

const analyzeSchema = z.object({
  categoryId: z.uuid(),
  text: z.string().max(2000).optional(),
  latitude: z.number().min(-90).max(90).optional(),
  longitude: z.number().min(-180).max(180).optional(),
  mobilityImpact: z.enum(MobilityImpact).optional(),
});

export async function triageRoutes(app: FastifyInstance, ctx: ServiceContext): Promise<void> {
  /**
   * Bildirim formunda canlı analiz: aciliyet (1–10) + gerekçeler, kategori önerisi, ulaşım etkisi,
   * mükerrer şüphelileri. Kayıt oluşturmaz.
   */
  app.post(
    "/triage/analyze",
    { preHandler: [app.authenticate], config: { rateLimit: { max: 60, timeWindow: "1 minute" } } },
    async (request) => {
      const body = analyzeSchema.parse(request.body);
      const category = await ctx.prisma.category.findUnique({
        where: { id: body.categoryId },
        select: { code: true, baseWeight: true, winterOps: true },
      });
      if (!category) throw notFound("Kategori");
      const result = triage({ text: body.text, category, mobilityImpact: body.mobilityImpact });
      const suggested = result.suggestedCategory
        ? await ctx.prisma.category.findUnique({
            where: { code: result.suggestedCategory.code },
            select: { id: true, code: true, nameTr: true },
          })
        : null;
      const duplicates =
        body.latitude !== undefined && body.longitude !== undefined
          ? await findDuplicateSuspects(ctx, {
              categoryId: body.categoryId,
              point: { latitude: body.latitude, longitude: body.longitude },
              text: body.text,
            })
          : [];
      return ok({
        urgency: { score: result.score, level: result.level, base: result.base, signals: result.signals },
        suggestedCategory:
          suggested && result.suggestedCategory
            ? { ...suggested, confidence: result.suggestedCategory.confidence, terms: result.suggestedCategory.terms }
            : null,
        detectedMobilityImpact: result.detectedMobilityImpact,
        duplicates,
      });
    },
  );

  /** Operatör paneli: bu kayıtla mükerrer olabilecek açık kayıtlar */
  app.get(
    "/issues/:id/duplicates",
    { preHandler: [app.authenticate, requireRoles(UserRole.OPERATOR, UserRole.DEPT_MANAGER, UserRole.ANALYST, UserRole.ADMIN)] },
    async (request) => {
      const { id } = z.object({ id: z.uuid() }).parse(request.params);
      const issue = await ctx.prisma.issue.findUnique({
        where: { id },
        select: {
          categoryId: true,
          latitude: true,
          longitude: true,
          title: true,
          description: true,
          departmentId: true,
          reports: { select: { description: true }, take: 5 },
        },
      });
      if (!issue) throw notFound("Sorun kaydı");
      if (request.user.role === UserRole.DEPT_MANAGER && request.user.departmentId !== issue.departmentId) throw forbidden();
      const text = [issue.description, ...issue.reports.map((r) => r.description)].filter(Boolean).join(" ");
      const items = await findDuplicateSuspects(ctx, {
        categoryId: issue.categoryId,
        point: issue,
        text,
        excludeIssueId: id,
      });
      return ok({ items });
    },
  );

  /** Mükerrer kaydı ana kayda birleştir */
  app.post(
    "/issues/:id/merge",
    { preHandler: [app.authenticate, requireRoles(UserRole.OPERATOR, UserRole.DEPT_MANAGER, UserRole.ADMIN)] },
    async (request) => {
      const { id } = z.object({ id: z.uuid() }).parse(request.params);
      const { targetIssueId } = z.object({ targetIssueId: z.uuid() }).parse(request.body);
      return ok(await mergeIssues(ctx, request.user, id, targetIssueId));
    },
  );
}
