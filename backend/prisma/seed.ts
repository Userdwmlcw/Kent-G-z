/**
 * KentGöz — Erzurum pilot başlangıç verisi
 *
 * Çalıştırma:  npm run db:seed
 *
 * Oluşturulanlar:
 *  - 3 ilçe, 15 mahalle, 10 kritik tesis (yaklaşık gerçek koordinatlar)
 *  - 7 birim, 13 saha ekibi, 19 kategori + SLA politikaları
 *  - Yönetici, operatör, analist, birim yöneticileri, saha personeli, 30 vatandaş
 *  - Son 120 güne yayılmış ~210 sorun kaydı: 9 senaryolu küme (tekrarlayan su baskını,
 *    geciken aydınlatma arızaları, sık taşan konteynerler...) + kent geneline dağılmış arka plan
 *  - Günlük hava gözlemleri, yoğun yağış uyarıları ve şu an aktif bir don uyarısı
 *
 * Rastgelelik sabit tohumla (seed) üretilir; aynı gün içinde her çalıştırma aynı deseni verir.
 */
import argon2 from "argon2";
import { randomUUID } from "node:crypto";
import { config } from "../src/config/env.ts";
import type { Prisma } from "../src/generated/prisma/client.ts";
import {
  AlertSeverity,
  CameraCondition,
  MobilityImpact,
  ResolutionAction,
  IssueStatus,
  LocationSource,
  NotificationType,
  Priority,
  ReportChannel,
  UserRole,
  WeatherAlertType,
} from "../src/generated/prisma/enums.ts";
import { destinationPoint, h3Indexes, haversineMeters, type LatLng } from "../src/lib/geo.ts";
import { createPrismaClient } from "../src/lib/prisma.ts";
import { generateTrackingCode } from "../src/lib/tracking-code.ts";
import { computePriority } from "../src/modules/issues/priority.ts";
import { triage } from "../src/modules/triage/classifier.ts";
import { DomainEventBus } from "../src/lib/domain-events.ts";
import type { ServiceContext } from "../src/lib/service-context.ts";
import { confirmDetection } from "../src/modules/drones/drone.service.ts";
import { systemActor } from "../src/modules/iot/system-actor.ts";
import { processImage } from "../src/modules/media/image-processing.ts";
import { LocalDiskStorage, newImageKey } from "../src/modules/media/storage.ts";
import { ingestReadings, type SensorReadingInput } from "../src/modules/waste/waste.service.ts";
import { aerialImage, type AerialType } from "./sim/aerial-image.ts";
import { computeSlaDueDates, DEFAULT_SLA } from "../src/modules/issues/sla.ts";
import {
  CAMERAS,
  CATEGORIES,
  CONTAINER_CLUSTERS,
  DRONE_BASE,
  DRONE_ROUTES,
  DRONES,
  CRITICAL_FACILITIES,
  DEPARTMENTS,
  DEPOTS,
  DESCRIPTIONS,
  DISTRICTS,
  FIELD_POSITIONS,
  FIRST_NAMES,
  HEAVY_RAIN_DAYS_AGO,
  LAST_NAMES,
  MERGE_ENABLED_GROUPS,
  NEIGHBOURHOODS,
  SCENARIOS,
  TEAMS,
  type CategorySeed,
} from "./seed-data/erzurum.ts";

if (config.NODE_ENV === "production") {
  throw new Error("Seed üretim ortamında çalıştırılamaz.");
}

const DEMO_PASSWORD = "KentGoz!2026";
const HOUR = 3_600_000;
const DAY = 24 * HOUR;
const BACKGROUND_ISSUES = 140;
const HISTORY_DAYS = 120;

const prisma = createPrismaClient(config.DATABASE_URL);
const now = new Date();

// ─────────────────────────────────────────────────────────────
// Deterministik rastgelelik
// ─────────────────────────────────────────────────────────────

function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4_294_967_296;
  };
}
const rand = mulberry32(2026);
const randInt = (min: number, max: number): number => min + Math.floor(rand() * (max - min + 1));
const randBetween = (min: number, max: number): number => min + rand() * (max - min);
function pick<T>(items: readonly T[]): T {
  const item = items[Math.floor(rand() * items.length)];
  if (item === undefined) throw new Error("Boş listeden seçim yapılamaz.");
  return item;
}
function gaussian(): number {
  const u = Math.max(rand(), 1e-9);
  return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * rand());
}
function sample<T>(items: readonly T[], count: number): T[] {
  const copy = [...items];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [copy[i], copy[j]] = [copy[j] as T, copy[i] as T];
  }
  return copy.slice(0, count);
}
function jitter(center: LatLng, spreadM: number): LatLng {
  const distance = Math.min(spreadM * 2, Math.abs(gaussian()) * spreadM * 0.7);
  return destinationPoint(center, rand() * 360, distance);
}
function weightedPick<T>(items: readonly T[], weight: (item: T) => number): T {
  const total = items.reduce((sum, item) => sum + weight(item), 0);
  let r = rand() * total;
  for (const item of items) {
    r -= weight(item);
    if (r <= 0) return item;
  }
  return items[items.length - 1] as T;
}

/** Erzurum yerel saatine (UTC+3) göre "kaç gün önce, saat kaçta" */
function localTime(daysAgo: number, localHour: number): Date {
  const local = new Date(now.getTime() + 3 * HOUR);
  local.setUTCHours(0, 0, 0, 0);
  const t = new Date(local.getTime() - daysAgo * DAY + localHour * HOUR - 3 * HOUR);
  return t.getTime() > now.getTime() - 20 * 60_000 ? new Date(now.getTime() - randInt(20, 90) * 60_000) : t;
}

// ─────────────────────────────────────────────────────────────
// Temizlik
// ─────────────────────────────────────────────────────────────

async function truncateAll(): Promise<void> {
  const tables = await prisma.$queryRaw<Array<{ tablename: string }>>`
    SELECT tablename FROM pg_tables
    WHERE schemaname = 'public' AND tablename NOT IN ('_prisma_migrations', 'spatial_ref_sys')`;
  if (tables.length === 0) return;
  const list = tables.map((t) => `"public"."${t.tablename}"`).join(", ");
  await prisma.$executeRawUnsafe(`TRUNCATE TABLE ${list} RESTART IDENTITY CASCADE`);
}

