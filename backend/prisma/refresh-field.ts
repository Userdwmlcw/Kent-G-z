/**
 * Demo yardımcısı: sahadaki (OFF_DUTY olmayan) ekiplerin son konum zamanını "şimdi" yapar.
 * Seed'den 45 dakika sonra ekipler "sahada" sayılmaz; sunum öncesi `npm run demo:field` çalıştırın.
 */
import { config } from "../src/config/env.ts";
import { createPrismaClient } from "../src/lib/prisma.ts";

if (config.NODE_ENV === "production") throw new Error("Üretimde çalıştırılamaz.");
const prisma = createPrismaClient(config.DATABASE_URL);
const { count } = await prisma.team.updateMany({
  where: { dutyStatus: { not: "OFF_DUTY" }, lastLatitude: { not: null } },
  data: { lastLocationAt: new Date() },
});
console.log(`✅ ${count} sahadaki ekibin konumu tazelendi.`);
await prisma.$disconnect();
