import { Prisma } from "../../generated/prisma/client.ts";
import { IssueStatus, ReadingSource, ReportChannel } from "../../generated/prisma/enums.ts";
import { AppError, notFound } from "../../lib/errors.ts";
import { haversineMeters } from "../../lib/geo.ts";
import type { Actor, ServiceContext } from "../../lib/service-context.ts";
import { rankTeamsForPoint } from "../dispatch/dispatch.service.ts";
import { isOpenStatus, OPEN_STATUSES } from "../issues/issue-status.ts";
import { systemActor } from "../iot/system-actor.ts";
import { createStaffReport, type StaffReportResult } from "../operations/operations.service.ts";

/**
 * AKILLI ATIK YÖNETİMİ
 *
 *  1. Konteyner sensörleri (ultrasonik doluluk + sıcaklık + pil) ağ geçidi üzerinden veri gönderir.
 *  2. Son boşaltmadan bu yana okumalara doğrusal regresyon uygulanıp dolma hızı (%/sa) ve tahmini
 *     dolma zamanı hesaplanır. Doluluk %30'dan fazla düşerse konteyner boşaltılmış sayılır.
 *  3. Doluluk eşiği (vars. %85) aşılınca — ya da "yakında dolu" eşiği (vars. %70) aşılmış ve
 *     PREDICTIVE_DISPATCH_HOURS içinde dolacaksa, yani TAŞMADAN ÖNCE — toplama görevi açılır ve
 *     en uygun temizlik ekibine otomatik atanır. Yakındaki dolmak üzere olan konteynerler aynı
 *     tura önerilir.
 *  4. Konteyner dışına / yol kenarına çöp bildirimi geldiğinde yakındaki konteyner doluysa hemen
 *     toplama açılır (taşmadan kaynaklı kirlilik zinciri kırılır); tekrarlayan kirlilik noktaları
 *     analizle kapasite, sıklık veya denetim önerisine çevrilir.
 */

export const CONTAINER_FULL_CODE = "WASTE.CONTAINER_FULL";
export const LITTERING_CODES = new Set(["WASTE.LITTERING", "WASTE.CONTAINER_OVERFLOW", "WASTE.ILLEGAL_DUMPING"]);
const SAME_ROUTE_RADIUS_M = 400;
const LITTER_LINK_RADIUS_M = 40;
const OFFLINE_AFTER_HOURS = 6;
const HOUR = 3_600_000;
const DAY = 24 * HOUR;

export type ContainerState = "OK" | "NEAR_FULL" | "FULL" | "OFFLINE";

// ── Saf hesaplar ──────────────────────────────────────────────────

/** En küçük kareler eğimi (%/saat); en az 2 okuma ve 30 dk aralık gerekir */
export function estimateFillRate(readings: ReadonlyArray<{ fillPercent: number; recordedAt: Date }>): number | null {
  if (readings.length < 2) return null;
  const t0 = readings[0]?.recordedAt.getTime() ?? 0;
  const xs = readings.map((r) => (r.recordedAt.getTime() - t0) / HOUR);
  const ys = readings.map((r) => r.fillPercent);
  const span = (xs[xs.length - 1] ?? 0) - (xs[0] ?? 0);
  if (span < 0.5) return null;
  const mx = xs.reduce((a, b) => a + b, 0) / xs.length;
  const my = ys.reduce((a, b) => a + b, 0) / ys.length;
  let num = 0;
  let den = 0;
  for (let i = 0; i < xs.length; i++) {
    num += ((xs[i] ?? 0) - mx) * ((ys[i] ?? 0) - my);
    den += ((xs[i] ?? 0) - mx) ** 2;
  }
  return den === 0 ? null : Math.round((num / den) * 100) / 100;
}

export function predictFullAt(fill: number, threshold: number, ratePerHour: number | null, at: Date): Date | null {
  if (fill >= threshold) return at;
  if (ratePerHour === null || ratePerHour < 0.2) return null;
  return new Date(at.getTime() + ((threshold - fill) / ratePerHour) * HOUR);
}

