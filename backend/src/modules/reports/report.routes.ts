import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { LocationSource, MobilityImpact } from "../../generated/prisma/enums.ts";
import { ok } from "../../lib/api-response.ts";
import { AppError } from "../../lib/errors.ts";
import { readMultipart } from "../../lib/multipart.ts";
import type { ServiceContext } from "../../lib/service-context.ts";
import type { IncomingFile } from "../media/image-processing.ts";
import { createOrMergeReport, findDuplicateCandidates } from "./report.service.ts";

/** JSON'da boolean, multipart'ta "true"/"false" metni gelir */
const boolish = z.union([z.boolean(), z.stringbool()]);

const coordinates = {
  latitude: z.coerce.number().min(-90).max(90),
  longitude: z.coerce.number().min(-180).max(180),
};

export const createReportSchema = z.object({
  categoryId: z.uuid(),
  ...coordinates,
  description: z.string().trim().min(3).max(2000).optional(),
  addressText: z.string().trim().max(255).optional(),
  locationAccuracyM: z.coerce.number().min(0).max(10_000).optional(),
  locationSource: z.enum(LocationSource).optional(),
  citizenUrgency: z.coerce.number().int().min(1).max(3).optional(),
  isAnonymous: boolish.optional(),
  /** Vatandaş kanalları — CAMERA / STAFF_OBSERVATION yalnızca /operations/reports üzerinden */
  channel: z.enum(["WEB", "PWA"]).optional(),
  mobilityImpact: z.enum(MobilityImpact).optional(),
});

const idempotencyHeader = z
  .string()
  .trim()
  .regex(/^[A-Za-z0-9_-]{8,64}$/, "Idempotency-Key 8–64 karakter, harf/rakam/-/_ olmalı")
  .optional();

const duplicateCheckSchema = z.object({ categoryId: z.uuid(), ...coordinates });

export async function reportRoutes(app: FastifyInstance, ctx: ServiceContext, maxPhotos: number): Promise<void> {
  app.post("/reports/check-duplicates", { preHandler: [app.authenticate] }, async (request) => {
    const body = duplicateCheckSchema.parse(request.body);
    return ok({ candidates: await findDuplicateCandidates(ctx, body) });
  });

  /**
   * Yeni bildirim. İki içerik türünü kabul eder:
   *  - application/json            → fotoğrafsız bildirim
   *  - multipart/form-data         → alanlar + "photos" dosya alanı (en fazla MAX_PHOTOS_PER_REQUEST)
   * Yanıt: 201 (yeni kayıt) · 200 (mevcut kayda eklendi / zaten bildirilmiş / tekrar gönderim)
   */
  app.post(
    "/reports",
    { preHandler: [app.authenticate], config: { rateLimit: { max: 30, timeWindow: "1 hour" } } },
    async (request, reply) => {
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
      const body = createReportSchema.parse(raw);
      const idempotencyKey = idempotencyHeader.parse(request.headers["idempotency-key"]);

      const result = await createOrMergeReport(ctx, request.user, { ...body, idempotencyKey, photos });
      void reply.status(result.outcome === "CREATED" && !result.replayed ? 201 : 200);
      return ok(result);
    },
  );

  app.get("/reports/mine", { preHandler: [app.authenticate] }, async (request) => {
    const query = z
      .object({ limit: z.coerce.number().int().min(1).max(100).default(20), cursor: z.uuid().optional() })
      .parse(request.query);
    const reports = await ctx.prisma.report.findMany({
      where: { reporterId: request.user.id },
      orderBy: { id: "desc" },
      take: query.limit + 1,
      ...(query.cursor ? { cursor: { id: query.cursor }, skip: 1 } : {}),
      select: {
        id: true,
        createdAt: true,
        wasMerged: true,
        issue: {
          select: {
            id: true,
            trackingCode: true,
            title: true,
            status: true,
            priority: true,
            reportCount: true,
            resolvedAt: true,
            category: { select: { code: true, nameTr: true } },
          },
        },
      },
    });
    const hasMore = reports.length > query.limit;
    const page = hasMore ? reports.slice(0, query.limit) : reports;
    return ok({ items: page, nextCursor: hasMore ? (page.at(-1)?.id ?? null) : null });
  });
}
