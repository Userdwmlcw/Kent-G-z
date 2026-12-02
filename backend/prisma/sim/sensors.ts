/**
 * Konteyner sensör ağ geçidi simülatörü — gerçek sensör yokken API'ye HTTP ile okuma gönderir.
 *   npm run sim:sensors -- [tur sayısı=20] [saniye aralık=3]
 * Her turda doluluklar hızlandırılmış zamanda artar (1 tur ≈ 20 dk'lık dolum); eşik aşılınca
 * sistem toplama görevini kendisi açar. Gönderim cihaz anahtarıyla yapılır (X-Device-Key).
 */
import { config } from "../../src/config/env.ts";
import { createPrismaClient } from "../../src/lib/prisma.ts";

const API = process.env["API_URL"] ?? `http://localhost:${config.PORT}`;
const rounds = Number(process.argv[2] ?? 20);
const intervalMs = Number(process.argv[3] ?? 3) * 1000;

const prisma = createPrismaClient(config.DATABASE_URL);
const containers = await prisma.wasteContainer.findMany({
  where: { isActive: true, sensorId: { not: null } },
  select: { sensorId: true, code: true, fillPercent: true, fillRatePerHour: true, batteryPercent: true, lastReadingAt: true },
});
await prisma.$disconnect();

const state = new Map(
  containers
    .filter((c) => c.lastReadingAt && Date.now() - c.lastReadingAt.getTime() < 6 * 3_600_000) // çevrimdışı sensör susmaya devam eder
    .map((c) => [c.sensorId ?? "", { fill: c.fillPercent, rate: Math.max(0.8, c.fillRatePerHour ?? 1.5), battery: c.batteryPercent ?? 80, code: c.code }]),
);
console.log(`📡 ${state.size} sensör · ${rounds} tur · ${intervalMs / 1000} sn aralık → ${API}`);

for (let round = 1; round <= rounds; round++) {
  const readings = [...state.entries()].map(([sensorId, s]) => {
    s.fill = Math.min(100, s.fill + s.rate * (1 / 3) * (0.7 + Math.random() * 0.6));
    return { sensorId, fillPercent: Math.round(s.fill), batteryPercent: s.battery, temperatureC: -4 + Math.random() * 3 };
  });
  const res = await fetch(`${API}/api/v1/iot/containers/readings`, {
    method: "POST",
    headers: { "content-type": "application/json", "x-device-key": config.IOT_SENSOR_KEY },
    body: JSON.stringify({ readings }),
  });
  const body = (await res.json()) as { success: boolean; data?: { accepted: number; tasksOpened: Array<{ containerCode: string; trackingCode: string; team: string | null; reason: string }> }; error?: { message: string } };
  if (!body.success || !body.data) {
    console.error("❌", body.error?.message ?? res.status);
    process.exit(1);
  }
  const full = readings.filter((r) => r.fillPercent >= 85).length;
  console.log(`tur ${round}: ${body.data.accepted} okuma · ${full} konteyner ≥%85`);
  for (const t of body.data.tasksOpened) console.log(`   🚛 ${t.containerCode} → ${t.trackingCode} · ${t.team ?? "atama bekliyor"} · ${t.reason}`);
  if (round < rounds) await new Promise((r) => setTimeout(r, intervalMs));
}
