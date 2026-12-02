import { Prisma } from "../../generated/prisma/client.ts";
import { IssueStatus, NotificationType, UserRole } from "../../generated/prisma/enums.ts";
import { PendingEvents } from "../../lib/domain-events.ts";
import { AppError, forbidden, notFound } from "../../lib/errors.ts";
import type { Actor, ServiceContext } from "../../lib/service-context.ts";
import { isOpenStatus } from "../issues/issue-status.ts";
import { computePriority, isMoreUrgent, moreSevereMobility } from "../issues/priority.ts";
import { notifyIssueFollowers } from "../notifications/notification.service.ts";

export interface MergeResult {
  target: { id: string; trackingCode: string; reportCount: number; supportCount: number; priorityScore: number; urgencyScore: number | null };
  source: { id: string; trackingCode: string; status: IssueStatus };
  movedReports: number;
  notifiedCitizenCount: number;
}

const DISPATCHERS: readonly UserRole[] = [UserRole.OPERATOR, UserRole.DEPT_MANAGER, UserRole.ADMIN];

/**
 * Operatörün onayladığı mükerrer kaydı ana kayda birleştirir:
 *  - kaynak kaydın bildirimleri, fotoğrafları ve "ben de gördüm" destekleri ana kayda taşınır,
 *  - ana kaydın sayaçları, aciliyet puanı, ulaşım etkisi ve öncelik puanı (yalnız yukarı) güncellenir,
 *  - kaynak kayıt DUPLICATE olur ve `mergedIntoId` ile ana kayda bağlanır,
 *  - kaynak kaydı takip eden vatandaşlara yeni takip kodu bildirilir.
 */
