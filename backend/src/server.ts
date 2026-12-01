import { buildApp } from "./app.ts";
import { config } from "./config/env.ts";
import { DomainEventBus } from "./lib/domain-events.ts";
import { createPrismaClient } from "./lib/prisma.ts";
import { LocalDiskStorage } from "./modules/media/storage.ts";

const prisma = createPrismaClient(config.DATABASE_URL);
const events = new DomainEventBus();

const app = await buildApp({
  config,
  ctx: { prisma, storage: new LocalDiskStorage(config.UPLOAD_DIR), events, config, now: () => new Date() },
});

// Gerçek zamanlı kanallar (WebSocket) ve e-posta bir sonraki aşamada bu olaylara abone olacak.
events.on("issue.created", (e) => app.log.info({ event: "issue.created", ...e }, "Yeni sorun kaydı"));
events.on("issue.status_changed", (e) => app.log.info({ event: "issue.status_changed", ...e }, "Durum değişti"));

const shutdown = async (signal: string): Promise<void> => {
  app.log.info({ signal }, "Kapatılıyor");
  await app.close();
  await prisma.$disconnect();
  process.exit(0);
};
process.on("SIGINT", () => void shutdown("SIGINT"));
process.on("SIGTERM", () => void shutdown("SIGTERM"));

await app.listen({ host: config.HOST, port: config.PORT });
