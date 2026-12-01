import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { CameraCondition, MobilityImpact, UserRole } from "../../generated/prisma/enums.ts";
import { ok } from "../../lib/api-response.ts";
import { AppError, notFound } from "../../lib/errors.ts";
import { readMultipart } from "../../lib/multipart.ts";
import type { ServiceContext } from "../../lib/service-context.ts";
import { requireRoles } from "../../plugins/auth.ts";
import { addObservation, getCamera, listCameras } from "../cameras/camera.service.ts";
import { rankTeamsForPoint } from "../dispatch/dispatch.service.ts";
import type { IncomingFile } from "../media/image-processing.ts";
import { createStaffReport } from "./operations.service.ts";

const DISPATCHERS = [UserRole.OPERATOR, UserRole.DEPT_MANAGER, UserRole.ADMIN] as const;
const VIEWERS = [...DISPATCHERS, UserRole.ANALYST] as const;

const coords = {
  latitude: z.coerce.number().min(-90).max(90),
  longitude: z.coerce.number().min(-180).max(180),
};

const staffReportSchema = z.object({
  categoryId: z.uuid(),
  ...coords,
  description: z.string().trim().min(3).max(2000).optional(),
  addressText: z.string().trim().max(255).optional(),
  citizenUrgency: z.coerce.number().int().min(1).max(3).optional(),
  mobilityImpact: z.enum(MobilityImpact).optional(),
  cameraId: z.uuid().optional(),
  observedCondition: z.enum(CameraCondition).optional(),
  assignTeamId: z.uuid().optional(),
  assignNote: z.string().trim().max(500).optional(),
});

export async function operationsRoutes(app: FastifyInstance, ctx: ServiceContext, maxPhotos: number): Promise<void> {
  // ── Kent kameraları ──────────────────────────────────────────────
  app.get("/cameras", { preHandler: [app.authenticate, requireRoles(...VIEWERS)] }, async () => ok({ items: await listCameras(ctx) }));

  app.get("/cameras/:id", { preHandler: [app.authenticate, requireRoles(...VIEWERS)] }, async (request) => {
    const { id } = z.object({ id: z.uuid() }).parse(request.params);
    return ok(await getCamera(ctx, id));
  });

  app.post("/cameras/:id/observations", { preHandler: [app.authenticate, requireRoles(...DISPATCHERS)] }, async (request, reply) => {
    const { id } = z.object({ id: z.uuid() }).parse(request.params);
    const body = z
      .object({ condition: z.enum(CameraCondition), note: z.string().trim().max(500).optional() })
      .parse(request.body);
    void reply.status(201);
    return ok(await addObservation(ctx, request.user, id, body));
  });

  // ── Merkez raporu (kamera / gözlem) + isteğe bağlı anında ekibe gönderme ──
  app.post("/operations/reports", { preHandler: [app.authenticate, requireRoles(...DISPATCHERS)] }, async (request, reply) => {
    let raw: unknown = request.body;
    let photos: IncomingFile[] = [];
    if (request.isMultipart()) {
      const form = await readMultipart(request, ["photos"]);
      raw = form.fields;
      photos = form.files["photos"] ?? [];
    }
    if (photos.length > maxPhotos) {
      throw new AppError("VALIDATION_ERROR", `En fazla ${maxPhotos} fotoğraf yükleyebilirsiniz.`, {
        details: [{ field: "photos", issue: "too_many" }],
      });
    }
    const body = staffReportSchema.parse(raw);
    const result = await createStaffReport(ctx, request.user, { ...body, photos, locationSource: "MAP_PICK" });
    void reply.status(result.report.outcome === "CREATED" ? 201 : 200);
    return ok(result);
  });

  /** Henüz açılmamış bir rapor için ekip sıralaması (kamera ekranındaki "Ekibe gönder" listesi) */
  app.get("/dispatch/rank", { preHandler: [app.authenticate, requireRoles(...DISPATCHERS)] }, async (request) => {
    const q = z.object({ categoryId: z.uuid(), ...coords }).parse(request.query);
    const category = await ctx.prisma.category.findUnique({ where: { id: q.categoryId }, select: { defaultDepartmentId: true } });
    if (!category) throw notFound("Kategori");
    return ok({ suggestions: await rankTeamsForPoint(ctx, category.defaultDepartmentId, q) });
  });
}
