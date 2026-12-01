import { Prisma } from "../../generated/prisma/client.ts";
import { AttachmentKind, IssueStatus, NotificationType, ResolutionAction, UserRole } from "../../generated/prisma/enums.ts";
import { PendingEvents } from "../../lib/domain-events.ts";
import { AppError, forbidden, notFound } from "../../lib/errors.ts";
import type { Actor, ServiceContext, TransactionClient } from "../../lib/service-context.ts";
import { assertTransition } from "../issues/issue-status.ts";
import type { IncomingFile } from "../media/image-processing.ts";
import { discardPhotos, storePhotos, type StoredPhoto } from "../media/photo-store.ts";
import { syncTeamDutyAfterWork } from "../dispatch/dispatch.service.ts";
import { geoReference } from "../issues/issue-presenter.ts";
import { notifyIssueFollowers, notifyUsers } from "../notifications/notification.service.ts";

// ─────────────────────────────────────────────────────────────
// Komutlar
// ─────────────────────────────────────────────────────────────

interface BaseCommand {
  issueId: string;
  /** İyimser kilit: istemcinin gördüğü sürüm. Verilirse ve güncel değilse 409 döner. */
  expectedVersion?: number | undefined;
}

/** Operatör / birim yöneticisi: sorunu bir saha ekibine atar (yeniden atama dahil) */
export interface AssignCommand extends BaseCommand {
  action: "ASSIGN";
  teamId: string;
  note?: string | undefined;
}

/** Saha ekibi: işe başladığını bildirir */
export interface StartCommand extends BaseCommand {
  action: "START";
  note?: string | undefined;
}

/** Saha ekibi: çözüm notu ve fotoğraflarla işi kapatır */
export interface ResolveCommand extends BaseCommand {
  action: "RESOLVE";
  resolutionNote: string;
  /** Çözüm sonrası fotoğraflar — en az 1 adet zorunlu */
  afterPhotos: readonly IncomingFile[];
  /** İsteğe bağlı müdahale öncesi fotoğraflar */
  beforePhotos?: readonly IncomingFile[] | undefined;
  /** Yapılan müdahaleler (kar küreme, tuzlama...) — kış operasyonu kategorilerinde zorunlu */
  actions?: readonly ResolutionAction[] | undefined;
}

export type WorkOrderCommand = AssignCommand | StartCommand | ResolveCommand;

export interface WorkOrderResult {
  action: WorkOrderCommand["action"];
  issue: {
    id: string;
    trackingCode: string;
    status: IssueStatus;
    previousStatus: IssueStatus;
    version: number;
    assignedTeam: { id: string; name: string; department: string } | null;
    assignedAt: string | null;
    startedAt: string | null;
    resolvedAt: string | null;
    resolutionHours: number | null;
    slaResolveDue: string | null;
    slaBreached: boolean;
  };
  assignmentId: string | null;
  attachments: Array<{ id: string; kind: AttachmentKind; url: string; width: number | null; height: number | null }>;
  notifiedCitizenCount: number;
  notifiedStaffCount: number;
}

const DISPATCH_ROLES: readonly UserRole[] = [UserRole.OPERATOR, UserRole.DEPT_MANAGER, UserRole.ADMIN];
const FIELD_ROLES: readonly UserRole[] = [UserRole.FIELD_AGENT, UserRole.DEPT_MANAGER, UserRole.ADMIN];

const issueSelect = {
  id: true,
  trackingCode: true,
  status: true,
  version: true,
  departmentId: true,
  assignedTeamId: true,
  firstReportedAt: true,
  verifiedAt: true,
  assignedAt: true,
  startedAt: true,
  resolvedAt: true,
  slaResolveDue: true,
  slaBreached: true,
  mergedIntoId: true,
  title: true,
  latitude: true,
  longitude: true,
  category: { select: { winterOps: true, nameTr: true } },
} satisfies Prisma.IssueSelect;

type IssueRow = Prisma.IssueGetPayload<{ select: typeof issueSelect }>;

// ─────────────────────────────────────────────────────────────
// Ana servis
// ─────────────────────────────────────────────────────────────

