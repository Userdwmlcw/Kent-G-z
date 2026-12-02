import cors from "@fastify/cors";
import helmet from "@fastify/helmet";
import multipart from "@fastify/multipart";
import rateLimit from "@fastify/rate-limit";
import Fastify, { type FastifyInstance } from "fastify";
import type { AppConfig } from "./config/env.ts";
import { ok } from "./lib/api-response.ts";
import type { ServiceContext } from "./lib/service-context.ts";
import { analyticsRoutes } from "./modules/analytics/analytics.routes.ts";
import { authRoutes } from "./modules/auth/auth.routes.ts";
import { dispatchRoutes } from "./modules/dispatch/dispatch.routes.ts";
import { issueRoutes } from "./modules/issues/issue.routes.ts";
import { mediaRoutes } from "./modules/media/media.routes.ts";
import { notificationRoutes } from "./modules/notifications/notification.routes.ts";
import { operationsRoutes } from "./modules/operations/operations.routes.ts";
import { triageRoutes } from "./modules/triage/triage.routes.ts";
import { droneRoutes } from "./modules/drones/drone.routes.ts";
import { iotRoutes } from "./modules/iot/iot.routes.ts";
import { registerWasteAutomation } from "./modules/waste/waste.service.ts";
import { wasteRoutes } from "./modules/waste/waste.routes.ts";
import { reportRoutes } from "./modules/reports/report.routes.ts";
import { workOrderRoutes } from "./modules/work-orders/work-order.routes.ts";
import { authPlugin } from "./plugins/auth.ts";
import { registerErrorHandling } from "./plugins/error-handler.ts";

export interface BuildAppOptions {
  config: AppConfig;
  ctx: ServiceContext;
  logger?: boolean;
}

export async function buildApp({ config, ctx, logger = true }: BuildAppOptions): Promise<FastifyInstance> {
  const app = Fastify({
    logger: logger
      ? {
          level: config.LOG_LEVEL,
          redact: ["req.headers.authorization", "req.headers.cookie", "body.password"],
        }
      : false,
    trustProxy: true,
    bodyLimit: 1_048_576,
  });

  registerErrorHandling(app);

  await app.register(helmet, { contentSecurityPolicy: false, crossOriginResourcePolicy: { policy: "same-site" } });
  await app.register(cors, {
    origin: config.CORS_ORIGINS.split(",").map((o) => o.trim()),
    credentials: true,
  });
  await app.register(rateLimit, {
    global: true,
    max: 300,
    timeWindow: "1 minute",
    keyGenerator: (request) => request.ip,
  });
  await app.register(multipart, {
    limits: {
      fileSize: config.MAX_UPLOAD_MB * 1024 * 1024,
      files: config.MAX_PHOTOS_PER_REQUEST,
      fields: 20,
      fieldSize: 16 * 1024,
      parts: config.MAX_PHOTOS_PER_REQUEST + 20,
    },
    throwFileSizeLimit: true,
  });
  await app.register(authPlugin, { secret: config.JWT_SECRET, accessTtl: config.JWT_ACCESS_TTL });

  app.get("/health", async () => ok({ status: "ok" as const }));
  app.get("/ready", async () => {
    await ctx.prisma.$queryRaw`SELECT 1`;
    return ok({ status: "ready" as const });
  });

  await app.register(
    async (api) => {
      await authRoutes(api, ctx);
      await reportRoutes(api, ctx, config.MAX_PHOTOS_PER_REQUEST);
      await issueRoutes(api, ctx);
      await dispatchRoutes(api, ctx);
      await operationsRoutes(api, ctx, config.MAX_PHOTOS_PER_REQUEST);
      await triageRoutes(api, ctx);
      await wasteRoutes(api, ctx);
      await droneRoutes(api, ctx);
      await iotRoutes(api, ctx);
      await analyticsRoutes(api, ctx);
      await workOrderRoutes(api, ctx, config.MAX_PHOTOS_PER_REQUEST);
      await notificationRoutes(api, ctx);
      await mediaRoutes(api, ctx);
    },
    { prefix: "/api/v1" },
  );

  // Atık otomasyonu: toplama çözüldü → konteyner boşaltıldı; kirlilik bildirimi → dolu konteynere toplama
  const stopWaste = registerWasteAutomation(ctx, (msg, err) => app.log.error({ err }, msg));
  app.addHook("onClose", async () => stopWaste());

  return app;
}