// ─────────────────────────────────────────────────────────────
// Ana akış
// ─────────────────────────────────────────────────────────────

async function main(): Promise<void> {
  console.log("🧹 Tablolar temizleniyor...");
  await truncateAll();

  // Coğrafya ---------------------------------------------------------------------
  const districtIds = new Map<string, string>();
  for (const d of DISTRICTS) {
    const row = await prisma.district.create({ data: { code: d.code, name: d.name } });
    districtIds.set(d.code, row.id);
  }
  const neighbourhoods = NEIGHBOURHOODS.map((n) => ({ ...n, id: randomUUID() }));
  await prisma.neighbourhood.createMany({
    data: neighbourhoods.map((n) => ({
      id: n.id,
      districtId: must(districtIds.get(n.district)),
      name: n.name,
      latitude: n.latitude,
      longitude: n.longitude,
      population: n.population,
    })),
  });
  await prisma.criticalFacility.createMany({ data: CRITICAL_FACILITIES });

  // Organizasyon ----------------------------------------------------------------
  const departmentIds = new Map<string, string>();
  for (const d of DEPARTMENTS) {
    const row = await prisma.department.create({ data: d });
    departmentIds.set(d.code, row.id);
  }

  const categoryIds = new Map<string, string>();
  for (const c of CATEGORIES) {
    const row = await prisma.category.create({
      data: {
        code: c.code,
        group: c.group,
        nameTr: c.nameTr,
        nameEn: c.nameEn,
        icon: c.icon,
        color: c.color,
        defaultDepartmentId: must(departmentIds.get(c.department)),
        baseWeight: c.baseWeight,
        dedupRadiusM: c.dedupRadiusM,
        mergeEnabled: MERGE_ENABLED_GROUPS.includes(c.group),
        isWeatherSensitive: c.isWeatherSensitive,
        winterOps: c.winterOps ?? false,
      },
    });
    categoryIds.set(c.code, row.id);
  }

  // SLA: meteorolojik olaylarda süreler yarıya iner (acil müdahale)
  const slaFor = (c: CategorySeed, p: Priority) => {
    const base = DEFAULT_SLA[p];
    const factor = c.group === "WEATHER" ? 0.5 : 1;
    return { responseMinutes: Math.round(base.responseMinutes * factor), resolveMinutes: Math.round(base.resolveMinutes * factor) };
  };
  await prisma.slaPolicy.createMany({
    data: CATEGORIES.flatMap((c) =>
      (Object.values(Priority) as Priority[]).map((p) => ({ categoryId: must(categoryIds.get(c.code)), priority: p, ...slaFor(c, p) })),
    ),
  });

  // Kullanıcılar ----------------------------------------------------------------
  console.log("👥 Kullanıcılar oluşturuluyor...");
  const passwordHash = await argon2.hash(DEMO_PASSWORD);
  const verified = new Date(now.getTime() - 200 * DAY);
  let nameIndex = 0;
  const nextName = (): string => {
    const first = FIRST_NAMES[nameIndex % FIRST_NAMES.length] ?? "Ad";
    const last = LAST_NAMES[(nameIndex * 7) % LAST_NAMES.length] ?? "Soyad";
    nameIndex++;
    return `${first} ${last}`;
  };
  const users: Prisma.UserCreateManyInput[] = [];
  const addUser = (email: string, role: UserRole, departmentId: string | null = null): string => {
    const id = randomUUID();
    users.push({
      id,
      email,
      passwordHash,
      fullName: nextName(),
      role,
      departmentId,
      emailVerifiedAt: verified,
      kvkkConsentAt: verified,
    });
    return id;
  };

  addUser("admin@kentgoz.test", UserRole.ADMIN);
  const operatorId = addUser("operator@kentgoz.test", UserRole.OPERATOR);
  addUser("operator2@kentgoz.test", UserRole.OPERATOR);
  addUser("analist@kentgoz.test", UserRole.ANALYST);
  for (const d of DEPARTMENTS) {
    addUser(`mudur.${d.code.toLowerCase()}@kentgoz.test`, UserRole.DEPT_MANAGER, must(departmentIds.get(d.code)));
  }

  const teams = TEAMS.map((t, index) => ({ ...t, id: randomUUID(), index }));
  const teamMembers: Prisma.TeamMemberCreateManyInput[] = [];
  const teamAgents = new Map<string, string[]>();
  for (const team of teams) {
    const departmentId = must(departmentIds.get(team.department));
    const agents = [1, 2].map((n) =>
      addUser(`saha${team.index + 1}.${n}@kentgoz.test`, UserRole.FIELD_AGENT, departmentId),
    );
    teamAgents.set(team.id, agents);
    agents.forEach((userId, i) => teamMembers.push({ teamId: team.id, userId, isLead: i === 0 }));
  }

  const citizenIds = Array.from({ length: 30 }, (_, i) => addUser(`vatandas${i + 1}@kentgoz.test`, UserRole.CITIZEN));
  await prisma.user.createMany({ data: users });
  await prisma.team.createMany({
    data: teams.map((t) => {
      const depot = DEPOTS[t.department];
      const field = FIELD_POSITIONS[t.name];
      return {
        id: t.id,
        departmentId: must(departmentIds.get(t.department)),
        name: t.name,
        districtId: t.district ? must(districtIds.get(t.district)) : null,
        vehicleCode: t.vehicleCode,
        baseLatitude: depot?.latitude ?? null,
        baseLongitude: depot?.longitude ?? null,
        dutyStatus: field?.status ?? "OFF_DUTY",
        dutyChangedAt: field ? new Date(now.getTime() - 2 * HOUR) : null,
        lastLatitude: field?.latitude ?? null,
        lastLongitude: field?.longitude ?? null,
        lastLocationAccuracyM: field ? 12 : null,
        lastLocationAt: field ? new Date(now.getTime() - randInt(1, 6) * 60_000) : null,
      };
    }),
  });
  await prisma.teamMember.createMany({ data: teamMembers });

  // Hava durumu -----------------------------------------------------------------
  console.log("🌦️  Hava gözlemleri ve uyarılar oluşturuluyor...");
  const rainDays = new Set(HEAVY_RAIN_DAYS_AGO);
  const observations: Prisma.WeatherObservationCreateManyInput[] = [];
  for (let daysAgo = HISTORY_DAYS; daysAgo >= 0; daysAgo--) {
    const day = localTime(daysAgo, 12);
    const temperature = erzurumMeanTemperature(day) + gaussian() * 2.5;
    const heavy = rainDays.has(daysAgo);
    const precipitation = heavy ? randBetween(22, 38) : rand() < 0.3 ? randBetween(0.2, 6) : 0;
    observations.push({
      observedAt: day,
      temperatureC: round1(temperature),
      precipitationMm: round1(precipitation),
      snowfallCm: temperature < 0 && precipitation > 0 ? round1(precipitation * 0.9) : 0,
      windSpeedKmh: round1(randBetween(5, heavy ? 45 : 25)),
      windGustKmh: round1(randBetween(15, heavy ? 75 : 40)),
      weatherCode: heavy ? 65 : precipitation > 0 ? (temperature < 0 ? 73 : 61) : 1,
    });
  }
  await prisma.weatherObservation.createMany({ data: observations });

  const alerts: Array<{ id: string; severity: AlertSeverity; startsAt: Date; endsAt: Date }> = [];
  for (const daysAgo of HEAVY_RAIN_DAYS_AGO) {
    const startsAt = localTime(daysAgo, 5);
    alerts.push({ id: randomUUID(), severity: AlertSeverity.ORANGE, startsAt, endsAt: new Date(startsAt.getTime() + 19 * HOUR) });
  }
  const frost = {
    id: randomUUID(),
    severity: AlertSeverity.YELLOW,
    startsAt: new Date(now.getTime() - 3 * DAY),
    endsAt: new Date(now.getTime() + 2 * DAY),
  };
  await prisma.weatherAlert.createMany({
    data: [
      ...alerts.map((a) => ({
        ...a,
        type: WeatherAlertType.HEAVY_RAIN,
        title: "Kuvvetli sağanak yağış uyarısı",
        ruleSnapshot: { rule: "precipitation_mm_24h >= 20" },
      })),
      {
        ...frost,
        type: WeatherAlertType.FROST,
        title: "Zirai don ve buzlanma uyarısı",
        ruleSnapshot: { rule: "min_temperature_c <= -5" },
      },
    ],
  });
  const allAlerts = [...alerts, frost];
  const alertAt = (t: Date) => allAlerts.find((a) => a.startsAt <= t && a.endsAt >= t) ?? null;

  // Kent kameraları ve gözlem geçmişi ---------------------------------------------
  console.log("📹 Kameralar oluşturuluyor...");
  const PROFILE_CONDITION: Record<(typeof CAMERAS)[number]["profile"], CameraCondition> = {
    clear: CameraCondition.CLEAR,
    clear_traffic: CameraCondition.TRAFFIC_JAM,
    snow_light: CameraCondition.SNOW_LIGHT,
    snow_heavy: CameraCondition.SNOW_HEAVY,
    ice: CameraCondition.ICE,
    roof_ice: CameraCondition.ROOF_ICE,
  };
  const OBS_NOTES: Partial<Record<CameraCondition, string>> = {
    SNOW_HEAVY: "Şeritlerde kar birikti, araçlar yavaş ilerliyor.",
    SNOW_LIGHT: "Hafif kar yağışı, yol açık.",
    ICE: "Kaldırım ve yol kenarında buzlanma görülüyor.",
    ROOF_ICE: "Bina saçaklarında buz sarkıtları var.",
    TRAFFIC_JAM: "Yoğun trafik.",
    CLEAR: "Normal.",
  };
  const cameras = CAMERAS.map((c) => ({ ...c, id: randomUUID() }));
  await prisma.camera.createMany({
    data: cameras.map((c) => ({
      id: c.id,
      code: c.code,
      name: c.name,
      latitude: c.latitude,
      longitude: c.longitude,
      headingDeg: c.headingDeg,
      departmentId: departmentIds.get(c.department) ?? null,
      neighbourhoodId: nearestOf(neighbourhoods, c).id,
      streamType: "SIMULATED" as const,
      simulationProfile: c.profile,
      lastCondition: PROFILE_CONDITION[c.profile],
      lastConditionAt: new Date(now.getTime() - randInt(5, 40) * 60_000),
    })),
  });
  const observationRows: Prisma.CameraObservationCreateManyInput[] = [];
  for (const c of cameras) {
    const final = PROFILE_CONDITION[c.profile];
    const history: CameraCondition[] =
      final === CameraCondition.SNOW_HEAVY
        ? [CameraCondition.CLEAR, CameraCondition.SNOW_LIGHT, final]
        : final === CameraCondition.CLEAR
          ? [CameraCondition.SNOW_LIGHT, final]
          : [CameraCondition.CLEAR, final];
    history.forEach((condition, i) => {
      observationRows.push({
        cameraId: c.id,
        observerId: operatorId,
        condition,
        note: OBS_NOTES[condition] ?? null,
        createdAt: new Date(now.getTime() - (history.length - i) * randInt(70, 150) * 60_000),
      });
    });
  }
  await prisma.cameraObservation.createMany({ data: observationRows });

  // Sorun kayıtları -------------------------------------------------------------
  console.log("📍 Sorun kayıtları üretiliyor...");
  const builder = new IssueBuilder({
    categoryIds,
    departmentIds,
    neighbourhoods,
    teams,
    teamAgents,
    citizenIds,
    operatorId,
    alertAt,
    slaFor,
    cameras,
  });

  for (const scenario of SCENARIOS) {
    const category = must(CATEGORIES.find((c) => c.code === scenario.category));
    const anchor = jitter(scenario.center, 5);
    let previous: PlannedIssue | null = null;
    const days = [...scenario.daysAgo].sort((a, b) => b - a);
    for (const [index, daysAgo] of days.entries()) {
      const reportedAt = localTime(daysAgo, randInt(7, 21));
      const nextDaysAgo = days[index + 1];
      const nextStart = scenario.chain && nextDaysAgo !== undefined ? localTime(nextDaysAgo, 6) : null;
      previous = builder.plan({
        category,
        point: scenario.chain ? jitter(anchor, scenario.spreadM) : jitter(scenario.center, scenario.spreadM),
        reportedAt,
        delayFactor: scenario.delayFactor,
        reportsRange: scenario.reportsPerIssue,
        recurrenceOf: scenario.chain ? previous : null,
        mustResolveBefore: nextStart,
        description: scenario.label,
        forceOpen:
          (scenario.lastOpen === true && nextDaysAgo === undefined) ||
          (scenario.openWithinDays !== undefined && daysAgo <= scenario.openWithinDays),
      });
    }
  }

  const backgroundCategories = CATEGORIES.filter((c) => c.code !== "WEATHER.FLOOD" && c.code !== "WASTE.CONTAINER_FULL");
  for (let i = 0; i < BACKGROUND_ISSUES; i++) {
    const daysAgo = randInt(0, HISTORY_DAYS);
    const winter = daysAgo <= 25;
    const category = weightedPick(backgroundCategories, (c) => {
      if (c.winterOps) return winter ? 2.5 : 0;
      if (c.code === "ROAD.POTHOLE") return 4;
      if (c.group === "WASTE") return 3;
      if (c.code === "LIGHT.STREETLIGHT") return 3;
      return 1.5;
    });
    const neighbourhood = weightedPick(neighbourhoods, (n) => n.population);
    builder.plan({
      category,
      point: jitter(neighbourhood, 500),
      reportedAt: localTime(daysAgo, randInt(6, 23)),
      delayFactor: randBetween(0.6, 1.6),
      reportsRange: [1, 3],
      recurrenceOf: null,
      mustResolveBefore: null,
      description: null,
      rejectChance: 0.04,
    });
  }

  await builder.persist();

  // Servis bağlamı: sensör ve drone verisi gerçek alım servislerinden geçer (otomasyon dahil)
  const ctx: ServiceContext = {
    prisma,
    storage: new LocalDiskStorage(config.UPLOAD_DIR),
    events: new DomainEventBus(),
    config,
    now: () => new Date(),
  };

  // Akıllı konteynerler ve sensör geçmişi --------------------------------------------
  console.log("🗑️  Akıllı konteynerler ve 48 saatlik sensör geçmişi...");
  const placements = [
    ...CONTAINER_CLUSTERS.flatMap((cl) =>
      Array.from({ length: cl.count }, () => ({ center: cl as LatLng, spread: 80, rate: cl.rate, address: `${cl.name}`, underground: true })),
    ),
    ...neighbourhoods.flatMap((nb) =>
      Array.from({ length: 2 }, () => ({ center: nb as LatLng, spread: 380, rate: [0.7, 2.1] as [number, number], address: `${nb.name} Mah.`, underground: false })),
    ),
  ];
  const finals: SensorReadingInput[] = [];
  const readingRows: Prisma.ContainerReadingCreateManyInput[] = [];
  const containerRows: Prisma.WasteContainerCreateManyInput[] = [];
  const offlineIndex = 7;
  placements.forEach((pl, i) => {
    const id = randomUUID();
    const sensorId = `SNS-${1001 + i}`;
    const point = jitter(pl.center, pl.spread);
    const rate = randBetween(pl.rate[0], pl.rate[1]);
    const threshold = 85;
    containerRows.push({
      id,
      code: `K-${String(i + 1).padStart(3, "0")}`,
      sensorId,
      address: `${pl.address} · ${i % 2 ? "cadde kenarı" : "sokak girişi"}`,
      latitude: point.latitude,
      longitude: point.longitude,
      neighbourhoodId: nearestOf(neighbourhoods, point).id,
      type: pl.underground ? "UNDERGROUND" : i % 5 === 0 ? "RECYCLING" : "DOMESTIC",
      capacityLiters: pl.underground ? 3000 : i % 3 ? 770 : 1100,
      fullThreshold: threshold,
      nearFullThreshold: 70,
    });
    // 48 saat, 30 dakikada bir okuma: gündüz daha hızlı dolar; eşik aşılınca ekip boşaltır
    let fill = randBetween(0, 60);
    const steps = 96;
    const lastStep = i === offlineIndex ? steps - 18 : steps; // bir sensör 9 saattir veri göndermiyor
    let battery = randInt(18, 100);
    for (let k = 0; k <= lastStep; k++) {
      const at = new Date(now.getTime() - (steps - k) * 30 * 60_000 - 60_000);
      const localHour = (at.getUTCHours() + 3) % 24;
      const dayFactor = localHour >= 8 && localHour <= 21 ? 1.35 : 0.35;
      if (k > 0) fill += rate * 0.5 * dayFactor + gaussian() * 0.6;
      if (fill >= threshold + randBetween(4, 14) && k < lastStep - 2) fill = randBetween(2, 8);
      fill = Math.min(100, Math.max(0, fill));
      if (k % 12 === 0) battery = Math.max(5, battery - 1);
      const row = { fillPercent: Math.round(fill), temperatureC: round1(randBetween(-9, 2)), batteryPercent: battery, recordedAt: at };
      if (k === lastStep && i !== offlineIndex) finals.push({ sensorId, ...row });
      else readingRows.push({ containerId: id, source: "SENSOR", ...row });
    }
    if (i === offlineIndex) {
      const row = containerRows[containerRows.length - 1];
      if (row) {
        row.fillPercent = Math.round(fill);
        row.lastReadingAt = new Date(now.getTime() - 9 * HOUR);
        row.batteryPercent = 3;
      }
    }
  });
  await prisma.wasteContainer.createMany({ data: containerRows });
  await chunked(readingRows, (data) => prisma.containerReading.createMany({ data }));
  const ingest = await ingestReadings(ctx, finals);
  console.log(`   ${containerRows.length} konteyner · ${ingest.tasksOpened.length} otomatik toplama görevi açıldı`);

  // Dronelar, görevler ve havadan tespitler ----------------------------------------
  console.log("🚁 Dronelar ve havadan tespitler...");
  const droneIds = new Map<string, string>();
  for (const [i, d] of DRONES.entries()) {
    const route = DRONE_ROUTES.palandoken?.waypoints ?? [];
    const flying = i === 0;
    const pos = flying ? (route[2] ?? DRONE_BASE) : DRONE_BASE;
    const row = await prisma.drone.create({
      data: {
        code: d.code,
        name: d.name,
        model: d.model,
        departmentId: departmentIds.get(d.department) ?? null,
        status: flying ? "IN_FLIGHT" : i === 1 ? "CHARGING" : "IDLE",
        batteryPercent: [64, 38, 100][i] ?? 100,
        latitude: pos.latitude,
        longitude: pos.longitude,
        altitudeM: flying ? 85 : 0,
        headingDeg: flying ? 165 : 0,
        baseLatitude: DRONE_BASE.latitude,
        baseLongitude: DRONE_BASE.longitude,
        lastTelemetryAt: flying ? new Date(now.getTime() - 20_000) : new Date(now.getTime() - 2 * HOUR),
      },
    });
    droneIds.set(d.code, row.id);
  }
  const mission = async (droneCode: string, routeKey: string, status: "IN_PROGRESS" | "COMPLETED", startedAgoMin: number) => {
    const route = must(DRONE_ROUTES[routeKey]);
    return prisma.droneMission.create({
      data: {
        droneId: must(droneIds.get(droneCode)),
        name: route.name,
        purpose: route.purpose,
        waypoints: route.waypoints.map((w) => ({ ...w, altitudeM: 85 })),
        status,
        createdById: operatorId,
        startedAt: new Date(now.getTime() - startedAgoMin * 60_000),
        endedAt: status === "COMPLETED" ? new Date(now.getTime() - (startedAgoMin - 25) * 60_000) : null,
      },
    });
  };
  const winterMission = await mission("DRN-01", "palandoken", "IN_PROGRESS", 12);
  const wasteMission = await mission("DRN-02", "carsi", "COMPLETED", 300);
  const dadaskentMission = await mission("DRN-02", "dadaskent", "COMPLETED", 1500);

  const detectionPlan: Array<{ drone: string; missionId: string | null; type: AerialType; confidence: number; point: LatLng; ago: number; status?: "DISMISSED" | "CONFIRM" }> = [
    { drone: "DRN-01", missionId: winterMission.id, type: "SNOW_ACCUMULATION", confidence: 0.88, point: { latitude: 39.8708, longitude: 41.2781 }, ago: 4 },
    { drone: "DRN-01", missionId: winterMission.id, type: "ROAD_BLOCKED_SNOW", confidence: 0.81, point: { latitude: 39.8657, longitude: 41.2812 }, ago: 2 },
    { drone: "DRN-01", missionId: winterMission.id, type: "ICE", confidence: 0.74, point: { latitude: 39.8851, longitude: 41.2727 }, ago: 8 },
    { drone: "DRN-01", missionId: winterMission.id, type: "ROOF_ICE", confidence: 0.69, point: { latitude: 39.8938, longitude: 41.2702 }, ago: 10 },
    { drone: "DRN-02", missionId: wasteMission.id, type: "CONTAINER_OVERFLOW", confidence: 0.86, point: { latitude: 39.9049, longitude: 41.2793 }, ago: 290 },
    { drone: "DRN-02", missionId: wasteMission.id, type: "LITTERING", confidence: 0.78, point: { latitude: 39.9013, longitude: 41.2828 }, ago: 285 },
    { drone: "DRN-02", missionId: dadaskentMission.id, type: "ILLEGAL_DUMPING", confidence: 0.83, point: { latitude: 39.9268, longitude: 41.2052 }, ago: 1480 },
    { drone: "DRN-02", missionId: dadaskentMission.id, type: "LITTERING", confidence: 0.95, point: { latitude: 39.9231, longitude: 41.2151 }, ago: 1485, status: "CONFIRM" },
    { drone: "DRN-03", missionId: null, type: "TRAFFIC_CONGESTION", confidence: 0.79, point: { latitude: 39.9188, longitude: 41.2699 }, ago: 35 },
    { drone: "DRN-03", missionId: null, type: "FALLEN_TREE", confidence: 0.52, point: { latitude: 39.9125, longitude: 41.2585 }, ago: 140, status: "DISMISSED" },
  ];
  const system = await systemActor(ctx);
  for (const [i, d] of detectionPlan.entries()) {
    const jpeg = await aerialImage(d.type, `${d.type} ${d.confidence.toFixed(2)}`, 7000 + i);
    const image = await processImage({ filename: `${d.drone}.jpg`, buffer: jpeg });
    const imageKey = newImageKey(now, image.extension);
    await ctx.storage.put(imageKey, image.buffer, image.mimeType);
    const det = await prisma.droneDetection.create({
      data: {
        droneId: must(droneIds.get(d.drone)),
        missionId: d.missionId,
        type: d.type,
        confidence: d.confidence,
        latitude: d.point.latitude,
        longitude: d.point.longitude,
        altitudeM: 85,
        imageKey,
        detectedAt: new Date(now.getTime() - d.ago * 60_000),
        status: d.status === "DISMISSED" ? "DISMISSED" : "PENDING_REVIEW",
        note: d.status === "DISMISSED" ? "Reddedildi: gölge yanlış algılandı" : null,
        reviewedById: d.status === "DISMISSED" ? operatorId : null,
      },
    });
    if (d.status === "CONFIRM") await confirmDetection(ctx, system, det.id, { auto: true });
  }

  const counts = await Promise.all([
    prisma.issue.count(),
    prisma.report.count(),
    prisma.issue.count({ where: { status: { in: ["NEW", "VERIFIED", "ASSIGNED", "IN_PROGRESS", "ON_HOLD", "REOPENED"] } } }),
    prisma.issue.count({ where: { recurrenceOfId: { not: null } } }),
    prisma.issue.count({ where: { slaBreached: true } }),
  ]);
  console.log(`
✅ Seed tamamlandı (${config.CITY_NAME})
   Sorun kaydı ............ ${counts[0]}
   Vatandaş bildirimi ..... ${counts[1]}
   Açık kayıt ............. ${counts[2]}
   Tekrarlayan (kronik) ... ${counts[3]}
   SLA ihlali ............. ${counts[4]}

🔑 Demo hesapları (şifre: ${DEMO_PASSWORD})
   admin@kentgoz.test · operator@kentgoz.test · analist@kentgoz.test
   mudur.fen@kentgoz.test · mudur.eski@kentgoz.test · mudur.temizlik@kentgoz.test ...
   saha1.1@kentgoz.test (Asfalt Ekibi 1) · saha9.1@kentgoz.test (Aydınlatma) ...
   vatandas1@kentgoz.test … vatandas30@kentgoz.test
`);
}

