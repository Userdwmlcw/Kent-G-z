/**
 * Drone yer istasyonu simülatörü — API'den sıradaki görevi alır, rota boyunca konum gönderir,
 * rota üzerinde havadan tespit (sentetik kare ile) iletir ve görevi tamamlar.
 *   npm run sim:drone -- [drone kodu=DRN-02] [rota=dadaskent|carsi|palandoken]
 * Planlanmış görev yoksa önce seçilen rotayla görev oluşturulur (operatör hesabıyla).
 */
import { config } from "../../src/config/env.ts";
import { destinationPoint, haversineMeters } from "../../src/lib/geo.ts";
import { DRONE_ROUTES } from "../seed-data/erzurum.ts";
import { aerialImage, type AerialType } from "./aerial-image.ts";

const API = process.env["API_URL"] ?? `http://localhost:${config.PORT}`;
const code = process.argv[2] ?? "DRN-02";
const routeKey = process.argv[3] ?? "carsi";
const route = DRONE_ROUTES[routeKey];
if (!route) throw new Error(`Bilinmeyen rota: ${routeKey}`);
const device = { "content-type": "application/json", "x-device-key": config.DRONE_STATION_KEY };

async function call<T>(path: string, init: RequestInit = {}): Promise<T> {
  const res = await fetch(`${API}/api/v1${path}`, init);
  const body = (await res.json()) as { success: boolean; data?: T; error?: { message: string } };
  if (!body.success || body.data === undefined) throw new Error(`${path}: ${body.error?.message ?? res.status}`);
  return body.data;
}

type MissionResponse = { mission: { id: string; name: string; waypoints: Array<{ latitude: number; longitude: number }> } | null };

// Görev yoksa operatör olarak planla
let { mission } = await call<MissionResponse>(
  `/iot/drones/${code}/mission`,
  { headers: device },
);
if (!mission) {
  const login = await call<{ accessToken: string }>("/auth/login", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ email: "operator@kentgoz.test", password: "KentGoz!2026" }),
  });
  const drones = await call<{ items: Array<{ id: string; code: string }> }>("/drones", { headers: { authorization: `Bearer ${login.accessToken}` } });
  const droneId = drones.items.find((d) => d.code === code)?.id;
  if (!droneId) throw new Error(`Drone bulunamadı: ${code}`);
  await call("/drones/missions", {
    method: "POST",
    headers: { "content-type": "application/json", authorization: `Bearer ${login.accessToken}` },
    body: JSON.stringify({ droneId, name: route.name, purpose: route.purpose, waypoints: route.waypoints }),
  });
  ({ mission } = await call<MissionResponse>(`/iot/drones/${code}/mission`, { headers: device }));
}
if (!mission) throw new Error("Görev alınamadı");
console.log(`🚁 ${code} · ${mission.name} (${mission.waypoints.length} nokta)`);

const DETECT: Record<string, AerialType[]> = {
  WINTER_SURVEY: ["SNOW_ACCUMULATION", "ICE", "ROAD_BLOCKED_SNOW"],
  WASTE_SURVEY: ["LITTERING", "CONTAINER_OVERFLOW", "ILLEGAL_DUMPING"],
  TRAFFIC: ["TRAFFIC_CONGESTION"],
  FLOOD: ["FLOOD"],
  GENERAL: ["FALLEN_TREE", "ROAD_DAMAGE"],
};
const types = DETECT[route.purpose] ?? ["LITTERING"];
let battery = 92;
const wps = mission.waypoints;
for (let i = 0; i < wps.length - 1; i++) {
  const a = wps[i]!;
  const b = wps[i + 1]!;
  const steps = Math.max(3, Math.round(haversineMeters(a, b) / 120));
  for (let k = 0; k <= steps; k++) {
    const p = { latitude: a.latitude + ((b.latitude - a.latitude) * k) / steps, longitude: a.longitude + ((b.longitude - a.longitude) * k) / steps };
    battery = Math.max(20, battery - 0.4);
    await call(`/iot/drones/${code}/telemetry`, {
      method: "POST",
      headers: device,
      body: JSON.stringify({ ...p, altitudeM: 85, batteryPercent: Math.round(battery), status: "IN_FLIGHT" }),
    });
    await new Promise((r) => setTimeout(r, 400));
  }
  // Her rota noktasında bir tespit (görüntü analizi hattı)
  const type = types[i % types.length] as AerialType;
  const point = destinationPoint(b, Math.random() * 360, 20 + Math.random() * 40);
  const confidence = Math.round((0.62 + Math.random() * 0.34) * 100) / 100;
  const image = (await aerialImage(type, `${type} ${confidence.toFixed(2)}`, Date.now() % 100000)).toString("base64");
  const res = await call<{ detections: Array<{ status: string; trackingCode: string | null }> }>(`/iot/drones/${code}/detections`, {
    method: "POST",
    headers: device,
    body: JSON.stringify({ missionId: mission.id, detections: [{ type, confidence, ...point, altitudeM: 85, imageBase64: image }] }),
  });
  const d = res.detections[0];
  console.log(`   📍 ${type} · güven %${Math.round(confidence * 100)} → ${d?.status === "CONFIRMED" ? `otomatik kayıt ${d.trackingCode}` : "operatör onayı bekliyor"}`);
}
await call(`/iot/drones/${code}/missions/${mission.id}/complete`, { method: "POST", headers: device, body: JSON.stringify({}) });
console.log("✅ Görev tamamlandı");