export function containerState(
  c: { fillPercent: number; fullThreshold: number; nearFullThreshold: number; lastReadingAt: Date | null },
  now: Date,
): ContainerState {
  if (!c.lastReadingAt || now.getTime() - c.lastReadingAt.getTime() > OFFLINE_AFTER_HOURS * HOUR) return "OFFLINE";
  if (c.fillPercent >= c.fullThreshold) return "FULL";
  if (c.fillPercent >= c.nearFullThreshold) return "NEAR_FULL";
  return "OK";
}

/** Toplama görevi tetiklenmeli mi? Doluysa ya da yakında dolu + kısa sürede dolacaksa */
export function shouldDispatch(
  c: { fillPercent: number; fullThreshold: number; nearFullThreshold: number; predictedFullAt: Date | null },
  now: Date,
  predictiveHours: number,
): { dispatch: boolean; reason: string } {
  if (c.fillPercent >= c.fullThreshold) return { dispatch: true, reason: `doluluk eşiği (%${c.fullThreshold}) aşıldı` };
  if (
    c.fillPercent >= c.nearFullThreshold &&
    c.predictedFullAt &&
    c.predictedFullAt.getTime() - now.getTime() <= predictiveHours * HOUR
  ) {
    const mins = Math.max(0, Math.round((c.predictedFullAt.getTime() - now.getTime()) / 60_000));
    return { dispatch: true, reason: `taşmadan önce önleyici toplama — ~${mins < 60 ? `${mins} dk` : `${Math.round(mins / 60)} sa`} içinde dolacak` };
  }
  return { dispatch: false, reason: "" };
}

// ── Sensör verisi alımı ───────────────────────────────────────────

export interface SensorReadingInput {
  sensorId: string;
  fillPercent: number;
  temperatureC?: number | undefined;
  batteryPercent?: number | undefined;
  recordedAt?: Date | undefined;
}

export interface IngestResult {
  accepted: number;
  duplicates: number;
  unknownSensors: string[];
  tasksOpened: Array<{ containerCode: string; trackingCode: string; team: string | null; reason: string }>;
}

export async function ingestReadings(ctx: ServiceContext, items: readonly SensorReadingInput[]): Promise<IngestResult> {
  const now = ctx.now();
  const sensorIds = [...new Set(items.map((i) => i.sensorId))];
  const containers = await ctx.prisma.wasteContainer.findMany({ where: { sensorId: { in: sensorIds }, isActive: true } });
  const bySensor = new Map(containers.map((c) => [c.sensorId, c]));
  const result: IngestResult = { accepted: 0, duplicates: 0, unknownSensors: [], tasksOpened: [] };
  const touched = new Set<string>();

  // Sensör başına zaman sırasıyla işlenir
  const sorted = [...items].sort((a, b) => (a.recordedAt ?? now).getTime() - (b.recordedAt ?? now).getTime());
  for (const item of sorted) {
    const container = bySensor.get(item.sensorId);
    if (!container) {
      if (!result.unknownSensors.includes(item.sensorId)) result.unknownSensors.push(item.sensorId);
      continue;
    }
    const recordedAt = item.recordedAt ?? now;
    if (recordedAt.getTime() > now.getTime() + 5 * 60_000) continue; // gelecekten gelen saat hatalı
    const fill = Math.round(Math.min(100, Math.max(0, item.fillPercent)));
    try {
      await ctx.prisma.containerReading.create({
        data: {
          containerId: container.id,
          fillPercent: fill,
          temperatureC: item.temperatureC ?? null,
          batteryPercent: item.batteryPercent ?? null,
          source: ReadingSource.SENSOR,
          recordedAt,
        },
      });
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
        result.duplicates++;
        continue;
      }
      throw error;
    }
    result.accepted++;
    // Eski tarihli (geç gelen) okuma güncel durumu ezmesin
    if (container.lastReadingAt && recordedAt < container.lastReadingAt) continue;

    const emptied = fill <= container.fillPercent - 30;
    const lastEmptiedAt = emptied ? recordedAt : container.lastEmptiedAt;
    const since = lastEmptiedAt ?? new Date(recordedAt.getTime() - 2 * DAY);
    const window = await ctx.prisma.containerReading.findMany({
      where: { containerId: container.id, recordedAt: { gte: since, lte: recordedAt } },
      orderBy: { recordedAt: "asc" },
      take: 200,
      select: { fillPercent: true, recordedAt: true },
    });
    const rate = estimateFillRate(window);
    const predicted = predictFullAt(fill, container.fullThreshold, rate, recordedAt);
    const updated = await ctx.prisma.wasteContainer.update({
      where: { id: container.id },
      data: {
        fillPercent: fill,
        temperatureC: item.temperatureC ?? container.temperatureC,
        batteryPercent: item.batteryPercent ?? container.batteryPercent,
        lastReadingAt: recordedAt,
        lastEmptiedAt,
        fillRatePerHour: rate,
        predictedFullAt: predicted,
      },
    });
    bySensor.set(item.sensorId, updated);
    touched.add(container.id);
  }

  for (const id of touched) {
    const opened = await evaluateContainer(ctx, id);
    if (opened) result.tasksOpened.push(opened);
  }
  return result;
}