// ─────────────────────────────────────────────────────────────
// Sorun planlayıcı — gerçekçi yaşam döngüsü üretir
// ─────────────────────────────────────────────────────────────

interface PlannedIssue {
  id: string;
  trackingCode: string;
  resolvedAt: Date | null;
  recurrenceIndex: number;
  point: LatLng;
}

interface BuilderDeps {
  categoryIds: Map<string, string>;
  departmentIds: Map<string, string>;
  neighbourhoods: Array<{ id: string; name: string; district: string; latitude: number; longitude: number }>;
  teams: Array<{ id: string; department: string; district: string | null; name: string }>;
  teamAgents: Map<string, string[]>;
  citizenIds: string[];
  operatorId: string;
  alertAt: (t: Date) => { id: string; severity: AlertSeverity } | null;
  slaFor: (c: CategorySeed, p: Priority) => { responseMinutes: number; resolveMinutes: number };
  cameras: Array<{ id: string; latitude: number; longitude: number }>;
}

interface PlanInput {
  category: CategorySeed;
  point: LatLng;
  reportedAt: Date;
  delayFactor: number;
  reportsRange: [number, number];
  recurrenceOf: PlannedIssue | null;
  mustResolveBefore: Date | null;
  description: string | null;
  rejectChance?: number;
  forceOpen?: boolean;
}

