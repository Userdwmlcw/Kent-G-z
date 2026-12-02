import { CameraCondition, IssueStatus, ReportChannel } from "../../generated/prisma/enums.ts";
import { AppError, notFound } from "../../lib/errors.ts";
import type { Actor, ServiceContext } from "../../lib/service-context.ts";
import { addObservation } from "../cameras/camera.service.ts";
import { createOrMergeReport, type CreateOrMergeResult, type CreateReportInput } from "../reports/report.service.ts";
import { assignAndResolveWorkOrder, type WorkOrderResult } from "../work-orders/work-order.service.ts";

export interface StaffReportInput extends Omit<CreateReportInput, "channel" | "isAnonymous" | "cameraId"> {
  /** Kameradan tespit edildiyse kamera */
  cameraId?: string | undefined;
  /** Kameradaki durum değerlendirmesi — kamera gözlem kaydına da yazılır */
  observedCondition?: CameraCondition | undefined;
  /** Verilirse sorun aynı adımda bu ekibe atanır */
  assignTeamId?: string | undefined;
  assignNote?: string | undefined;
  /** Kanal: varsayılan kameradan CAMERA, değilse STAFF_OBSERVATION; sensör/drone kendi kanalını verir */
  channel?: ReportChannel | undefined;
}

export interface StaffReportResult {
  report: CreateOrMergeResult;
  assignment: WorkOrderResult | null;
  /** Atama yapılmadıysa nedeni (ör. birleşilen kayıt zaten bu ekipte) */
  assignmentSkipped: string | null;
}

const ASSIGNABLE: readonly IssueStatus[] = [
  IssueStatus.NEW,
  IssueStatus.VERIFIED,
  IssueStatus.REOPENED,
  IssueStatus.ON_HOLD,
  IssueStatus.ASSIGNED,
  IssueStatus.IN_PROGRESS,
];

/**
 * Merkez birimlerin (kamera izleme, koordinasyon) bizzat raporladığı sorun.
 *
 *  1. Kayıt vatandaş bildirimiyle aynı algoritmadan geçer (tekilleştirme, tekrar, öncelik) —
 *     aynı noktada açık kayıt varsa birleştirilir; kanal CAMERA veya STAFF_OBSERVATION olur.
 *  2. Kameradan geldiyse kamera gözlem kaydı oluşturulur ve sorunla ilişkilendirilir.
 *  3. `assignTeamId` verildiyse iş aynı adımda saha ekibine atanır; ekip üyelerine koordinatlı
 *     iş emri bildirimi düşer.
 */
export async function createStaffReport(ctx: ServiceContext, actor: Actor, input: StaffReportInput): Promise<StaffReportResult> {
  if (input.cameraId) {
    const camera = await ctx.prisma.camera.findUnique({ where: { id: input.cameraId }, select: { id: true, isActive: true } });
    if (!camera || !camera.isActive) throw notFound("Kamera");
  }
  if (input.assignTeamId) {
    const team = await ctx.prisma.team.findUnique({ where: { id: input.assignTeamId }, select: { id: true } });
    if (!team) throw notFound("Ekip");
  }

  const { cameraId, observedCondition, assignTeamId, assignNote, channel, ...rest } = input;
  const report = await createOrMergeReport(ctx, actor, {
    ...rest,
    cameraId,
    isAnonymous: false,
    channel: channel ?? (cameraId ? ReportChannel.CAMERA : ReportChannel.STAFF_OBSERVATION),
  });

  if (cameraId) {
    await addObservation(ctx, actor, cameraId, {
      condition: observedCondition ?? CameraCondition.OTHER,
      note: input.description,
      issueId: report.issue.id,
    });
  }

  let assignment: WorkOrderResult | null = null;
  let assignmentSkipped: string | null = null;
  if (assignTeamId) {
    const issue = await ctx.prisma.issue.findUniqueOrThrow({
      where: { id: report.issue.id },
      select: { status: true, assignedTeamId: true, version: true },
    });
    if (issue.assignedTeamId === assignTeamId) {
      assignmentSkipped = "Kayıt zaten bu ekibe atanmış.";
    } else if (!ASSIGNABLE.includes(issue.status)) {
      assignmentSkipped = "Kayıt bu durumda atanamaz.";
    } else {
      try {
        assignment = await assignAndResolveWorkOrder(ctx, actor, {
          action: "ASSIGN",
          issueId: report.issue.id,
          teamId: assignTeamId,
          note: assignNote ?? (cameraId ? "Kamera izleme merkezinden gönderildi." : "Merkez gözlemiyle gönderildi."),
          expectedVersion: issue.version,
        });
      } catch (error) {
        if (error instanceof AppError) assignmentSkipped = error.message;
        else throw error;
      }
    }
  }

  return { report, assignment, assignmentSkipped };
}