export async function mergeIssues(ctx: ServiceContext, actor: Actor, sourceId: string, targetId: string): Promise<MergeResult> {
  if (!DISPATCHERS.includes(actor.role)) throw forbidden("Birleştirmeyi yalnızca operatör veya birim yöneticisi yapabilir.");
  if (sourceId === targetId) throw new AppError("VALIDATION_ERROR", "Bir kayıt kendisiyle birleştirilemez.");
  const now = ctx.now();
  const events = new PendingEvents(ctx.events);

  const result = await ctx.prisma.$transaction(async (tx) => {
    // Kilitlenmeyi önlemek için iki satır her zaman aynı sırayla kilitlenir
    const ids = [sourceId, targetId].sort();
    await tx.$queryRaw`SELECT id FROM issues WHERE id IN (${Prisma.join(ids.map((id) => Prisma.sql`${id}::uuid`))}) ORDER BY id FOR UPDATE`;

    const [source, target] = await Promise.all([
      tx.issue.findUnique({ where: { id: sourceId }, include: { category: true } }),
      tx.issue.findUnique({ where: { id: targetId }, include: { category: true, weatherAlert: { select: { severity: true } } } }),
    ]);
    if (!source) throw notFound("Birleştirilecek kayıt");
    if (!target) throw notFound("Ana kayıt");
    if (source.mergedIntoId || target.mergedIntoId) throw new AppError("CONFLICT", "Kayıtlardan biri zaten birleştirilmiş.");
    if (!isOpenStatus(source.status)) throw new AppError("INVALID_TRANSITION", "Yalnızca açık bir kayıt birleştirilebilir.");
    if (!isOpenStatus(target.status)) throw new AppError("INVALID_TRANSITION", "Ana kayıt açık olmalı.");
    if (source.category.group !== target.category.group) {
      throw new AppError("VALIDATION_ERROR", "Farklı kategori gruplarındaki kayıtlar birleştirilemez.");
    }
    if (actor.role === UserRole.DEPT_MANAGER && (source.departmentId !== actor.departmentId || target.departmentId !== actor.departmentId)) {
      throw forbidden("Yalnızca kendi biriminizin kayıtlarını birleştirebilirsiniz.");
    }

    // Bildirimler ve ekler taşınır
    const moved = await tx.report.updateMany({ where: { issueId: source.id }, data: { issueId: target.id, wasMerged: true } });
    await tx.attachment.updateMany({ where: { issueId: source.id }, data: { issueId: target.id } });

    // Destekler: hedefte olmayanlar taşınır (kullanıcı başına tek destek)
    const sourceSupports = await tx.issueSupport.findMany({ where: { issueId: source.id } });
    if (sourceSupports.length > 0) {
      await tx.issueSupport.createMany({
        data: sourceSupports.map((s) => ({ issueId: target.id, userId: s.userId, createdAt: s.createdAt })),
        skipDuplicates: true,
      });
      await tx.issueSupport.deleteMany({ where: { issueId: source.id } });
    }

    const [reportCount, supportCount, urgencyAgg] = await Promise.all([
      tx.report.count({ where: { issueId: target.id } }),
      tx.issueSupport.count({ where: { issueId: target.id } }),
      tx.report.aggregate({ where: { issueId: target.id }, _avg: { citizenUrgency: true }, _max: { aiUrgency: true } }),
    ]);
    const urgencyScore = Math.max(target.urgencyScore ?? 0, source.urgencyScore ?? 0, urgencyAgg._max.aiUrgency ?? 0) || null;
    const mobilityImpact = moreSevereMobility(target.mobilityImpact, source.mobilityImpact);
    const priority = computePriority({
      categoryBaseWeight: target.category.baseWeight,
      reportCount,
      supportCount,
      averageCitizenUrgency: urgencyAgg._avg.citizenUrgency ?? 2,
      nearCriticalFacility: target.nearCriticalFacility || source.nearCriticalFacility,
      weatherAlertSeverity: target.weatherAlert?.severity ?? null,
      recurrenceIndex: Math.max(target.recurrenceIndex, source.recurrenceIndex),
      mobilityImpact,
      urgencyScore,
    });
    const newScore = Math.max(target.priorityScore.toNumber(), priority.score);

    const updatedTarget = await tx.issue.update({
      where: { id: target.id },
      data: {
        reportCount,
        supportCount,
        urgencyScore,
        mobilityImpact,
        priorityScore: new Prisma.Decimal(newScore),
        priority: isMoreUrgent(priority.priority, target.priority) ? priority.priority : target.priority,
        nearCriticalFacility: target.nearCriticalFacility || source.nearCriticalFacility,
        firstReportedAt: source.firstReportedAt < target.firstReportedAt ? source.firstReportedAt : target.firstReportedAt,
        lastReportedAt: source.lastReportedAt > target.lastReportedAt ? source.lastReportedAt : target.lastReportedAt,
        version: { increment: 1 },
      },
    });
    await tx.issue.update({
      where: { id: source.id },
      data: { status: IssueStatus.DUPLICATE, mergedIntoId: target.id, reportCount: 0, supportCount: 0, version: { increment: 1 } },
    });

    const note = `${source.trackingCode} kaydı ${target.trackingCode} ile birleştirildi.`;
    await tx.issueStatusHistory.createMany({
      data: [
        { issueId: source.id, fromStatus: source.status, toStatus: IssueStatus.DUPLICATE, changedBy: actor.id, note, createdAt: now },
        { issueId: target.id, fromStatus: target.status, toStatus: target.status, changedBy: actor.id, note, createdAt: now },
      ],
    });
    await tx.auditLog.create({
      data: {
        actorId: actor.id,
        action: "ISSUES_MERGED",
        entityType: "issue",
        entityId: target.id,
        diff: { source: source.id, movedReports: moved.count, reportCount: [target.reportCount, reportCount] },
      },
    });

    const recipients = await notifyIssueFollowers(
      tx,
      target.id,
      {
        type: NotificationType.ISSUE_MERGED,
        title: "Bildiriminiz başka bir kayıtla birleştirildi",
        body: `${source.trackingCode} numaralı bildiriminiz aynı sorun için açılmış ${target.trackingCode} kaydına eklendi. Takibe bu kodla devam edebilirsiniz.`,
        payload: { issueId: target.id, trackingCode: target.trackingCode, previousTrackingCode: source.trackingCode },
      },
      [actor.id],
    );
    events.add("notification.created", { userIds: recipients, type: NotificationType.ISSUE_MERGED, issueId: target.id });

    return {
      target: {
        id: updatedTarget.id,
        trackingCode: updatedTarget.trackingCode,
        reportCount,
        supportCount,
        priorityScore: newScore,
        urgencyScore,
      },
      source: { id: source.id, trackingCode: source.trackingCode, status: IssueStatus.DUPLICATE },
      movedReports: moved.count,
      notifiedCitizenCount: recipients.length,
    };
  });
  events.flush();
  return result;
}