class IssueBuilder {
  private readonly issues: Prisma.IssueCreateManyInput[] = [];
  private readonly reports: Prisma.ReportCreateManyInput[] = [];
  private readonly supports: Prisma.IssueSupportCreateManyInput[] = [];
  private readonly history: Prisma.IssueStatusHistoryCreateManyInput[] = [];
  private readonly assignments: Prisma.AssignmentCreateManyInput[] = [];
  private readonly notifications: Prisma.NotificationCreateManyInput[] = [];

  constructor(private readonly deps: BuilderDeps) {}

  plan(input: PlanInput): PlannedIssue {
    const { category, point, reportedAt } = input;
    const id = randomUUID();
    const trackingCode = generateTrackingCode(reportedAt);
    const neighbourhood = this.nearestNeighbourhood(point);
    const nearCriticalFacility = CRITICAL_FACILITIES.some((f) => haversineMeters(f, point) <= config.CRITICAL_FACILITY_RADIUS_M);
    const alert = category.isWeatherSensitive ? this.deps.alertAt(reportedAt) : null;
    const recurrenceOf =
      input.recurrenceOf?.resolvedAt && reportedAt.getTime() - input.recurrenceOf.resolvedAt.getTime() <= config.RECURRENCE_WINDOW_DAYS * DAY
        ? input.recurrenceOf
        : null;
    const recurrenceIndex = recurrenceOf ? recurrenceOf.recurrenceIndex + 1 : 0;

    // Bildirimler (ilk bildirim + birleştirilenler)
    const reportCount = randInt(input.reportsRange[0], input.reportsRange[1]);
    const reporters = sample(this.deps.citizenIds, reportCount);
    const urgencies = reporters.map(() => (category.baseWeight >= 8 ? randInt(2, 3) : randInt(1, 3)));
    const supporters = sample(
      this.deps.citizenIds.filter((c) => !reporters.includes(c)),
      randInt(0, Math.min(6, reportCount * 2)),
    );

    // Kış operasyonu: ulaşım etkisi; kameranın gördüğü bölgedeyse kayıt kamera izleme merkezinden açılmış olabilir
    const mobilityImpact = category.winterOps && !category.code.includes("ROOF") && !category.code.includes("ICICLE")
      ? pick([MobilityImpact.SLOWED, MobilityImpact.PEDESTRIAN_DIFFICULT, MobilityImpact.VEHICLE_DIFFICULT, MobilityImpact.VEHICLE_DIFFICULT, MobilityImpact.BLOCKED])
      : null;
    const nearCamera = this.deps.cameras.find((c) => haversineMeters(c, point) <= 300) ?? null;
    const fromCamera = nearCamera !== null && category.group === "WEATHER" && rand() < 0.45;
    if (fromCamera) reporters[0] = this.deps.operatorId;

    // Vatandaş açıklamaları ve akıllı sınıflandırma (1–10 aciliyet)
    const pool = DESCRIPTIONS[category.code] ?? [];
    const reportTexts = reporters.map((_, index) =>
      index === 0 ? (pool.length > 0 && rand() < 0.85 ? pick(pool) : input.description) : pool.length > 0 && rand() < 0.4 ? pick(pool) : null,
    );
    const triages = reportTexts.map((text) =>
      triage({ text, category: { code: category.code, baseWeight: category.baseWeight, winterOps: category.winterOps ?? false } }),
    );
    const urgencyScore = Math.max(...triages.map((t) => t.score));

    const priority = computePriority({
      urgencyScore,
      categoryBaseWeight: category.baseWeight,
      reportCount,
      supportCount: supporters.length,
      averageCitizenUrgency: urgencies.reduce((a, b) => a + b, 0) / urgencies.length,
      nearCriticalFacility,
      weatherAlertSeverity: alert?.severity ?? null,
      recurrenceIndex,
      mobilityImpact,
    });
    const policy = this.deps.slaFor(category, priority.priority);
    const due = computeSlaDueDates(reportedAt, policy);

    // Çözüm süresi: medyanı SLA'nın ~%55'i olan log-normal dağılım × senaryo gecikme katsayısı
    const durationMs = policy.resolveMinutes * 60_000 * input.delayFactor * Math.exp(Math.log(0.55) + 0.6 * gaussian());
    let resolvedAt: Date | null = new Date(reportedAt.getTime() + Math.max(45 * 60_000, durationMs));
    if (input.mustResolveBefore && resolvedAt >= input.mustResolveBefore) {
      resolvedAt = new Date(Math.max(reportedAt.getTime() + HOUR, input.mustResolveBefore.getTime() - randInt(6, 30) * HOUR));
    }
    if (resolvedAt > now || input.forceOpen) resolvedAt = null;

    const rejected = rand() < (input.rejectChance ?? 0);
    const departmentId = must(this.deps.departmentIds.get(category.department));
    const team = this.pickTeam(category.department, neighbourhood.district);
    const agent = pick(must(this.deps.teamAgents.get(team.id)));
    const lifetime = (resolvedAt ?? now).getTime() - reportedAt.getTime();
    const at = (fraction: number): Date => new Date(reportedAt.getTime() + lifetime * fraction);

    let status: IssueStatus;
    let verifiedAt: Date | null = null;
    let assignedAt: Date | null = null;
    let startedAt: Date | null = null;
    let closedAt: Date | null = null;
    const ageHours = (now.getTime() - reportedAt.getTime()) / HOUR;

    if (rejected) {
      status = IssueStatus.REJECTED;
      resolvedAt = null;
    } else if (resolvedAt) {
      verifiedAt = at(0.05);
      assignedAt = at(0.12);
      startedAt = at(0.3);
      const closeAt = new Date(resolvedAt.getTime() + 3 * DAY);
      if (closeAt < now) {
        status = IssueStatus.CLOSED;
        closedAt = closeAt;
      } else {
        status = IssueStatus.RESOLVED;
      }
    } else if (ageHours < 3) {
      status = IssueStatus.NEW;
    } else if (ageHours < 10) {
      status = IssueStatus.VERIFIED;
      verifiedAt = new Date(reportedAt.getTime() + randInt(20, 120) * 60_000);
    } else {
      verifiedAt = new Date(reportedAt.getTime() + randInt(20, 120) * 60_000);
      assignedAt = new Date(verifiedAt.getTime() + randInt(10, 240) * 60_000);
      if (rand() < 0.55) {
        status = IssueStatus.IN_PROGRESS;
        startedAt = new Date(assignedAt.getTime() + randInt(1, 10) * HOUR);
        if (startedAt > now) startedAt = new Date(now.getTime() - 30 * 60_000);
      } else {
        status = IssueStatus.ASSIGNED;
      }
    }

    const isOpen = resolvedAt === null && !rejected;
    const slaBreached = resolvedAt ? resolvedAt > due.slaResolveDue : isOpen && now > due.slaResolveDue;

    this.issues.push({
      id,
      trackingCode,
      categoryId: must(this.deps.categoryIds.get(category.code)),
      status,
      priority: priority.priority,
      priorityScore: priority.score,
      title: `${category.nameTr} — ${neighbourhood.name}`,
      description: input.description,
      latitude: point.latitude,
      longitude: point.longitude,
      ...h3Indexes(point),
      neighbourhoodId: neighbourhood.id,
      departmentId,
      assignedTeamId: assignedAt ? team.id : null,
      reportCount,
      supportCount: supporters.length,
      recurrenceOfId: recurrenceOf?.id ?? null,
      recurrenceIndex,
      weatherAlertId: alert?.id ?? null,
      nearCriticalFacility,
      resolutionNote: resolvedAt ? resolutionNoteFor(category) : null,
      resolutionActions: resolvedAt && category.winterOps ? actionsFor(category) : [],
      mobilityImpact,
      urgencyScore,
      originChannel: fromCamera ? ReportChannel.CAMERA : ReportChannel.WEB,
      resolvedById: resolvedAt ? agent : null,
      firstReportedAt: reportedAt,
      lastReportedAt: reportedAt,
      verifiedAt,
      assignedAt,
      startedAt,
      resolvedAt,
      closedAt,
      ...due,
      slaBreached,
      createdAt: reportedAt,
    });

    // Bildirim satırları
    const reportWindowEnd = Math.min((resolvedAt ?? now).getTime(), reportedAt.getTime() + 3 * DAY);
    let lastReportedAt = reportedAt;
    reporters.forEach((reporterId, index) => {
      const createdAt =
        index === 0 ? reportedAt : new Date(randBetween(reportedAt.getTime(), Math.max(reportedAt.getTime() + 60_000, reportWindowEnd)));
      if (createdAt > lastReportedAt) lastReportedAt = createdAt;
      const reportPoint = index === 0 ? point : jitter(point, Math.min(20, category.dedupRadiusM / 3));
      this.reports.push({
        issueId: id,
        reporterId,
        isAnonymous: rand() < 0.1,
        categoryId: must(this.deps.categoryIds.get(category.code)),
        description: reportTexts[index] ?? null,
        aiUrgency: triages[index]?.score ?? null,
        aiSignals: (triages[index]?.signals ?? []).map((s) => ({ label: s.label, kind: s.kind, points: s.points })),
        latitude: reportPoint.latitude,
        longitude: reportPoint.longitude,
        locationAccuracyM: round1(randBetween(4, 35)),
        locationSource: rand() < 0.7 ? LocationSource.GPS : LocationSource.MAP_PICK,
        citizenUrgency: urgencies[index] ?? 2,
        channel: index === 0 && fromCamera ? ReportChannel.CAMERA : rand() < 0.08 ? ReportChannel.OPERATOR_PHONE : ReportChannel.WEB,
        cameraId: index === 0 && fromCamera ? (nearCamera?.id ?? null) : null,
        mobilityImpact,
        wasMerged: index > 0,
        mergeDistanceM: index > 0 ? round1(haversineMeters(point, reportPoint)) : null,
        createdAt,
      });
    });
    const issueRow = this.issues[this.issues.length - 1];
    if (issueRow) issueRow.lastReportedAt = lastReportedAt;

    for (const userId of supporters) {
      this.supports.push({ issueId: id, userId, createdAt: new Date(randBetween(reportedAt.getTime(), reportWindowEnd)) });
    }

    // Durum tarihçesi ve atama
    const push = (from: IssueStatus | null, to: IssueStatus, createdAt: Date, changedBy: string, note: string | null = null) =>
      this.history.push({ issueId: id, fromStatus: from, toStatus: to, changedBy, createdAt, note });
    push(null, IssueStatus.NEW, reportedAt, must(reporters[0]));
    if (rejected) push(IssueStatus.NEW, IssueStatus.REJECTED, new Date(reportedAt.getTime() + 2 * HOUR), this.deps.operatorId, "Mükerrer / asılsız bildirim.");
    if (verifiedAt) push(IssueStatus.NEW, IssueStatus.VERIFIED, verifiedAt, this.deps.operatorId);
    if (assignedAt) {
      push(IssueStatus.VERIFIED, IssueStatus.ASSIGNED, assignedAt, this.deps.operatorId, `${team.name} ekibine atandı.`);
      this.assignments.push({ issueId: id, teamId: team.id, assignedById: this.deps.operatorId, assignedAt });
    }
    if (startedAt) push(IssueStatus.ASSIGNED, IssueStatus.IN_PROGRESS, startedAt, agent);
    if (resolvedAt) {
      push(IssueStatus.IN_PROGRESS, IssueStatus.RESOLVED, resolvedAt, agent, resolutionNoteFor(category));
      if (now.getTime() - resolvedAt.getTime() < 10 * DAY) {
        for (const userId of new Set([...reporters, ...supporters])) {
          this.notifications.push({
            userId,
            type: NotificationType.ISSUE_RESOLVED,
            title: "Bildirdiğiniz sorun çözüldü",
            body: `${trackingCode} numaralı bildiriminiz çözüldü.`,
            payload: { issueId: id, trackingCode },
            createdAt: resolvedAt,
          });
        }
      }
    }
    if (closedAt) push(IssueStatus.RESOLVED, IssueStatus.CLOSED, closedAt, this.deps.operatorId, "Vatandaş itirazı olmadan kapatıldı.");

    return { id, trackingCode, resolvedAt, recurrenceIndex, point };
  }

