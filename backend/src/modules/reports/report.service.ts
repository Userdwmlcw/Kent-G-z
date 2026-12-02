import { Prisma } from "../../generated/prisma/client.ts";
import {
  IssueStatus,
  LocationSource,
  NotificationType,
  Priority,
  ReportChannel,
  UserRole,
  type AlertSeverity,
  type MobilityImpact,
} from "../../generated/prisma/enums.ts";
import { PendingEvents } from "../../lib/domain-events.ts";
import { AppError, notFound } from "../../lib/errors.ts";
import { cellsCoveringRadius, h3Indexes, isWithinBoundingBox, type LatLng } from "../../lib/geo.ts";
import type { Actor, ServiceContext, TransactionClient } from "../../lib/service-context.ts";
import { generateTrackingCode } from "../../lib/tracking-code.ts";
import { OPEN_STATUSES, RESOLVED_STATUSES } from "../issues/issue-status.ts";
import { computePriority, isMoreUrgent, moreSevereMobility, type PriorityBreakdown } from "../issues/priority.ts";
import { computeSlaDueDates, DEFAULT_SLA } from "../issues/sla.ts";
import type { IncomingFile } from "../media/image-processing.ts";
import { discardPhotos, storePhotos, type StoredPhoto } from "../media/photo-store.ts";
import { notifyNearbyFieldTeams } from "../dispatch/dispatch.service.ts";
import { triage, type TriageResult } from "../triage/classifier.ts";
import { notifyUsers } from "../notifications/notification.service.ts";

// ─────────────────────────────────────────────────────────────
// Tipler
// ─────────────────────────────────────────────────────────────

export interface CreateReportInput {
  categoryId: string;
  latitude: number;
  longitude: number;
  description?: string | undefined;
  addressText?: string | undefined;
  locationAccuracyM?: number | undefined;
  locationSource?: LocationSource | undefined;
  /** 1 = düşük, 2 = normal, 3 = acil */
  citizenUrgency?: number | undefined;
  isAnonymous?: boolean | undefined;
  channel?: ReportChannel | undefined;
  /** İstemcinin ürettiği tekil anahtar — ağ kesintisinde çift kaydı önler */
  idempotencyKey?: string | undefined;
  photos?: readonly IncomingFile[] | undefined;
  /** Kış operasyonu: sorunun ulaşıma etkisi */
  mobilityImpact?: MobilityImpact | undefined;
  /** Kameradan raporlandıysa kamera kimliği (personel) */
  cameraId?: string | undefined;
}

export type CreateOrMergeOutcome = "CREATED" | "MERGED" | "ALREADY_REPORTED";

export interface IssueSummary {
  id: string;
  trackingCode: string;
  status: IssueStatus;
  priority: Priority;
  priorityScore: number;
  reportCount: number;
  supportCount: number;
  category: { id: string; code: string; name: string };
  latitude: number;
  longitude: number;
  neighbourhood: string | null;
}

export interface CreateOrMergeResult {
  outcome: CreateOrMergeOutcome;
  /** Aynı idempotency anahtarıyla tekrar gönderildiyse true (yeni kayıt oluşmadı) */
  replayed: boolean;
  reportId: string | null;
  issue: IssueSummary;
  merge: {
    distanceM: number;
    previousPriorityScore: number;
    priorityEscalated: boolean;
  } | null;
  recurrence: {
    previousIssueId: string;
    previousTrackingCode: string;
    recurrenceIndex: number;
  } | null;
  priorityBreakdown: PriorityBreakdown | null;
  photoCount: number;
  /** Yeni kayıt, yakındaki kaç sahadaki ekip personeline anında iletildi */
  nearbyFieldStaffNotified: number;
  /** Akıllı sınıflandırma sonucu (yeni bildirim için) */
  triage?: { score: number; level: TriageResult["level"]; signals: string[] } | undefined;
}

interface NearbyIssueRow {
  id: string;
  distance_m: number;
}

interface PreviousResolvedRow {
  id: string;
  tracking_code: string;
  recurrence_index: number;
}