/**
 * İş emri yaşam döngüsü — tek giriş noktası:
 *
 *   ASSIGN  (OPERATOR | DEPT_MANAGER | ADMIN)
 *     NEW/VERIFIED/REOPENED/ON_HOLD/ASSIGNED/IN_PROGRESS → ASSIGNED
 *     · NEW ise önce otomatik VERIFIED kaydı düşülür (doğrulama + atama tek adım)
 *     · Önceki aktif atama kapatılır, yeni Assignment satırı açılır
 *     · Ekip üyelerine görev bildirimi, vatandaşlara "ekibe yönlendirildi" bildirimi
 *
 *   START   (atanan ekibin üyesi FIELD_AGENT | birim yöneticisi | ADMIN)
 *     ASSIGNED/ON_HOLD → IN_PROGRESS; vatandaşlara "ekip sahada" bildirimi
 *
 *   RESOLVE (atanan ekibin üyesi FIELD_AGENT | birim yöneticisi | ADMIN)
 *     ASSIGNED/IN_PROGRESS → RESOLVED
 *     · En az 1 "sonrası" fotoğrafı ve en az 10 karakterlik çözüm notu zorunlu
 *     · Fotoğraflar EXIF'ten arındırılıp depolanır, AFTER/BEFORE ek olarak kaydedilir
 *     · SLA ihlali çözüm anında kesinleşir (slaBreached)
 *     · Takip eden tüm vatandaşlara çözüm bildirimi (onay/itiraz çağrısıyla)
 *
 * Tüm değişiklikler tek işlemde yapılır; sürüm (version) kontrolü ile eşzamanlı
 * düzenlemeler 409 VERSION_CONFLICT ile reddedilir.
 */
export async function assignAndResolveWorkOrder(
  ctx: ServiceContext,
  actor: Actor,
  command: WorkOrderCommand,
): Promise<WorkOrderResult> {
  switch (command.action) {
    case "ASSIGN":
      return assignWorkOrder(ctx, actor, command);
    case "START":
      return startWorkOrder(ctx, actor, command);
    case "RESOLVE":
      return resolveWorkOrder(ctx, actor, command);
    default: {
      const exhaustive: never = command;
      throw new AppError("VALIDATION_ERROR", `Bilinmeyen işlem: ${String(exhaustive)}`);
    }
  }
}

// ─────────────────────────────────────────────────────────────
// ASSIGN
// ─────────────────────────────────────────────────────────────