  async persist(): Promise<void> {
    await chunked(this.issues, (data) => prisma.issue.createMany({ data }));
    await chunked(this.reports, (data) => prisma.report.createMany({ data }));
    await chunked(this.supports, (data) => prisma.issueSupport.createMany({ data, skipDuplicates: true }));
    await chunked(this.history, (data) => prisma.issueStatusHistory.createMany({ data }));
    await chunked(this.assignments, (data) => prisma.assignment.createMany({ data }));
    await chunked(this.notifications, (data) => prisma.notification.createMany({ data }));
  }

  private nearestNeighbourhood(point: LatLng) {
    let best = must(this.deps.neighbourhoods[0]);
    let bestDistance = Number.POSITIVE_INFINITY;
    for (const n of this.deps.neighbourhoods) {
      const d = haversineMeters(n, point);
      if (d < bestDistance) {
        best = n;
        bestDistance = d;
      }
    }
    return best;
  }

  private pickTeam(department: string, district: string) {
    const candidates = this.deps.teams.filter((t) => t.department === department);
    const local = candidates.filter((t) => t.district === district);
    return pick(local.length > 0 ? local : candidates);
  }
}

// ─────────────────────────────────────────────────────────────
// Yardımcılar
// ─────────────────────────────────────────────────────────────