// ── Toplama görevi ────────────────────────────────────────────────

async function clearStaleTask(ctx: ServiceContext, containerId: string, activeIssueId: string | null): Promise<boolean> {
  if (!activeIssueId) return false;
  const issue = await ctx.prisma.issue.findUnique({ where: { id: activeIssueId }, select: { status: true } });
  if (issue && isOpenStatus(issue.status)) return true;
  await ctx.prisma.wasteContainer.update({ where: { id: containerId }, data: { activeIssueId: null } });
  return false;
}

/** Konteynerin durumunu değerlendirir; gerekiyorsa toplama görevi açar */
export async function evaluateContainer(
  ctx: ServiceContext,
  containerId: string,
): Promise<IngestResult["tasksOpened"][number] | null> {
  const c = await ctx.prisma.wasteContainer.findUnique({ where: { id: containerId } });
  if (!c) return null;
  if (await clearStaleTask(ctx, c.id, c.activeIssueId)) return null;
  const decision = shouldDispatch(c, ctx.now(), ctx.config.PREDICTIVE_DISPATCH_HOURS);
  if (!decision.dispatch) return null;
  const actor = await systemActor(ctx);
  const result = await openCollectionTask(ctx, actor, c.id, decision.reason, ctx.config.AUTO_DISPATCH_FULL_CONTAINERS ? "auto" : null);
  return {
    containerCode: c.code,
    trackingCode: result.report.issue.trackingCode,
    team: result.assignment?.issue.assignedTeam?.name ?? null,
    reason: decision.reason,
  };
}

/**
 * Toplama görevi aç. `teamId`: "auto" → en uygun ekip, belirli kimlik → o ekip, null → atamasız.
 * Açıklamaya aynı turda boşaltılması önerilen yakındaki konteynerler eklenir.
 */
