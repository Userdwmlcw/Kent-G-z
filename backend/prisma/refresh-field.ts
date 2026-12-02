/**
 * Demo yardımcısı: sahadaki (OFF_DUTY olmayan) ekiplerin ve uçuştaki dronların son konum
 * zamanını "şimdi" yapar. Seed'den 45 dakika sonra ekipler "sahada", 10 dakika sonra dronlar
 * "bağlantıda" sayılmaz; sunum öncesi `npm run demo:field` çalıştırın.
 */
import { config } from "../src/config/env.ts";
import { createPrismaClient } from "../src/lib/prisma.ts";

if (config.NODE_ENV === "production") throw new Error("Üretimde çalıştırılamaz.");
const prisma = createPrismaClient(config.DATABASE_URL);
const { count } = await prisma.team.updateMany({
  where: { dutyStatus: { not: "OFF_DUTY" }, lastLatitude: { not: null } },
  data: { lastLocationAt: new Date() },
});
const drones = await prisma.drone.updateMany({
  where: { status: "IN_FLIGHT" },
  data: { lastTelemetryAt: new Date() },
});
console.log(`✅ ${count} sahadaki ekibin, ${drones.count} uçuştaki dronun konumu tazelendi.`);
await prisma.$disconnect();