// ─────────────────────────────────────────────────────────────
// SQL yardımcıları
// ─────────────────────────────────────────────────────────────

const pointSql = (p: LatLng): Prisma.Sql =>
  Prisma.sql`ST_SetSRID(ST_MakePoint(${p.longitude}::float8, ${p.latitude}::float8), 4326)::geography`;

const statusListSql = (statuses: readonly IssueStatus[]): Prisma.Sql =>
  Prisma.join(statuses.map((s) => Prisma.sql`${s}::"IssueStatus"`));

/**
 * Aynı bölgeye aynı anda gelen bildirimlerin ikisinin birden "yeni kayıt" açmasını engeller.
 * Noktanın tekilleştirme dairesine değen tüm H3 r7 hücreleri (kategori ile birlikte)
 * işlem süresince kilitlenir. Kilitler sıralı alındığından kilitlenme (deadlock) oluşmaz.
 */
async function lockArea(tx: TransactionClient, categoryId: string, point: LatLng, radiusM: number): Promise<void> {
  for (const cell of cellsCoveringRadius(point, radiusM, 7)) {
    const key = `report:${categoryId}:${cell}`;
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${key}, 0))`;
  }
}

async function findNearestOpenIssue(
  tx: TransactionClient,
  categoryId: string,
  point: LatLng,
  radiusM: number,
): Promise<NearbyIssueRow | null> {
  const rows = await tx.$queryRaw<NearbyIssueRow[]>`
    SELECT id, ST_Distance(location, ${pointSql(point)})::float8 AS distance_m
    FROM issues
    WHERE category_id = ${categoryId}::uuid
      AND merged_into_id IS NULL
      AND status IN (${statusListSql(OPEN_STATUSES)})
      AND ST_DWithin(location, ${pointSql(point)}, ${radiusM}::float8)
    ORDER BY distance_m ASC, first_reported_at ASC
    LIMIT 1
    FOR UPDATE`;
  return rows[0] ?? null;
}

async function findRecentlyResolvedIssue(
  tx: TransactionClient,
  categoryId: string,
  point: LatLng,
  radiusM: number,
  since: Date,
): Promise<PreviousResolvedRow | null> {
  const rows = await tx.$queryRaw<PreviousResolvedRow[]>`
    SELECT id, tracking_code, recurrence_index
    FROM issues
    WHERE category_id = ${categoryId}::uuid
      AND merged_into_id IS NULL
      AND status IN (${statusListSql(RESOLVED_STATUSES)})
      AND resolved_at >= ${since}
      AND ST_DWithin(location, ${pointSql(point)}, ${radiusM}::float8)
    ORDER BY resolved_at DESC
    LIMIT 1`;
  return rows[0] ?? null;
}

/** Sınır poligonu içeren mahalle; poligon yoksa en yakın mahalle merkezi */
async function resolveNeighbourhood(tx: TransactionClient, point: LatLng): Promise<string | null> {
  const rows = await tx.$queryRaw<Array<{ id: string }>>`
    SELECT id FROM neighbourhoods
    ORDER BY (boundary IS NOT NULL AND ST_Covers(boundary, ${pointSql(point)})) DESC,
             ST_Distance(ST_SetSRID(ST_MakePoint(longitude, latitude), 4326)::geography, ${pointSql(point)}) ASC
    LIMIT 1`;
  return rows[0]?.id ?? null;
}

async function isNearCriticalFacility(tx: TransactionClient, point: LatLng, radiusM: number): Promise<boolean> {
  const rows = await tx.$queryRaw<Array<{ near: boolean }>>`
    SELECT EXISTS (
      SELECT 1 FROM critical_facilities WHERE ST_DWithin(location, ${pointSql(point)}, ${radiusM}::float8)
    ) AS near`;
  return rows[0]?.near ?? false;
}

async function activeWeatherAlert(
  tx: TransactionClient,
  now: Date,
): Promise<{ id: string; severity: AlertSeverity } | null> {
  return tx.weatherAlert.findFirst({
    where: { startsAt: { lte: now }, endsAt: { gte: now } },
    orderBy: [{ severity: "desc" }, { startsAt: "desc" }],
    select: { id: true, severity: true },
  });
}

async function slaPolicyFor(tx: TransactionClient, categoryId: string, priority: Priority) {
  const policy = await tx.slaPolicy.findUnique({
    where: { categoryId_priority: { categoryId, priority } },
    select: { responseMinutes: true, resolveMinutes: true },
  });
  return policy ?? DEFAULT_SLA[priority];
}

async function averageUrgency(tx: TransactionClient, issueId: string): Promise<number> {
  const agg = await tx.report.aggregate({ where: { issueId }, _avg: { citizenUrgency: true } });
  return agg._avg.citizenUrgency ?? 2;
}

const issueSummarySelect = {
  id: true,
  trackingCode: true,
  status: true,
  priority: true,
  priorityScore: true,
  reportCount: true,
  supportCount: true,
  latitude: true,
  longitude: true,
  category: { select: { id: true, code: true, nameTr: true } },
  neighbourhood: { select: { name: true } },
} satisfies Prisma.IssueSelect;

type IssueSummaryRow = Prisma.IssueGetPayload<{ select: typeof issueSummarySelect }>;

function toIssueSummary(row: IssueSummaryRow): IssueSummary {
  return {
    id: row.id,
    trackingCode: row.trackingCode,
    status: row.status,
    priority: row.priority,
    priorityScore: row.priorityScore.toNumber(),
    reportCount: row.reportCount,
    supportCount: row.supportCount,
    category: { id: row.category.id, code: row.category.code, name: row.category.nameTr },
    latitude: row.latitude,
    longitude: row.longitude,
    neighbourhood: row.neighbourhood?.name ?? null,
  };
}

async function attachPhotos(
  tx: TransactionClient,
  photos: readonly StoredPhoto[],
  issueId: string,
  reportId: string,
  uploadedBy: string,
): Promise<void> {
  if (photos.length === 0) return;
  await tx.attachment.createMany({
    data: photos.map((p) => ({
      issueId,
      reportId,
      uploadedBy,
      kind: "REPORT" as const,
      storageKey: p.storageKey,
      mimeType: p.mimeType,
      sizeBytes: p.sizeBytes,
      width: p.width,
      height: p.height,
      sha256: p.sha256,
    })),
  });
}

// ─────────────────────────────────────────────────────────────
// Ana servis
// ─────────────────────────────────────────────────────────────

/**
 * Yeni bir vatandaş bildirimini işler.
 *
 * Algoritma:
 *  1. Doğrulama: kategori aktif mi, konum hizmet alanında mı, GPS doğruluğu yeterli mi,
 *     e-posta doğrulanmış mı, saatlik bildirim kotası aşıldı mı.
 *  2. Idempotency: aynı kullanıcı + anahtar daha önce işlendiyse aynı sonuç döner.
 *  3. Fotoğraflar işlem dışında işlenip depolanır (EXIF temizliği, yeniden kodlama).
 *  4. İşlem (transaction) başlar; bölge (kategori × H3 hücreleri) danışma kilidiyle kilitlenir.
 *  5. PostGIS `ST_DWithin` ile kategori yarıçapı (varsayılan 50 m) içindeki en yakın AÇIK
 *     kayıt aranır (FOR UPDATE ile satır kilidi).
 *     5a. Bulunursa → BİRLEŞTİR: rapor mevcut kayda bağlanır, `reportCount` artar,
 *         `priorityScore` yeniden hesaplanır; öncelik yükseldiyse SLA süreleri kısalır.
 *         Aynı vatandaş aynı kaydı ikinci kez bildirirse sayaç artmaz (ALREADY_REPORTED).
 *     5b. Bulunmazsa → YENİ KAYIT: aynı noktada son N günde çözülmüş bir kayıt varsa
 *         yeni kayıt onun "tekrarı" olarak işaretlenir (kronik nokta zinciri).
 *  6. Vatandaşa uygulama içi bildirim düşer; commit sonrası alan olayları yayınlanır.
 */
export async function createOrMergeReport(
  ctx: ServiceContext,
  actor: Actor,
  input: CreateReportInput,
): Promise<CreateOrMergeResult> {
  const now = ctx.now();
  const point: LatLng = { latitude: input.latitude, longitude: input.longitude };

  // 1) Doğrulamalar ------------------------------------------------------------
  const bbox = {
    minLat: ctx.config.CITY_BBOX_MIN_LAT,
    maxLat: ctx.config.CITY_BBOX_MAX_LAT,
    minLng: ctx.config.CITY_BBOX_MIN_LNG,
    maxLng: ctx.config.CITY_BBOX_MAX_LNG,
  };
  if (!isWithinBoundingBox(point, bbox)) {
    throw new AppError("OUT_OF_SERVICE_AREA", "Bildirilen konum belediye hizmet alanı dışında.");
  }
  if (input.locationAccuracyM !== undefined && input.locationAccuracyM > ctx.config.MAX_LOCATION_ACCURACY_M) {
    throw new AppError(
      "LOW_LOCATION_ACCURACY",
      `Konum doğruluğu düşük (±${Math.round(input.locationAccuracyM)} m). Lütfen noktayı haritada işaretleyin.`,
    );
  }

  const [category, reporter] = await Promise.all([
    ctx.prisma.category.findUnique({ where: { id: input.categoryId } }),
    ctx.prisma.user.findUnique({
      where: { id: actor.id },
      select: { id: true, isActive: true, emailVerifiedAt: true, deletedAt: true },
    }),
  ]);
  if (!category) throw notFound("Kategori");
  if (!category.isActive) throw new AppError("CATEGORY_INACTIVE", "Bu kategori artık bildirim kabul etmiyor.");
  if (!reporter || !reporter.isActive || reporter.deletedAt) throw new AppError("UNAUTHORIZED", "Hesap aktif değil.");
  if (!reporter.emailVerifiedAt) {
    throw new AppError("EMAIL_NOT_VERIFIED", "Bildirim yapabilmek için e-posta adresinizi doğrulayın.");
  }

  // 2) Idempotency ---------------------------------------------------------------
  if (input.idempotencyKey) {
    const previous = await ctx.prisma.report.findUnique({
      where: { reporterId_idempotencyKey: { reporterId: actor.id, idempotencyKey: input.idempotencyKey } },
      select: {
        id: true,
        wasMerged: true,
        mergeDistanceM: true,
        _count: { select: { attachments: true } },
        issue: { select: issueSummarySelect },
      },
    });
    if (previous) {
      return {
        outcome: previous.wasMerged ? "MERGED" : "CREATED",
        replayed: true,
        reportId: previous.id,
        issue: toIssueSummary(previous.issue),
        merge:
          previous.wasMerged && previous.mergeDistanceM !== null
            ? { distanceM: previous.mergeDistanceM, previousPriorityScore: previous.issue.priorityScore.toNumber(), priorityEscalated: false }
            : null,
        recurrence: null,
        priorityBreakdown: null,
        photoCount: previous._count.attachments,
        nearbyFieldStaffNotified: 0,
      };
    }
  }

  // Kötüye kullanım koruması: vatandaş başına saatlik kota (merkez personeli muaf)
  const isCitizen = actor.role === UserRole.CITIZEN;
  if (isCitizen) {
    const lastHourCount = await ctx.prisma.report.count({
      where: { reporterId: actor.id, createdAt: { gte: new Date(now.getTime() - 3_600_000) } },
    });
    if (lastHourCount >= ctx.config.REPORTS_PER_USER_PER_HOUR) {
      throw new AppError("RATE_LIMITED", "Kısa sürede çok fazla bildirim yaptınız. Lütfen daha sonra tekrar deneyin.");
    }
  }
  // Akıllı sınıflandırma: metinden 1–10 aciliyet ve (kış kategorilerinde) ulaşım etkisi
  const analysis: TriageResult = triage({
    text: input.description,
    category: { code: category.code, baseWeight: category.baseWeight, winterOps: category.winterOps },
    mobilityImpact: input.mobilityImpact,
  });
  // Ulaşım etkisi yalnızca kış operasyonu kategorilerinde anlamlıdır; seçilmediyse metinden çıkarılır
  const mobilityImpact = category.winterOps ? (input.mobilityImpact ?? analysis.detectedMobilityImpact) : null;
  const aiFields = {
    aiUrgency: analysis.score,
    aiSignals: analysis.signals.map((s) => ({ label: s.label, kind: s.kind, points: s.points })),
  };

  // 3) Fotoğraflar (işlem dışında — CPU yoğun) -----------------------------------
  const photos = input.photos && input.photos.length > 0 ? await storePhotos(ctx.storage, input.photos, now) : [];

  const radiusM = category.mergeEnabled ? category.dedupRadiusM || ctx.config.DEFAULT_DEDUP_RADIUS_M : 0;
  const citizenUrgency = input.citizenUrgency ?? 2;
  const events = new PendingEvents(ctx.events);

  try {
    const result = await ctx.prisma.$transaction(
      async (tx): Promise<CreateOrMergeResult> => {
        // 4) Bölge kilidi -------------------------------------------------------------
        await lockArea(tx, category.id, point, Math.max(radiusM, 1));

        // 5) Açık kayıt araması -------------------------------------------------------
        const nearby = category.mergeEnabled ? await findNearestOpenIssue(tx, category.id, point, radiusM) : null;

        if (nearby) {
          // 5a) BİRLEŞTİR ---------------------------------------------------------------
          const existing = await tx.issue.findUniqueOrThrow({
            where: { id: nearby.id },
            include: { weatherAlert: { select: { severity: true } } },
          });

          const alreadyReported = await tx.report.findFirst({
            where: { issueId: existing.id, reporterId: actor.id },
            select: { id: true },
          });
          if (alreadyReported) {
            const summary = await tx.issue.findUniqueOrThrow({ where: { id: existing.id }, select: issueSummarySelect });
            return {
              outcome: "ALREADY_REPORTED",
              replayed: false,
              reportId: alreadyReported.id,
              issue: toIssueSummary(summary),
              merge: {
                distanceM: round1(nearby.distance_m),
                previousPriorityScore: existing.priorityScore.toNumber(),
                priorityEscalated: false,
              },
              recurrence: null,
              priorityBreakdown: null,
              photoCount: 0,
              nearbyFieldStaffNotified: 0,
            };
          }

          const report = await tx.report.create({
            data: {
              issueId: existing.id,
              reporterId: actor.id,
              isAnonymous: input.isAnonymous ?? false,
              categoryId: category.id,
              description: input.description ?? null,
              latitude: point.latitude,
              longitude: point.longitude,
              locationAccuracyM: input.locationAccuracyM ?? null,
              locationSource: input.locationSource ?? LocationSource.MAP_PICK,
              citizenUrgency,
              channel: input.channel ?? ReportChannel.WEB,
              mobilityImpact,
              cameraId: input.cameraId ?? null,
              ...aiFields,
              wasMerged: true,
              mergeDistanceM: round1(nearby.distance_m),
              idempotencyKey: input.idempotencyKey ?? null,
              createdAt: now,
            },
          });
          await attachPhotos(tx, photos, existing.id, report.id, actor.id);

          const newReportCount = existing.reportCount + 1;
          const priority = computePriority({
            categoryBaseWeight: category.baseWeight,
            reportCount: newReportCount,
            supportCount: existing.supportCount,
            averageCitizenUrgency: await averageUrgency(tx, existing.id),
            nearCriticalFacility: existing.nearCriticalFacility,
            weatherAlertSeverity: existing.weatherAlert?.severity ?? null,
            recurrenceIndex: existing.recurrenceIndex,
            mobilityImpact: moreSevereMobility(existing.mobilityImpact, mobilityImpact),
            urgencyScore: Math.max(existing.urgencyScore ?? 0, analysis.score),
          });

          // Puan yalnızca yukarı yönlü güncellenir: operatörün elle yükselttiği öncelik düşürülmez.
          const previousScore = existing.priorityScore.toNumber();
          const newScore = Math.max(previousScore, priority.score);
          const escalated = isMoreUrgent(priority.priority, existing.priority);
          const newPriority = escalated ? priority.priority : existing.priority;

          let slaUpdate: { slaResponseDue?: Date; slaResolveDue?: Date } = {};
          if (escalated) {
            const due = computeSlaDueDates(existing.firstReportedAt, await slaPolicyFor(tx, category.id, newPriority));
            slaUpdate = {
              slaResponseDue: minDate(existing.slaResponseDue, due.slaResponseDue),
              slaResolveDue: minDate(existing.slaResolveDue, due.slaResolveDue),
            };
          }

          const updated = await tx.issue.update({
            where: { id: existing.id },
            data: {
              reportCount: { increment: 1 },
              priorityScore: new Prisma.Decimal(newScore),
              mobilityImpact: moreSevereMobility(existing.mobilityImpact, mobilityImpact),
              urgencyScore: Math.max(existing.urgencyScore ?? 0, analysis.score),
              priority: newPriority,
              lastReportedAt: now,
              version: { increment: 1 },
              ...slaUpdate,
            },
            select: issueSummarySelect,
          });

          await tx.auditLog.create({
            data: {
              actorId: actor.id,
              action: "REPORT_MERGED",
              entityType: "issue",
              entityId: existing.id,
              diff: {
                reportId: report.id,
                distanceM: round1(nearby.distance_m),
                reportCount: [existing.reportCount, updated.reportCount],
                priorityScore: [previousScore, newScore],
                priority: [existing.priority, newPriority],
              },
            },
          });

          const recipients = await notifyUsers(tx, isCitizen ? [actor.id] : [], {
            type: NotificationType.ISSUE_MERGED,
            title: "Bildiriminiz mevcut bir kayda eklendi",
            body: `Bu sorun daha önce bildirilmiş (${updated.trackingCode}). Bildiriminiz kayda eklendi; toplam ${updated.reportCount} bildirim ile önceliği güncellendi.`,
            payload: { issueId: updated.id, trackingCode: updated.trackingCode, reportId: report.id },
          });

          events.add("issue.merged", {
            issueId: updated.id,
            reportId: report.id,
            reportCount: updated.reportCount,
            priorityScore: newScore,
          });
          events.add("notification.created", {
            userIds: recipients,
            type: NotificationType.ISSUE_MERGED,
            issueId: updated.id,
          });

          return {
            outcome: "MERGED",
            replayed: false,
            reportId: report.id,
            issue: toIssueSummary(updated),
            merge: { distanceM: round1(nearby.distance_m), previousPriorityScore: previousScore, priorityEscalated: escalated },
            recurrence: null,
            priorityBreakdown: priority.breakdown,
            photoCount: photos.length,
            nearbyFieldStaffNotified: 0,
          };
        }

        // 5b) YENİ KAYIT -----------------------------------------------------------------
        const recurrenceSince = new Date(now.getTime() - ctx.config.RECURRENCE_WINDOW_DAYS * 86_400_000);
        const previousResolved = await findRecentlyResolvedIssue(
          tx,
          category.id,
          point,
          Math.max(radiusM, ctx.config.DEFAULT_DEDUP_RADIUS_M),
          recurrenceSince,
        );
        const recurrenceIndex = previousResolved ? previousResolved.recurrence_index + 1 : 0;

        const [neighbourhoodId, nearCriticalFacility, alert] = await Promise.all([
          resolveNeighbourhood(tx, point),
          isNearCriticalFacility(tx, point, ctx.config.CRITICAL_FACILITY_RADIUS_M),
          category.isWeatherSensitive ? activeWeatherAlert(tx, now) : Promise.resolve(null),
        ]);

        const priority = computePriority({
          categoryBaseWeight: category.baseWeight,
          reportCount: 1,
          supportCount: 0,
          averageCitizenUrgency: citizenUrgency,
          nearCriticalFacility,
          weatherAlertSeverity: alert?.severity ?? null,
          recurrenceIndex,
          mobilityImpact,
          urgencyScore: analysis.score,
        });
        const due = computeSlaDueDates(now, await slaPolicyFor(tx, category.id, priority.priority));
        const neighbourhood = neighbourhoodId
          ? await tx.neighbourhood.findUnique({ where: { id: neighbourhoodId }, select: { name: true } })
          : null;

        const issue = await tx.issue.create({
          data: {
            trackingCode: generateTrackingCode(now),
            categoryId: category.id,
            status: IssueStatus.NEW,
            priority: priority.priority,
            priorityScore: new Prisma.Decimal(priority.score),
            title: neighbourhood ? `${category.nameTr} — ${neighbourhood.name}` : category.nameTr,
            description: input.description ?? null,
            latitude: point.latitude,
            longitude: point.longitude,
            ...h3Indexes(point),
            addressText: input.addressText ?? null,
            neighbourhoodId,
            departmentId: category.defaultDepartmentId,
            reportCount: 1,
            recurrenceOfId: previousResolved?.id ?? null,
            recurrenceIndex,
            weatherAlertId: alert?.id ?? null,
            nearCriticalFacility,
            mobilityImpact,
            urgencyScore: analysis.score,
            originChannel: input.channel ?? ReportChannel.WEB,
            firstReportedAt: now,
            lastReportedAt: now,
            ...due,
          },
          select: { ...issueSummarySelect, departmentId: true, categoryId: true, title: true },
        });

        const report = await tx.report.create({
          data: {
            issueId: issue.id,
            reporterId: actor.id,
            isAnonymous: input.isAnonymous ?? false,
            categoryId: category.id,
            description: input.description ?? null,
            latitude: point.latitude,
            longitude: point.longitude,
            locationAccuracyM: input.locationAccuracyM ?? null,
            locationSource: input.locationSource ?? LocationSource.MAP_PICK,
            citizenUrgency,
            channel: input.channel ?? ReportChannel.WEB,
            mobilityImpact,
            cameraId: input.cameraId ?? null,
            ...aiFields,
            wasMerged: false,
            idempotencyKey: input.idempotencyKey ?? null,
            createdAt: now,
          },
        });
        await attachPhotos(tx, photos, issue.id, report.id, actor.id);

        await tx.issueStatusHistory.create({
          data: { issueId: issue.id, fromStatus: null, toStatus: IssueStatus.NEW, changedBy: actor.id, createdAt: now },
        });
        await tx.auditLog.create({
          data: {
            actorId: actor.id,
            action: "ISSUE_CREATED",
            entityType: "issue",
            entityId: issue.id,
            diff: {
              reportId: report.id,
              priority: priority.priority,
              priorityScore: priority.score,
              recurrenceOf: previousResolved?.id ?? null,
            },
          },
        });

        const recipients = await notifyUsers(tx, isCitizen ? [actor.id] : [], {
          type: NotificationType.ISSUE_CREATED,
          title: "Bildiriminiz alındı",
          body: previousResolved
            ? `Takip kodunuz ${issue.trackingCode}. Bu noktada daha önce çözülen bir sorun (${previousResolved.tracking_code}) tekrarladığı için kaydınız öncelikli incelenecek.`
            : `Takip kodunuz ${issue.trackingCode}. Durum değişikliklerinde size haber vereceğiz.`,
          payload: { issueId: issue.id, trackingCode: issue.trackingCode, reportId: report.id },
        });

        // Saha öncelikli yönlendirme: yakındaki sahadaki ekiplere anında ilet
        const nearbyStaff = await notifyNearbyFieldTeams(ctx, tx, {
          id: issue.id,
          trackingCode: issue.trackingCode,
          title: issue.title,
          latitude: issue.latitude,
          longitude: issue.longitude,
          departmentId: issue.departmentId,
        });
        if (nearbyStaff.length > 0) {
          events.add("notification.created", { userIds: nearbyStaff, type: NotificationType.NEARBY_ISSUE, issueId: issue.id });
        }

        events.add("issue.created", {
          issueId: issue.id,
          trackingCode: issue.trackingCode,
          departmentId: issue.departmentId,
          categoryId: issue.categoryId,
        });
        events.add("notification.created", {
          userIds: recipients,
          type: NotificationType.ISSUE_CREATED,
          issueId: issue.id,
        });

        return {
          outcome: "CREATED",
          replayed: false,
          reportId: report.id,
          issue: toIssueSummary(issue),
          merge: null,
          recurrence: previousResolved
            ? {
                previousIssueId: previousResolved.id,
                previousTrackingCode: previousResolved.tracking_code,
                recurrenceIndex,
              }
            : null,
          priorityBreakdown: priority.breakdown,
          photoCount: photos.length,
          nearbyFieldStaffNotified: nearbyStaff.length,
        };
      },
      { isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted, timeout: 15_000, maxWait: 10_000 },
    );

    // ALREADY_REPORTED durumunda fotoğraflar hiçbir kayda bağlanmadı → temizle
    if (result.outcome === "ALREADY_REPORTED") await discardPhotos(ctx.storage, photos);
    events.flush();
    return { ...result, triage: { score: analysis.score, level: analysis.level, signals: analysis.signals.map((s) => s.label) } };
  } catch (error) {
    await discardPhotos(ctx.storage, photos);
    // Aynı idempotency anahtarıyla eşzamanlı iki istek: ikincisi UNIQUE ihlaline düşer
    if (input.idempotencyKey && isUniqueViolation(error)) {
      return createOrMergeReport(ctx, actor, { ...input, photos: [] });
    }
    throw error;
  }
}

// ─────────────────────────────────────────────────────────────
// Gönderim öncesi "bu sorun zaten bildirilmiş mi?" önerisi
// ─────────────────────────────────────────────────────────────

export interface DuplicateCandidate {
  issueId: string;
  trackingCode: string;
  title: string;
  status: IssueStatus;
  distanceM: number;
  reportCount: number;
  supportCount: number;
}

export async function findDuplicateCandidates(
  ctx: ServiceContext,
  input: { categoryId: string; latitude: number; longitude: number },
): Promise<DuplicateCandidate[]> {
  const category = await ctx.prisma.category.findUnique({
    where: { id: input.categoryId },
    select: { dedupRadiusM: true },
  });
  if (!category) throw notFound("Kategori");
  const point = { latitude: input.latitude, longitude: input.longitude };
  // Öneri listesinde yarıçap biraz geniş tutulur (×2), vatandaş kendisi karar verir.
  const radius = (category.dedupRadiusM || ctx.config.DEFAULT_DEDUP_RADIUS_M) * 2;
  const rows = await ctx.prisma.$queryRaw<
    Array<{
      id: string;
      tracking_code: string;
      title: string;
      status: IssueStatus;
      distance_m: number;
      report_count: number;
      support_count: number;
    }>
  >`
    SELECT id, tracking_code, title, status, report_count, support_count,
           ST_Distance(location, ${pointSql(point)})::float8 AS distance_m
    FROM issues
    WHERE category_id = ${input.categoryId}::uuid
      AND merged_into_id IS NULL
      AND status IN (${statusListSql(OPEN_STATUSES)})
      AND ST_DWithin(location, ${pointSql(point)}, ${radius}::float8)
    ORDER BY distance_m ASC
    LIMIT 5`;
  return rows.map((r) => ({
    issueId: r.id,
    trackingCode: r.tracking_code,
    title: r.title,
    status: r.status,
    distanceM: round1(r.distance_m),
    reportCount: r.report_count,
    supportCount: r.support_count,
  }));
}

// ─────────────────────────────────────────────────────────────
// Yardımcılar
// ─────────────────────────────────────────────────────────────

function round1(value: number): number {
  return Math.round(value * 10) / 10;
}

function minDate(a: Date | null, b: Date): Date {
  return a && a.getTime() < b.getTime() ? a : b;
}

function isUniqueViolation(error: unknown): boolean {
  return error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002";
}