export async function openCollectionTask(
  ctx: ServiceContext,
  actor: Actor,
  containerId: string,
  reason: string,
  teamId: string | "auto" | null,
): Promise<StaffReportResult & { routeSuggestions: Array<{ code: string; fillPercent: number; distanceM: number }> }> {
  const c = await ctx.prisma.wasteContainer.findUnique({ where: { id: containerId } });
  if (!c) throw notFound("Konteyner");
  if (await clearStaleTask(ctx, c.id, c.activeIssueId)) {
    throw new AppError("CONFLICT", "Bu konteyner için açık bir toplama görevi zaten var.");
  }
  const category = await ctx.prisma.category.findUnique({ where: { code: CONTAINER_FULL_CODE } });
  if (!category) throw notFound("Dolu konteyner kategorisi");
  const now = ctx.now();

  const others = await ctx.prisma.wasteContainer.findMany({
    where: { isActive: true, id: { not: c.id }, activeIssueId: null, fillPercent: { gte: 50 } },
    select: { code: true, fillPercent: true, nearFullThreshold: true, latitude: true, longitude: true },
  });
  const routeSuggestions = others
    .map((o) => ({ code: o.code, fillPercent: o.fillPercent, nearFull: o.nearFullThreshold, distanceM: Math.round(haversineMeters(c, o)) }))
    .filter((o) => o.distanceM <= SAME_ROUTE_RADIUS_M && o.fillPercent >= o.nearFull - 10)
    .sort((a, b) => b.fillPercent - a.fillPercent)
    .slice(0, 5)
    .map(({ nearFull: _n, ...o }) => o);

  const eta = c.predictedFullAt && c.predictedFullAt > now ? ` Tahmini dolma: ${Math.round((c.predictedFullAt.getTime() - now.getTime()) / 60_000)} dk.` : "";
  const route = routeSuggestions.length
    ? ` Aynı turda boşaltılması önerilen: ${routeSuggestions.map((r) => `${r.code} (%${r.fillPercent}, ${r.distanceM} m)`).join(", ")}.`
    : "";
  const description = `${c.code} konteyneri %${c.fillPercent} dolu — ${reason}.${eta}${route}${c.address ? ` Adres: ${c.address}.` : ""}`;

  let assignTeamId: string | undefined;
  if (teamId === "auto") {
    const ranked = await rankTeamsForPoint(ctx, category.defaultDepartmentId, c);
    assignTeamId = ranked.find((r) => r.recommended)?.team.id;
  } else if (teamId) {
    assignTeamId = teamId;
  }

  const result = await createStaffReport(ctx, actor, {
    categoryId: category.id,
    latitude: c.latitude,
    longitude: c.longitude,
    addressText: c.address ?? undefined,
    description,
    citizenUrgency: c.fillPercent >= 100 ? 3 : 2,
    channel: ReportChannel.IOT_SENSOR,
    assignTeamId,
    assignNote: route ? `Rota önerisi:${route}` : undefined,
  });

  // Görev başka bir konteynerin göreviyle birleşmediyse bu konteynere bağla
  const taken = await ctx.prisma.wasteContainer.count({ where: { activeIssueId: result.report.issue.id } });
  if (taken === 0) {
    await ctx.prisma.wasteContainer.update({ where: { id: c.id }, data: { activeIssueId: result.report.issue.id } });
  }
  return { ...result, routeSuggestions };
}

/** Toplama görevi çözüldüğünde: konteyner boşaltıldı say, görevi ayır */
export async function onCollectionResolved(ctx: ServiceContext, issueId: string): Promise<void> {
  const c = await ctx.prisma.wasteContainer.findUnique({ where: { activeIssueId: issueId } });
  if (!c) return;
  const now = ctx.now();
  await ctx.prisma.$transaction([
    // Aynı anda gelen bir sensör okumasıyla çakışırsa (aynı zaman damgası) yinelenen kayıt atlanır
    ctx.prisma.containerReading.createMany({
      data: [{ containerId: c.id, fillPercent: 5, source: ReadingSource.MANUAL, recordedAt: now }],
      skipDuplicates: true,
    }),
    ctx.prisma.wasteContainer.update({
      where: { id: c.id },
      data: { activeIssueId: null, lastEmptiedAt: now, fillPercent: 5, fillRatePerHour: null, predictedFullAt: null, lastReadingAt: now },
    }),
  ]);
}