async function assignWorkOrder(ctx: ServiceContext, actor: Actor, command: AssignCommand): Promise<WorkOrderResult> {
  if (!DISPATCH_ROLES.includes(actor.role)) throw forbidden("İş atamasını yalnızca operatör veya birim yöneticisi yapabilir.");
  const now = ctx.now();
  const events = new PendingEvents(ctx.events);

  const result = await ctx.prisma.$transaction(async (tx) => {
    const issue = await loadIssueForUpdate(tx, command.issueId);
    checkVersion(issue, command.expectedVersion);

    const team = await tx.team.findUnique({
      where: { id: command.teamId },
      include: { department: { select: { id: true, name: true } }, members: { select: { userId: true } } },
    });
    if (!team) throw notFound("Ekip");
    if (!team.isActive) throw new AppError("TEAM_INACTIVE", "Seçilen ekip aktif değil.");

    if (actor.role === UserRole.DEPT_MANAGER) {
      if (issue.departmentId !== actor.departmentId) throw forbidden("Yalnızca kendi biriminizin işlerini atayabilirsiniz.");
      if (team.departmentId !== actor.departmentId) {
        throw new AppError("TEAM_DEPARTMENT_MISMATCH", "Yalnızca kendi biriminizin ekiplerine atama yapabilirsiniz.");
      }
    }
    if (issue.status === IssueStatus.ASSIGNED && issue.assignedTeamId === team.id) {
      throw new AppError("CONFLICT", "Bu iş zaten bu ekibe atanmış.");
    }

    const previousStatus = issue.status;
    // NEW → VERIFIED → ASSIGNED: doğrulama adımı tarihçede ayrıca görünür (süre analizleri için)
    if (issue.status === IssueStatus.NEW) {
      assertTransition(IssueStatus.NEW, IssueStatus.VERIFIED, actor.role);
      await tx.issueStatusHistory.create({
        data: {
          issueId: issue.id,
          fromStatus: IssueStatus.NEW,
          toStatus: IssueStatus.VERIFIED,
          changedBy: actor.id,
          note: "Atama sırasında doğrulandı.",
          createdAt: now,
        },
      });
      assertTransition(IssueStatus.VERIFIED, IssueStatus.ASSIGNED, actor.role);
    } else {
      assertTransition(issue.status, IssueStatus.ASSIGNED, actor.role);
    }

    await tx.assignment.updateMany({
      where: { issueId: issue.id, unassignedAt: null },
      data: { unassignedAt: now },
    });
    const assignment = await tx.assignment.create({
      data: { issueId: issue.id, teamId: team.id, assignedById: actor.id, note: command.note ?? null, assignedAt: now },
    });

    const updated = await updateWithVersion(tx, issue, {
      status: IssueStatus.ASSIGNED,
      assignedTeamId: team.id,
      // Başka birimin ekibine yönlendirildiyse sorumluluk o birime geçer
      departmentId: team.departmentId,
      assignedAt: now,
      verifiedAt: issue.verifiedAt ?? now,
    });

    await tx.issueStatusHistory.create({
      data: {
        issueId: issue.id,
        fromStatus: previousStatus === IssueStatus.NEW ? IssueStatus.VERIFIED : previousStatus,
        toStatus: IssueStatus.ASSIGNED,
        changedBy: actor.id,
        note: command.note ?? `${team.name} ekibine atandı.`,
        createdAt: now,
      },
    });
    await tx.auditLog.create({
      data: {
        actorId: actor.id,
        action: "WORK_ORDER_ASSIGNED",
        entityType: "issue",
        entityId: issue.id,
        diff: {
          status: [previousStatus, IssueStatus.ASSIGNED],
          team: [issue.assignedTeamId, team.id],
          department: [issue.departmentId, team.departmentId],
        },
      },
    });

    const geo = geoReference(issue.latitude, issue.longitude);
    const staff = await notifyUsers(
      tx,
      team.members.map((m) => m.userId),
      {
        type: NotificationType.ISSUE_ASSIGNED,
        title: "Yeni iş emri",
        body: `${issue.trackingCode} · ${issue.title} · Koordinat: ${geo.decimal} (${geo.dms})`,
        payload: {
          issueId: issue.id,
          trackingCode: issue.trackingCode,
          assignmentId: assignment.id,
          latitude: issue.latitude,
          longitude: issue.longitude,
          googleMapsUrl: geo.googleMapsUrl,
          directionsUrl: geo.directionsUrl,
        },
      },
    );
    const citizens = await notifyIssueFollowers(
      tx,
      issue.id,
      {
        type: NotificationType.ISSUE_STATUS_CHANGED,
        title: "Bildiriminiz ilgili ekibe yönlendirildi",
        body: `${issue.trackingCode} numaralı bildiriminiz ${team.department.name} — ${team.name} ekibine atandı.`,
        payload: { issueId: issue.id, trackingCode: issue.trackingCode, status: IssueStatus.ASSIGNED },
      },
      [actor.id],
    );

    events.add("issue.status_changed", {
      issueId: issue.id,
      trackingCode: issue.trackingCode,
      from: previousStatus,
      to: IssueStatus.ASSIGNED,
      actorId: actor.id,
    });
    events.add("notification.created", {
      userIds: [...staff, ...citizens],
      type: NotificationType.ISSUE_ASSIGNED,
      issueId: issue.id,
    });

    return buildResult(ctx, tx, "ASSIGN", updated, previousStatus, assignment.id, [], citizens.length, staff.length);
  });

  events.flush();
  return result;
}

// ─────────────────────────────────────────────────────────────
// START
// ─────────────────────────────────────────────────────────────