/** Erzurum aylık ortalama sıcaklıkları (°C) üzerinden doğrusal enterpolasyon */
function erzurumMeanTemperature(date: Date): number {
  const monthly = [-8.6, -7.1, -1.5, 5.6, 10.5, 15.0, 19.6, 19.4, 14.6, 8.1, 1.2, -5.2];
  const month = date.getUTCMonth();
  const next = (month + 1) % 12;
  const fraction = (date.getUTCDate() - 1) / 30;
  return (monthly[month] ?? 0) * (1 - fraction) + (monthly[next] ?? 0) * fraction;
}

function actionsFor(category: CategorySeed): ResolutionAction[] {
  if (category.code.includes("ROOF") || category.code.includes("ICICLE")) return [ResolutionAction.SAFETY_CORDON, ResolutionAction.ICICLE_REMOVAL, ResolutionAction.ROOF_SNOW_REMOVAL];
  if (category.code.includes("ICE")) return [ResolutionAction.SALTING, ResolutionAction.GRITTING];
  return [ResolutionAction.SNOW_PLOWING, ResolutionAction.SALTING, ...(rand() < 0.4 ? [ResolutionAction.SNOW_HAULING] : [])];
}

function nearestOf<T extends { latitude: number; longitude: number }>(items: readonly T[], p: LatLng): T {
  let best = must(items[0]);
  for (const item of items) if (haversineMeters(item, p) < haversineMeters(best, p)) best = item;
  return best;
}