/** Konteyner dışı çöp / taşma bildirimi: yakındaki konteyner doluya yakınsa hemen toplama aç */
export async function onLitteringReported(ctx: ServiceContext, issue: { id: string; latitude: number; longitude: number }) {
  const containers = await ctx.prisma.wasteContainer.findMany({ where: { isActive: true } });
  const nearest = containers
    .map((c) => ({ c, d: haversineMeters(c, issue) }))
    .filter((x) => x.d <= LITTER_LINK_RADIUS_M)
    .sort((a, b) => a.d - b.d)[0];
  if (!nearest) return null;
  const c = nearest.c;
  if (await clearStaleTask(ctx, c.id, c.activeIssueId)) return null;
  if (c.fillPercent < c.nearFullThreshold) return null;
  const actor = await systemActor(ctx);
  return openCollectionTask(
    ctx,
    actor,
    c.id,
    "yanında konteyner dışı çöp bildirildi (taşma kaynaklı kirlilik)",
    ctx.config.AUTO_DISPATCH_FULL_CONTAINERS ? "auto" : null,
  );
}

/**
 * Otomasyon: alan olaylarına abone olur (uygulama açılışında bir kez çağrılır).
 *  - Toplama görevi çözüldü → konteyner boşaltıldı
 *  - Kirlilik bildirimi geldi → yakındaki dolu konteyner için toplama
 */
export function registerWasteAutomation(ctx: ServiceContext, log: (msg: string, err: unknown) => void): () => void {
  const offs = [
    ctx.events.on("issue.status_changed", (e) => {
      if (e.to !== IssueStatus.RESOLVED) return;
      onCollectionResolved(ctx, e.issueId).catch((err: unknown) => log("Konteyner boşaltma kaydı yazılamadı", err));
    }),
    ctx.events.on("issue.created", (e) => {
      void (async () => {
        const issue = await ctx.prisma.issue.findUnique({
          where: { id: e.issueId },
          select: { id: true, latitude: true, longitude: true, category: { select: { code: true } } },
        });
        if (issue && LITTERING_CODES.has(issue.category.code)) await onLitteringReported(ctx, issue);
      })().catch((err: unknown) => log("Kirlilik otomasyonu çalışamadı", err));
    }),
  ];
  return () => offs.forEach((off) => off());
}

// ── Sorgular ──────────────────────────────────────────────────────

const containerSelect = {
  id: true,
  code: true,
  sensorId: true,
  address: true,
  latitude: true,
  longitude: true,
  type: true,
  capacityLiters: true,
  fullThreshold: true,
  nearFullThreshold: true,
  fillPercent: true,
  temperatureC: true,
  batteryPercent: true,
  fillRatePerHour: true,
  predictedFullAt: true,
  lastReadingAt: true,
  lastEmptiedAt: true,
  neighbourhood: { select: { name: true } },
  activeIssue: {
    select: { id: true, trackingCode: true, status: true, assignedTeam: { select: { id: true, name: true } } },
  },
} satisfies Prisma.WasteContainerSelect;

type ContainerRow = Prisma.WasteContainerGetPayload<{ select: typeof containerSelect }>;

function presentContainer(c: ContainerRow, now: Date) {
  return {
    ...c,
    neighbourhood: c.neighbourhood?.name ?? null,
    state: containerState(c, now),
    predictedFullAt: c.predictedFullAt?.toISOString() ?? null,
    lastReadingAt: c.lastReadingAt?.toISOString() ?? null,
    lastEmptiedAt: c.lastEmptiedAt?.toISOString() ?? null,
    activeIssue: c.activeIssue && isOpenStatus(c.activeIssue.status) ? c.activeIssue : null,
  };
}

export type ContainerSummary = ReturnType<typeof presentContainer>;

export async function listContainers(ctx: ServiceContext) {
  const now = ctx.now();
  const rows = await ctx.prisma.wasteContainer.findMany({ where: { isActive: true }, select: containerSelect, orderBy: { fillPercent: "desc" } });
  return rows.map((r) => presentContainer(r, now));
}