async function startWorkOrder(ctx: ServiceContext, actor: Actor, command: StartCommand): Promise<WorkOrderResult> {
  if (!FIELD_ROLES.includes(actor.role)) throw forbidden("İşi yalnızca saha ekibi başlatabilir.");
  const now = ctx.now();
  const events = new PendingEvents(ctx.events);

  const result = await ctx.prisma.$transaction(async (tx) => {
    const issue = await loadIssueForUpdate(tx, command.issueId);
    checkVersion(issue, command.expectedVersion);
    await assertFieldAccess(tx, actor, issue);
    assertTransition(issue.status, IssueStatus.IN_PROGRESS, actor.role);

    const previousStatus = issue.status;
    const updated = await updateWithVersion(tx, issue, { status: IssueStatus.IN_PROGRESS, startedAt: issue.startedAt ?? now });
    if (issue.assignedTeamId) await syncTeamDutyAfterWork(tx, issue.assignedTeamId, "STARTED", now);
    await tx.issueStatusHistory.create({
      data: {
        issueId: issue.id,
        fromStatus: previousStatus,
        toStatus: IssueStatus.IN_PROGRESS,
        changedBy: actor.id,
        note: command.note ?? null,
        createdAt: now,
      },
    });
    await tx.auditLog.create({
      data: {
        actorId: actor.id,
        action: "WORK_ORDER_STARTED",
        entityType: "issue",
        entityId: issue.id,
        diff: { status: [previousStatus, IssueStatus.IN_PROGRESS] },
      },
    });

    const citizens = await notifyIssueFollowers(
      tx,
      issue.id,
      {
        type: NotificationType.ISSUE_STATUS_CHANGED,
        title: "Ekip sahada çalışmaya başladı",
        body: `${issue.trackingCode} numaralı bildiriminiz için ekip çalışmaya başladı.`,
        payload: { issueId: issue.id, trackingCode: issue.trackingCode, status: IssueStatus.IN_PROGRESS },
      },
      [actor.id],
    );

    events.add("issue.status_changed", {
      issueId: issue.id,
      trackingCode: issue.trackingCode,
      from: previousStatus,
      to: IssueStatus.IN_PROGRESS,
      actorId: actor.id,
    });
    events.add("notification.created", {
      userIds: citizens,
      type: NotificationType.ISSUE_STATUS_CHANGED,
      issueId: issue.id,
    });

    return buildResult(ctx, tx, "START", updated, previousStatus, null, [], citizens.length, 0);
  });

  events.flush();
  return result;
}

// ─────────────────────────────────────────────────────────────
// RESOLVE
// ─────────────────────────────────────────────────────────────