function resolutionNoteFor(category: CategorySeed): string {
  const notes: Record<string, string> = {
    INFRASTRUCTURE: "Arızalı hat bölümü değiştirildi, hat basınç testi yapıldı.",
    WASTE: "Alan temizlendi, konteyner boşaltılıp dezenfekte edildi.",
    ROAD: "Bozulan bölüm kesilerek sıcak asfalt ile yamandı.",
    LIGHTING: "Armatür ve sigorta değiştirildi, aydınlatma test edildi.",
    PARKS: "Hasarlı ekipman sökülüp yenisiyle değiştirildi.",
    WEATHER: category.code.includes("ROOF") || category.code.includes("ICICLE")
      ? "Alan şeritle kapatıldı, saçak buzları ve çatıdaki kar kütlesi merdivenli araçla indirildi."
      : category.code.includes("SNOW") || category.code.includes("ICE")
        ? "Yol küreme aracıyla açıldı, tuzlama yapıldı; yaya geçitlerine kum serpildi."
        : "Bölgeye müdahale edildi; tahliye çalışması tamamlandı.",
    OTHER: "Gerekli müdahale yapıldı.",
  };
  return notes[category.group] ?? "Gerekli müdahale yapıldı.";
}

async function chunked<T>(items: T[], insert: (chunk: T[]) => Promise<unknown>, size = 500): Promise<void> {
  for (let i = 0; i < items.length; i += size) await insert(items.slice(i, i + size));
}

function must<T>(value: T | undefined | null): T {
  if (value === undefined || value === null) throw new Error("Seed verisi tutarsız: beklenen kayıt bulunamadı.");
  return value;
}

const round1 = (value: number): number => Math.round(value * 10) / 10;

main()
  .catch((error: unknown) => {
    console.error("❌ Seed başarısız:", error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
