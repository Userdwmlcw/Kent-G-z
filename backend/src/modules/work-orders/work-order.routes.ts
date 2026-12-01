import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { ResolutionAction, UserRole } from "../../generated/prisma/enums.ts";
import { ok } from "../../lib/api-response.ts";
import { AppError } from "../../lib/errors.ts";
import { readMultipart } from "../../lib/multipart.ts";
import type { ServiceContext } from "../../lib/service-context.ts";
import { requireRoles } from "../../plugins/auth.ts";
import { OPEN_STATUSES } from "../issues/issue-status.ts";
import { geoReference, lifecycleOf, urgencyOf } from "../issues/issue-presenter.ts";
import { assignAndResolveWorkOrder } from "./work-order.service.ts";

const params = z.object({ issueId: z.uuid() });
const expectedVersion = z.coerce.number().int().min(1).optional();

const assignBody = z.object({
  teamId: z.uuid(),
  note: z.string().trim().max(500).optional(),
  expectedVersion,
});

const startBody = z
  .object({ note: z.string().trim().max(500).optional(), expectedVersion })
  .optional()
  .transform((v) => v ?? {});

const resolveFields = z.object({
  resolutionNote: z.string().trim().min(10).max(2000),
  expectedVersion,
  /** "SNOW_PLOWING,SALTING" biçiminde */
  actions: z
    .string()
    .optional()
    .transform((v) => (v ? v.split(",").map((s) => s.trim()).filter(Boolean) : []))
    .pipe(z.array(z.enum(ResolutionAction)).max(8)),
});

export async function workOrderRoutes(app: FastifyInstance, ctx: ServiceContext, maxPhotos: number): Promise<void> {
  /** Operatör → ekibe atama (yeniden atama dahil) */
  app.post(
    "/work-orders/:issueId/assign",
    { preHandler: [app.authenticate, requireRoles(UserRole.OPERATOR, UserRole.DEPT_MANAGER, UserRole.ADMIN)] },
    async (request) => {
      const { issueId } = params.parse(request.params);
      const body = assignBody.parse(request.body);
      return ok(await assignAndResolveWorkOrder(ctx, request.user, { action: "ASSIGN", issueId, ...body }));
    },
  );

  /** Saha ekibi → işe başla */
  app.post(
    "/work-orders/:issueId/start",
    { preHandler: [app.authenticate, requireRoles(UserRole.FIELD_AGENT, UserRole.DEPT_MANAGER, UserRole.ADMIN)] },
    async (request) => {
      const { issueId } = params.parse(request.params);
      const body = startBody.parse(request.body);
      return ok(await assignAndResolveWorkOrder(ctx, request.user, { action: "START", issueId, ...body }));
    },
  );

  /**
   * Saha ekibi → çözüm (multipart/form-data)
   *   resolutionNote   : metin (zorunlu, ≥10 karakter)
   *   expectedVersion  : sayı (isteğe bağlı)
   *   afterPhotos      : dosya(lar) (zorunlu, ≥1)
   *   beforePhotos     : dosya(lar) (isteğe bağlı)
   */
  app.post(
    "/work-orders/:issueId/resolve",
    { preHandler: [app.authenticate, requireRoles(UserRole.FIELD_AGENT, UserRole.DEPT_MANAGER, UserRole.ADMIN)] },
    async (request) => {
      const { issueId } = params.parse(request.params);
      const form = await readMultipart(request, ["afterPhotos", "beforePhotos"]);
      const fields = resolveFields.parse(form.fields);
      const afterPhotos = form.files["afterPhotos"] ?? [];
      const beforePhotos = form.files["beforePhotos"] ?? [];
      if (afterPhotos.length + beforePhotos.length > maxPhotos) {
        throw new AppError("VALIDATION_ERROR", `Toplamda en fazla ${maxPhotos} fotoğraf yükleyebilirsiniz.`, {
          details: [{ field: "afterPhotos", issue: "too_many" }],
        });
      }
      return ok(
        await assignAndResolveWorkOrder(ctx, request.user, {
          action: "RESOLVE",
          issueId,
          resolutionNote: fields.resolutionNote,
          expectedVersion: fields.expectedVersion,
          actions: fields.actions,
          afterPhotos,
          beforePhotos,
        }),
      );
    },
  );

  /** Saha ekibi → ekibime atanmış açık işler (öncelik ve SLA'ya göre sıralı) */
  app.get(
    "/work-orders/mine",
    { preHandler: [app.authenticate, requireRoles(UserRole.FIELD_AGENT)] },
    async (request) => {
      const memberships = await ctx.prisma.teamMember.findMany({
        where: { userId: request.user.id },
        select: { teamId: true },
      });
      const items = await ctx.prisma.issue.findMany({
        where: {
          assignedTeamId: { in: memberships.map((m) => m.teamId) },
          status: { in: OPEN_STATUSES.filter((s) => s !== "NEW" && s !== "VERIFIED") },
        },
        orderBy: [{ priority: "asc" }, { slaResolveDue: "asc" }],
        take: 200,
        select: {
          id: true,
          trackingCode: true,
          title: true,
          description: true,
          status: true,
          priority: true,
          priorityScore: true,
          recurrenceIndex: true,
          mobilityImpact: true,
          originChannel: true,
          latitude: true,
          longitude: true,
          addressText: true,
          reportCount: true,
          assignedAt: true,
          slaResolveDue: true,
          version: true,
          category: { select: { code: true, nameTr: true, group: true, winterOps: true } },
          neighbourhood: { select: { name: true } },
          assignedTeam: { select: { id: true, name: true } },
          attachments: { where: { kind: "REPORT" }, take: 3, select: { storageKey: true } },
        },
      });
      const now = ctx.now();
      return ok({
        items: items.map(({ attachments, ...i }) => ({
          ...i,
          priorityScore: i.priorityScore.toNumber(),
          lifecycle: lifecycleOf(i.status, i.recurrenceIndex),
          urgency: urgencyOf(i.priority, i.status),
          slaBreached: i.slaResolveDue !== null && i.slaResolveDue < now,
          geo: geoReference(i.latitude, i.longitude),
          photoUrls: attachments.map((a) => ctx.storage.publicUrl(a.storageKey)),
        })),
      });
    },
  );
}