async function resolveWorkOrder(ctx: ServiceContext, actor: Actor, command: ResolveCommand): Promise<WorkOrderResult> {
  if (!FIELD_ROLES.includes(actor.role)) throw forbidden("İşi yalnızca saha ekibi kapatabilir.");
  const note = command.resolutionNote.trim();
  if (note.length < 10) {
    throw new AppError("VALIDATION_ERROR", "Çözüm notu en az 10 karakter olmalı.", {
      details: [{ field: "resolutionNote", issue: "too_short" }],
    });
  }
  if (command.afterPhotos.length === 0) {
    throw new AppError("PHOTO_REQUIRED", "İşi kapatmak için en az bir çözüm sonrası fotoğrafı yükleyin.");
  }

  // Erken yetki kontrolü — yetkisiz kullanıcının yüklediği dosyaları hiç işlememek için
  const preview = await ctx.prisma.issue.findUnique({ where: { id: command.issueId }, select: issueSelect });
  if (!preview) throw notFound("Sorun kaydı");
  await assertFieldAccess(ctx.prisma, actor, preview);
  const actions = [...new Set(command.actions ?? [])];
  if (preview.category.winterOps && actions.length === 0) {
    throw new AppError("VALIDATION_ERROR", "Kış operasyonu işlerinde yapılan müdahaleyi (kar küreme, tuzlama vb.) işaretleyin.", {
      details: [{ field: "actions", issue: "required" }],
    });
  }

  const now = ctx.now();
  const afterPhotos = await storePhotos(ctx.storage, command.afterPhotos, now);
  let beforePhotos: StoredPhoto[] = [];
  try {
    beforePhotos = command.beforePhotos?.length ? await storePhotos(ctx.storage, command.beforePhotos, now) : [];
  } catch (error) {
    await discardPhotos(ctx.storage, afterPhotos);
    throw error;
  }
  const allPhotos = [...beforePhotos, ...afterPhotos];
  const events = new PendingEvents(ctx.events);

  try {
    const result = await ctx.prisma.$transaction(async (tx) => {
      const issue = await loadIssueForUpdate(tx, command.issueId);
      checkVersion(issue, command.expectedVersion);
      await assertFieldAccess(tx, actor, issue);
      assertTransition(issue.status, IssueStatus.RESOLVED, actor.role);

      const previousStatus = issue.status;
      const slaBreached = issue.slaBreached || (issue.slaResolveDue !== null && now > issue.slaResolveDue);

      const updated = await updateWithVersion(tx, issue, {
        status: IssueStatus.RESOLVED,
        startedAt: issue.startedAt ?? now,
        resolvedAt: now,
        resolvedById: actor.id,
        resolutionNote: note,
        resolutionActions: actions,
        slaBreached,
      });
      if (issue.assignedTeamId) await syncTeamDutyAfterWork(tx, issue.assignedTeamId, "RESOLVED", now);

      if (previousStatus === IssueStatus.ASSIGNED) {
        // İşe başla adımı atlandıysa tarihçeye örtük başlangıç düşülür
        await tx.issueStatusHistory.create({
          data: {
            issueId: issue.id,
            fromStatus: IssueStatus.ASSIGNED,
            toStatus: IssueStatus.IN_PROGRESS,
            changedBy: actor.id,
            note: "Çözümle birlikte başlatıldı.",
            createdAt: now,
          },
        });
      }
      await tx.issueStatusHistory.create({
        data: {
          issueId: issue.id,
          fromStatus: previousStatus === IssueStatus.ASSIGNED ? IssueStatus.IN_PROGRESS : previousStatus,
          toStatus: IssueStatus.RESOLVED,
          changedBy: actor.id,
          note,
          createdAt: now,
        },
      });

      const attachmentRows = await Promise.all(
        [
          ...beforePhotos.map((p) => ({ photo: p, kind: AttachmentKind.BEFORE })),
          ...afterPhotos.map((p) => ({ photo: p, kind: AttachmentKind.AFTER })),
        ].map(({ photo, kind }) =>
          tx.attachment.create({
            data: {
              issueId: issue.id,
              uploadedBy: actor.id,
              kind,
              storageKey: photo.storageKey,
              mimeType: photo.mimeType,
              sizeBytes: photo.sizeBytes,
              width: photo.width,
              height: photo.height,
              sha256: photo.sha256,
              createdAt: now,
            },
            select: { id: true, kind: true, storageKey: true, width: true, height: true },
          }),
        ),
      );

      await tx.auditLog.create({
        data: {
          actorId: actor.id,
          action: "WORK_ORDER_RESOLVED",
          entityType: "issue",
          entityId: issue.id,
          diff: {
            status: [previousStatus, IssueStatus.RESOLVED],
            slaBreached,
            attachments: attachmentRows.map((a) => a.id),
          },
        },
      });

      const citizens = await notifyIssueFollowers(
        tx,
        issue.id,
        {
          type: NotificationType.ISSUE_RESOLVED,
          title: "Bildirdiğiniz sorun çözüldü",
          body: `${issue.trackingCode} numaralı bildiriminiz çözüldü: "${truncate(note, 140)}". Sorun devam ediyorsa 7 gün içinde itiraz edebilirsiniz.`,
          payload: {
            issueId: issue.id,
            trackingCode: issue.trackingCode,
            status: IssueStatus.RESOLVED,
            afterPhotoUrls: afterPhotos.map((p) => ctx.storage.publicUrl(p.storageKey)),
            feedbackDeadline: new Date(now.getTime() + 7 * 86_400_000).toISOString(),
          },
        },
        [actor.id],
      );

      events.add("issue.status_changed", {
        issueId: issue.id,
        trackingCode: issue.trackingCode,
        from: previousStatus,
        to: IssueStatus.RESOLVED,
        actorId: actor.id,
      });
      events.add("notification.created", {
        userIds: citizens,
        type: NotificationType.ISSUE_RESOLVED,
        issueId: issue.id,
      });

      return buildResult(
        ctx,
        tx,
        "RESOLVE",
        updated,
        previousStatus,
        null,
        attachmentRows,
        citizens.length,
        0,
      );
    });
    events.flush();
    return result;
  } catch (error) {
    await discardPhotos(ctx.storage, allPhotos);
    throw error;
  }
}

// ─────────────────────────────────────────────────────────────
// Yardımcılar
// ─────────────────────────────────────────────────────────────

type Reader = Pick<TransactionClient, "teamMember">;