export async function getContainer(ctx: ServiceContext, id: string) {
  const now = ctx.now();
  const row = await ctx.prisma.wasteContainer.findUnique({ where: { id }, select: containerSelect });
  if (!row) throw notFound("Konteyner");
  const [readings, litter] = await Promise.all([
    ctx.prisma.containerReading.findMany({
      where: { containerId: id, recordedAt: { gte: new Date(now.getTime() - 3 * DAY) } },
      orderBy: { recordedAt: "asc" },
      select: { fillPercent: true, recordedAt: true, source: true },
    }),
    nearbyLittering(ctx, row, 60, 60),
  ]);
  return {
    ...presentContainer(row, now),
    readings: readings.map((r) => ({ fillPercent: r.fillPercent, at: r.recordedAt.toISOString(), source: r.source })),
    nearbyLittering: litter.map((i) => ({
      id: i.id,
      trackingCode: i.tracking_code,
      title: i.title,
      status: i.status,
      firstReportedAt: i.first_reported_at.toISOString(),
      distanceM: Math.round(i.distance_m),
    })),
  };
}

interface LitterRow {
  id: string;
  tracking_code: string;
  title: string;
  status: IssueStatus;
  first_reported_at: Date;
  distance_m: number;
}

async function nearbyLittering(ctx: ServiceContext, p: { latitude: number; longitude: number }, radiusM: number, days: number) {
  const pt = Prisma.sql`ST_SetSRID(ST_MakePoint(${p.longitude}::float8, ${p.latitude}::float8), 4326)::geography`;
  const codes = Prisma.join([...LITTERING_CODES]);
  return ctx.prisma.$queryRaw<LitterRow[]>`
    SELECT i.id, i.tracking_code, i.title, i.status, i.first_reported_at,
           ST_Distance(i.location, ${pt})::float8 AS distance_m
    FROM issues i JOIN categories c ON c.id = i.category_id
    WHERE c.code IN (${codes}) AND i.merged_into_id IS NULL
      AND i.first_reported_at >= ${new Date(ctx.now().getTime() - days * DAY)}
      AND ST_DWithin(i.location, ${pt}, ${radiusM}::float8)
    ORDER BY i.first_reported_at DESC
    LIMIT 20`;
}

export interface LitteringHotspot {
  kind: "CONTAINER" | "NO_CONTAINER";
  label: string;
  latitude: number;
  longitude: number;
  neighbourhood: string | null;
  litterReports: number;
  fullEvents: number;
  containerCode: string | null;
  recommendation: string;
}

