import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { CategoryGroup, UserRole } from "../../generated/prisma/enums.ts";
import { ok } from "../../lib/api-response.ts";
import type { ServiceContext } from "../../lib/service-context.ts";
import { requireRoles } from "../../plugins/auth.ts";
import { detectBlindSpots } from "./blind-spot.service.ts";
import { cityHealthReport } from "./city-health.service.ts";

/** "a,b,c" biçimindeki sorgu parametresini diziye çevirir */
const csv = <T extends z.ZodType<unknown, string>>(item: T) =>
  z
    .string()
    .transform((value) => value.split(",").map((s) => s.trim()).filter(Boolean))
    .pipe(z.array(item).max(50));

const blindSpotQuery = z.object({
  days: z.coerce.number().int().min(1).max(365).default(30),
  resolution: z.coerce.number().int().min(7).max(10).default(9),
  categoryIds: csv(z.uuid()).optional(),
  groups: csv(z.enum(CategoryGroup)).optional(),
  minScore: z.coerce.number().min(0).max(100).default(35),
  limit: z.coerce.number().int().min(1).max(500).default(50),
  includeBacklog: z.stringbool().default(true),
});

export async function analyticsRoutes(app: FastifyInstance, ctx: ServiceContext): Promise<void> {
  /**
   * GET /analytics/blind-spots?days=30&resolution=9&groups=ROAD,WASTE&minScore=35
   * Kör nokta analizi + ısı haritası katmanı.
   * Birim yöneticisi yalnızca kendi biriminin verisini görür.
   */
  app.get(
    "/analytics/blind-spots",
    {
      preHandler: [
        app.authenticate,
        requireRoles(UserRole.ANALYST, UserRole.ADMIN, UserRole.DEPT_MANAGER, UserRole.OPERATOR),
      ],
    },
    async (request) => {
      const query = blindSpotQuery.parse(request.query);
      const departmentId = request.user.role === UserRole.DEPT_MANAGER ? request.user.departmentId : null;
      return ok(await detectBlindSpots(ctx, { ...query, departmentId }));
    },
  );

  /**
   * GET /analytics/city-health?days=90
   * Kent Sağlığı Raporu: KPI'lar, haftalık eğilim, mahalle yoğunlukları, ekip müdahale süreleri,
   * hava–arıza ilişkisi ve kestirimci bakım listesi. Birim yöneticisi kendi birimini görür.
   */
  app.get(
    "/analytics/city-health",
    {
      preHandler: [
        app.authenticate,
        requireRoles(UserRole.ANALYST, UserRole.ADMIN, UserRole.DEPT_MANAGER, UserRole.OPERATOR),
      ],
    },
    async (request) => {
      const { days } = z.object({ days: z.coerce.number().int().min(7).max(365).default(90) }).parse(request.query);
      const departmentId = request.user.role === UserRole.DEPT_MANAGER ? request.user.departmentId : null;
      return ok(await cityHealthReport(ctx, { days, departmentId }));
    },
  );
}