/** Satırı işlem boyunca kilitler (aynı işe eşzamanlı müdahaleleri sıraya sokar) */
async function loadIssueForUpdate(tx: TransactionClient, issueId: string): Promise<IssueRow> {
  const locked = await tx.$queryRaw<Array<{ id: string }>>`SELECT id FROM issues WHERE id = ${issueId}::uuid FOR UPDATE`;
  if (locked.length === 0) throw notFound("Sorun kaydı");
  const issue = await tx.issue.findUniqueOrThrow({ where: { id: issueId }, select: issueSelect });
  if (issue.mergedIntoId) {
    throw new AppError("CONFLICT", "Bu kayıt başka bir kayıtla birleştirilmiş; ana kayıt üzerinden işlem yapın.");
  }
  return issue;
}

function checkVersion(issue: IssueRow, expected: number | undefined): void {
  if (expected !== undefined && expected !== issue.version) {
    throw new AppError(
      "VERSION_CONFLICT",
      `Kayıt siz görüntüledikten sonra değişti (beklenen sürüm ${expected}, güncel ${issue.version}). Sayfayı yenileyin.`,
    );
  }
}

async function assertFieldAccess(db: Reader, actor: Actor, issue: IssueRow): Promise<void> {
  if (actor.role === UserRole.ADMIN) return;
  if (actor.role === UserRole.DEPT_MANAGER) {
    if (issue.departmentId !== actor.departmentId) throw forbidden("Bu iş sizin biriminize ait değil.");
    return;
  }
  if (actor.role !== UserRole.FIELD_AGENT) throw forbidden();
  if (!issue.assignedTeamId) throw new AppError("INVALID_TRANSITION", "Bu iş henüz bir ekibe atanmamış.");
  const membership = await db.teamMember.findUnique({
    where: { teamId_userId: { teamId: issue.assignedTeamId, userId: actor.id } },
    select: { userId: true },
  });
  if (!membership) throw new AppError("NOT_TEAM_MEMBER", "Bu iş sizin ekibinize atanmamış.");
}

async function updateWithVersion(
  tx: TransactionClient,
  issue: IssueRow,
  data: Prisma.IssueUncheckedUpdateManyInput,
): Promise<IssueRow> {
  const { count } = await tx.issue.updateMany({
    where: { id: issue.id, version: issue.version },
    data: { ...data, version: { increment: 1 } },
  });
  if (count === 0) throw new AppError("VERSION_CONFLICT", "Kayıt eşzamanlı olarak değiştirildi. Lütfen tekrar deneyin.");
  return tx.issue.findUniqueOrThrow({ where: { id: issue.id }, select: issueSelect });
}

async function buildResult(
  ctx: ServiceContext,
  tx: TransactionClient,
  action: WorkOrderCommand["action"],
  issue: IssueRow,
  previousStatus: IssueStatus,
  assignmentId: string | null,
  attachments: ReadonlyArray<{ id: string; kind: AttachmentKind; storageKey: string; width: number | null; height: number | null }>,
  notifiedCitizenCount: number,
  notifiedStaffCount: number,
): Promise<WorkOrderResult> {
  const team = issue.assignedTeamId
    ? await tx.team.findUnique({
        where: { id: issue.assignedTeamId },
        select: { id: true, name: true, department: { select: { name: true } } },
      })
    : null;
  return {
    action,
    issue: {
      id: issue.id,
      trackingCode: issue.trackingCode,
      status: issue.status,
      previousStatus,
      version: issue.version,
      assignedTeam: team ? { id: team.id, name: team.name, department: team.department.name } : null,
      assignedAt: issue.assignedAt?.toISOString() ?? null,
      startedAt: issue.startedAt?.toISOString() ?? null,
      resolvedAt: issue.resolvedAt?.toISOString() ?? null,
      resolutionHours: issue.resolvedAt
        ? Math.round(((issue.resolvedAt.getTime() - issue.firstReportedAt.getTime()) / 3_600_000) * 10) / 10
        : null,
      slaResolveDue: issue.slaResolveDue?.toISOString() ?? null,
      slaBreached: issue.slaBreached,
    },
    assignmentId,
    attachments: attachments.map((a) => ({
      id: a.id,
      kind: a.kind,
      url: ctx.storage.publicUrl(a.storageKey),
      width: a.width,
      height: a.height,
    })),
    notifiedCitizenCount,
    notifiedStaffCount,
  };
}

function truncate(text: string, max: number): string {
  return text.length <= max ? text : `${text.slice(0, max - 1)}…`;
}