/** Atık paneli: KPI'lar + kirlilik sıcak noktaları ve önleyici öneriler */
export async function wasteOverview(ctx: ServiceContext) {
  const now = ctx.now();
  const containers = await listContainers(ctx);
  const since60 = new Date(now.getTime() - 60 * DAY);
  const since30 = new Date(now.getTime() - 30 * DAY);

  const [fullIssues, litterIssues, emptiedToday] = await Promise.all([
    ctx.prisma.issue.findMany({
      where: { category: { code: CONTAINER_FULL_CODE }, mergedIntoId: null, firstReportedAt: { gte: since60 } },
      select: { latitude: true, longitude: true, firstReportedAt: true, resolvedAt: true, status: true },
    }),
    ctx.prisma.issue.findMany({
      where: { category: { code: { in: [...LITTERING_CODES] } }, mergedIntoId: null, firstReportedAt: { gte: since60 } },
      select: { latitude: true, longitude: true, h3R9: true, neighbourhood: { select: { name: true } }, status: true },
    }),
    ctx.prisma.containerReading.count({
      where: { source: ReadingSource.MANUAL, recordedAt: { gte: new Date(now.getTime() - DAY) } },
    }),
  ]);

  const responseMinutes = fullIssues
    .filter((i) => i.resolvedAt && i.firstReportedAt >= since30)
    .map((i) => ((i.resolvedAt?.getTime() ?? 0) - i.firstReportedAt.getTime()) / 60_000)
    .sort((a, b) => a - b);
  const medianResponse = responseMinutes.length ? responseMinutes[Math.floor(responseMinutes.length / 2)] ?? null : null;

  // Kirlilik sıcak noktaları — konteyner çevresi (≤50 m)
  const used = new Set<number>();
  const hotspots: LitteringHotspot[] = [];
  for (const c of containers) {
    const litter = litterIssues.filter((l, idx) => {
      const near = haversineMeters(c, l) <= 50;
      if (near) used.add(idx);
      return near;
    }).length;
    const fullEvents = fullIssues.filter((f) => haversineMeters(c, f) <= 20).length;
    if (litter < 2 && fullEvents < 4) continue;
    const recommendation =
      litter >= 2 && fullEvents >= 4
        ? "Kapasite yetersiz: konteyner sık doluyor ve çevresi kirleniyor — ek/büyük hacimli konteyner koyun veya toplama sıklığını artırın."
        : litter >= 2
          ? "Konteyner dolmadan çöp dışarı bırakılıyor: bilgilendirme levhası, kamera denetimi ve idari yaptırım uygulayın."
          : "Sık doluyor: toplama rotasında öne alın, yoğun günlerde ek sefer planlayın.";
    hotspots.push({
      kind: "CONTAINER",
      label: `${c.code} çevresi`,
      latitude: c.latitude,
      longitude: c.longitude,
      neighbourhood: c.neighbourhood,
      litterReports: litter,
      fullEvents,
      containerCode: c.code,
      recommendation,
    });
  }
  // Konteyner olmayan yerlerde tekrarlayan kirlilik (H3 r9 hücresi)
  const cells = new Map<string, typeof litterIssues>();
  litterIssues.forEach((l, idx) => {
    if (used.has(idx)) return;
    if (containers.some((c) => haversineMeters(c, l) <= 100)) return;
    cells.set(l.h3R9, [...(cells.get(l.h3R9) ?? []), l]);
  });
  for (const list of cells.values()) {
    if (list.length < 2) continue;
    const lat = list.reduce((s, l) => s + l.latitude, 0) / list.length;
    const lng = list.reduce((s, l) => s + l.longitude, 0) / list.length;
    hotspots.push({
      kind: "NO_CONTAINER",
      label: "Konteynersiz bölge",
      latitude: lat,
      longitude: lng,
      neighbourhood: list[0]?.neighbourhood?.name ?? null,
      litterReports: list.length,
      fullEvents: 0,
      containerCode: null,
      recommendation: "Yakında konteyner yok ve çöp yol kenarına bırakılıyor: bu noktaya konteyner yerleştirin.",
    });
  }
  hotspots.sort((a, b) => b.litterReports * 2 + b.fullEvents - (a.litterReports * 2 + a.fullEvents));

  const state = (s: ContainerState) => containers.filter((c) => c.state === s).length;
  return {
    generatedAt: now.toISOString(),
    kpis: {
      total: containers.length,
      full: state("FULL"),
      nearFull: state("NEAR_FULL"),
      offline: state("OFFLINE"),
      lowBattery: containers.filter((c) => c.batteryPercent !== null && c.batteryPercent < 20).length,
      fillingSoon: containers.filter(
        (c) => c.state !== "FULL" && c.predictedFullAt && new Date(c.predictedFullAt).getTime() - now.getTime() <= 6 * HOUR,
      ).length,
      openTasks: containers.filter((c) => c.activeIssue).length,
      emptiedLast24h: emptiedToday,
      medianResponseMinutes: medianResponse === null ? null : Math.round(medianResponse),
      litterReports60d: litterIssues.length,
      openLitterReports: litterIssues.filter((l) => (OPEN_STATUSES as readonly IssueStatus[]).includes(l.status)).length,
    },
    hotspots: hotspots.slice(0, 15),
  };
}
