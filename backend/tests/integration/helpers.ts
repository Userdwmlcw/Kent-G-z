import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import sharp from "sharp";
import { config } from "../../src/config/env.ts";
import type { PrismaClient } from "../../src/generated/prisma/client.ts";
import { CategoryGroup, UserRole } from "../../src/generated/prisma/enums.ts";
import { DomainEventBus } from "../../src/lib/domain-events.ts";
import { createPrismaClient } from "../../src/lib/prisma.ts";
import type { Actor, ServiceContext } from "../../src/lib/service-context.ts";
import { LocalDiskStorage } from "../../src/modules/media/storage.ts";

/** Erzurum, Cumhuriyet Caddesi civarı */
export const BASE_POINT = { latitude: 39.9058, longitude: 41.2745 };

export interface TestEnv {
  prisma: PrismaClient;
  ctx: ServiceContext;
  uploadDir: string;
  clock: { now: Date };
  close: () => Promise<void>;
}

export async function createTestEnv(): Promise<TestEnv> {
  const prisma = createPrismaClient(config.DATABASE_URL);
  const uploadDir = await mkdtemp(path.join(tmpdir(), "kentgoz-test-"));
  const clock = { now: new Date("2026-12-01T09:00:00Z") };
  const ctx: ServiceContext = {
    prisma,
    storage: new LocalDiskStorage(uploadDir),
    events: new DomainEventBus(),
    config,
    now: () => new Date(clock.now),
  };
  return {
    prisma,
    ctx,
    uploadDir,
    clock,
    close: async () => {
      await prisma.$disconnect();
      await rm(uploadDir, { recursive: true, force: true });
    },
  };
}

export async function resetDatabase(prisma: PrismaClient): Promise<void> {
  const tables = await prisma.$queryRaw<Array<{ tablename: string }>>`
    SELECT tablename FROM pg_tables
    WHERE schemaname = 'public' AND tablename NOT IN ('_prisma_migrations', 'spatial_ref_sys')`;
  await prisma.$executeRawUnsafe(`TRUNCATE TABLE ${tables.map((t) => `"${t.tablename}"`).join(", ")} CASCADE`);
}

export interface Fixtures {
  departmentId: string;
  otherDepartmentId: string;
  potholeCategoryId: string;
  lightCategoryId: string;
  parkCategoryId: string;
  snowCategoryId: string;
  snowDepartmentId: string;
  snowTeamId: string;
  snowAgent: Actor;
  cameraId: string;
  teamId: string;
  otherTeamId: string;
  operator: Actor;
  manager: Actor;
  agent: Actor;
  outsiderAgent: Actor;
  citizens: Actor[];
}

let emailCounter = 0;

async function createUser(prisma: PrismaClient, role: UserRole, departmentId: string | null = null): Promise<Actor> {
  emailCounter++;
  const user = await prisma.user.create({
    data: {
      email: `user${emailCounter}-${Date.now()}@test.local`,
      // Servis testlerinde giriş yapılmaz; HTTP testleri kendi şifreli kullanıcısını oluşturur
      passwordHash: "unused",
      fullName: `Test ${role}`,
      role,
      departmentId,
      emailVerifiedAt: new Date("2026-01-01"),
      kvkkConsentAt: new Date("2026-01-01"),
    },
  });
  return { id: user.id, role: user.role, departmentId: user.departmentId };
}

export async function seedFixtures(prisma: PrismaClient): Promise<Fixtures> {
  const district = await prisma.district.create({ data: { code: "YAKUTIYE", name: "Yakutiye" } });
  await prisma.neighbourhood.create({
    data: { districtId: district.id, name: "Lalapaşa", latitude: 39.9063, longitude: 41.2735, population: 9800 },
  });
  await prisma.neighbourhood.create({
    data: { districtId: district.id, name: "Dadaşkent", latitude: 39.9195, longitude: 41.2235, population: 38000 },
  });
  const department = await prisma.department.create({ data: { code: "FEN", name: "Fen İşleri" } });
  const other = await prisma.department.create({ data: { code: "AYDINLATMA", name: "Aydınlatma" } });
  const park = await prisma.department.create({ data: { code: "PARK", name: "Park ve Bahçeler" } });

  const pothole = await prisma.category.create({
    data: {
      code: "ROAD.POTHOLE",
      group: CategoryGroup.ROAD,
      nameTr: "Yol çukuru",
      nameEn: "Pothole",
      defaultDepartmentId: department.id,
      baseWeight: 7,
      dedupRadiusM: 50,
    },
  });
  const light = await prisma.category.create({
    data: {
      code: "LIGHT.STREETLIGHT",
      group: CategoryGroup.LIGHTING,
      nameTr: "Yanmayan sokak lambası",
      nameEn: "Streetlight out",
      defaultDepartmentId: other.id,
      baseWeight: 5,
      dedupRadiusM: 50,
    },
  });
  const parkCategory = await prisma.category.create({
    data: {
      code: "PARK.PLAYGROUND",
      group: CategoryGroup.PARKS,
      nameTr: "Hasarlı oyun grubu",
      nameEn: "Damaged playground",
      defaultDepartmentId: park.id,
      baseWeight: 4,
      mergeEnabled: false,
    },
  });

  const afet = await prisma.department.create({ data: { code: "AFET", name: "Karla Mücadele" } });
  const snow = await prisma.category.create({
    data: {
      code: "WEATHER.SNOW_ACCUMULATION",
      group: CategoryGroup.WEATHER,
      nameTr: "Yoğun kar birikimi",
      nameEn: "Heavy snow",
      defaultDepartmentId: afet.id,
      baseWeight: 8,
      dedupRadiusM: 100,
      isWeatherSensitive: true,
      winterOps: true,
    },
  });
  const snowTeam = await prisma.team.create({ data: { departmentId: afet.id, name: "Karla Mücadele Ekibi 1" } });
  const camera = await prisma.camera.create({
    data: { code: "KAM-T1", name: "Test Kamerası", latitude: 39.9058, longitude: 41.2745, streamType: "SIMULATED", simulationProfile: "snow_heavy" },
  });

  const team = await prisma.team.create({ data: { departmentId: department.id, name: "Asfalt Ekibi 1" } });
  const otherTeam = await prisma.team.create({ data: { departmentId: other.id, name: "Aydınlatma Ekibi" } });

  const operator = await createUser(prisma, UserRole.OPERATOR);
  const manager = await createUser(prisma, UserRole.DEPT_MANAGER, department.id);
  const agent = await createUser(prisma, UserRole.FIELD_AGENT, department.id);
  const outsiderAgent = await createUser(prisma, UserRole.FIELD_AGENT, other.id);
  await prisma.teamMember.create({ data: { teamId: team.id, userId: agent.id, isLead: true } });
  await prisma.teamMember.create({ data: { teamId: otherTeam.id, userId: outsiderAgent.id } });
  const snowAgent = await createUser(prisma, UserRole.FIELD_AGENT, afet.id);
  await prisma.teamMember.create({ data: { teamId: snowTeam.id, userId: snowAgent.id } });

  const citizens: Actor[] = [];
  for (let i = 0; i < 8; i++) citizens.push(await createUser(prisma, UserRole.CITIZEN));

  return {
    departmentId: department.id,
    otherDepartmentId: other.id,
    potholeCategoryId: pothole.id,
    lightCategoryId: light.id,
    parkCategoryId: parkCategory.id,
    snowCategoryId: snow.id,
    snowDepartmentId: afet.id,
    snowTeamId: snowTeam.id,
    snowAgent,
    cameraId: camera.id,
    teamId: team.id,
    otherTeamId: otherTeam.id,
    operator,
    manager,
    agent,
    outsiderAgent,
    citizens,
  };
}

/** EXIF içeren küçük bir JPEG üretir (konum bilgisi silinmeli) */
export async function makeJpeg(color = "#ff8800"): Promise<Buffer> {
  return sharp({ create: { width: 64, height: 48, channels: 3, background: color } })
    .jpeg()
    .withExif({ IFD0: { Make: "TestPhone", Model: "GPS-Leak 3000" } })
    .toBuffer();
}

export function must<T>(value: T | null | undefined): T {
  if (value === null || value === undefined) throw new Error("Beklenen değer yok");
  return value;
}
