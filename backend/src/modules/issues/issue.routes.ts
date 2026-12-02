import type { FastifyInstance } from "fastify";
import { z } from "zod";
import type { Prisma } from "../../generated/prisma/client.ts";
import { CategoryGroup, IssueStatus, MobilityImpact, Priority, ReportChannel, UserRole } from "../../generated/prisma/enums.ts";
import { ok } from "../../lib/api-response.ts";
import { forbidden, notFound } from "../../lib/errors.ts";
import type { ServiceContext } from "../../lib/service-context.ts";
import { requireRoles } from "../../plugins/auth.ts";
import { isTeamInField } from "../dispatch/dispatch.service.ts";
import { EXCLUDED_FROM_STATS, OPEN_STATUSES, RESOLVED_STATUSES, isOpenStatus } from "./issue-status.ts";
import { ISSUE_STATUS_LABELS, geoReference, lifecycleOf, urgencyOf, type IssueLifecycle, type IssueUrgency } from "./issue-presenter.ts";

const STAFF = [UserRole.OPERATOR, UserRole.DEPT_MANAGER, UserRole.ANALYST, UserRole.ADMIN] as const;

const csv = <T extends z.ZodType<unknown, string>>(item: T) =>
  z
    .string()
    .transform((v) => v.split(",").map((s) => s.trim()).filter(Boolean))
    .pipe(z.array(item).max(50));

const listQuery = z.object({
  statuses: csv(z.enum(IssueStatus)).optional(),
  priorities: csv(z.enum(Priority)).optional(),
  groups: csv(z.enum(CategoryGroup)).optional(),
  /** Son kaç günde çözülenler de haritada gösterilsin (0 = gösterme) */
  resolvedWithinDays: z.coerce.number().int().min(0).max(365).default(7),
  q: z.string().trim().max(40).optional(),
  limit: z.coerce.number().int().min(1).max(1500).default(800),
});

const issueListSelect = {
  id: true,
  trackingCode: true,
  title: true,
  status: true,
  priority: true,
  priorityScore: true,
  recurrenceIndex: true,
  mobilityImpact: true,
  originChannel: true,
  urgencyScore: true,
  latitude: true,
  longitude: true,
  reportCount: true,
  supportCount: true,
  firstReportedAt: true,
  lastReportedAt: true,
  resolvedAt: true,
  slaResolveDue: true,
  slaBreached: true,
  nearCriticalFacility: true,
  updatedAt: true,
  version: true,
  category: { select: { code: true, nameTr: true, group: true, color: true, icon: true, winterOps: true } },
  neighbourhood: { select: { name: true } },
  assignedTeam: { select: { id: true, name: true } },
} satisfies Prisma.IssueSelect;

type IssueListRow = Prisma.IssueGetPayload<{ select: typeof issueListSelect }>;

export interface IssueListItem {
  id: string;
  trackingCode: string;
  title: string;
  status: IssueStatus;
  statusLabel: string;
  priority: Priority;
  priorityScore: number;
  urgency: IssueUrgency;
  lifecycle: IssueLifecycle;
  recurrenceIndex: number;
  mobilityImpact: MobilityImpact | null;
  originChannel: ReportChannel;
  /** Akıllı sınıflandırma aciliyeti (1–10) */
  urgencyScore: number | null;
  latitude: number;
  longitude: number;
  category: { code: string; name: string; group: CategoryGroup; color: string | null; icon: string | null; winterOps: boolean };
  neighbourhood: string | null;
  reportCount: number;
  supportCount: number;
  firstReportedAt: string;
  lastReportedAt: string;
  resolvedAt: string | null;
  slaResolveDue: string | null;
  slaBreached: boolean;
  nearCriticalFacility: boolean;
  assignedTeam: { id: string; name: string } | null;
  version: number;
  updatedAt: string;
}

export function toListItem(row: IssueListRow, now: Date): IssueListItem {
  const open = isOpenStatus(row.status);
  return {
    id: row.id,
    trackingCode: row.trackingCode,
    title: row.title,
    status: row.status,
    statusLabel: ISSUE_STATUS_LABELS[row.status],
    priority: row.priority,
    priorityScore: row.priorityScore.toNumber(),
    urgency: urgencyOf(row.priority, row.status),
    lifecycle: lifecycleOf(row.status, row.recurrenceIndex),
    recurrenceIndex: row.recurrenceIndex,
    mobilityImpact: row.mobilityImpact,
    originChannel: row.originChannel,
    urgencyScore: row.urgencyScore,
    latitude: row.latitude,
    longitude: row.longitude,
    category: {
      code: row.category.code,
      name: row.category.nameTr,
      group: row.category.group,
      color: row.category.color,
      icon: row.category.icon,
      winterOps: row.category.winterOps,
    },
    neighbourhood: row.neighbourhood?.name ?? null,
    reportCount: row.reportCount,
    supportCount: row.supportCount,
    firstReportedAt: row.firstReportedAt.toISOString(),
    lastReportedAt: row.lastReportedAt.toISOString(),
    resolvedAt: row.resolvedAt?.toISOString() ?? null,
    slaResolveDue: row.slaResolveDue?.toISOString() ?? null,
    slaBreached: row.slaBreached || (open && row.slaResolveDue !== null && row.slaResolveDue < now),
    nearCriticalFacility: row.nearCriticalFacility,
    assignedTeam: row.assignedTeam,
    version: row.version,
    updatedAt: row.updatedAt.toISOString(),
  };
}

export async function issueRoutes(app: FastifyInstance, ctx: ServiceContext): Promise<void> {
  /** Komuta haritası ve canlı akış: açık kayıtlar + son N günde çözülenler */
  app.get("/issues", { preHandler: [app.authenticate, requireRoles(...STAFF)] }, async (request) => {
    const query = listQuery.parse(request.query);
    const now = ctx.now();
    const statusFilter: Prisma.IssueWhereInput =
      query.statuses && query.statuses.length > 0
        ? { status: { in: query.statuses } }
        : {
            OR: [
              { status: { in: [...OPEN_STATUSES] } },
              ...(query.resolvedWithinDays > 0
                ? [
                    {
                      status: { in: [...RESOLVED_STATUSES] },
                      resolvedAt: { gte: new Date(now.getTime() - query.resolvedWithinDays * 86_400_000) },
                    },
                  ]
                : []),
            ],
          };
    const where: Prisma.IssueWhereInput = {
      AND: [
        statusFilter,
        { mergedIntoId: null, status: { notIn: [...EXCLUDED_FROM_STATS] } },
        request.user.role === UserRole.DEPT_MANAGER && request.user.departmentId
          ? { departmentId: request.user.departmentId }
          : {},
        query.priorities?.length ? { priority: { in: query.priorities } } : {},
        query.groups?.length ? { category: { group: { in: query.groups } } } : {},
        query.q ? { trackingCode: { contains: query.q.toUpperCase() } } : {},
      ],
    };
    const rows = await ctx.prisma.issue.findMany({
      where,
      select: issueListSelect,
      orderBy: [{ lastReportedAt: "desc" }],
      take: query.limit,
    });
    const items = rows.map((r) => toListItem(r, now));
    const count = <K extends string>(key: (i: IssueListItem) => K) =>
      items.reduce<Record<string, number>>((acc, i) => ((acc[key(i)] = (acc[key(i)] ?? 0) + 1), acc), {});
    return ok({
      items,
      summary: {
        total: items.length,
        byUrgency: count((i) => i.urgency),
        byLifecycle: count((i) => i.lifecycle),
        slaBreached: items.filter((i) => i.slaBreached && i.urgency !== "RESOLVED").length,
      },
      generatedAt: now.toISOString(),
    });
  });

  /** Seçilen arızanın tüm ayrıntısı (Ekip Ata paneli) */
  app.get("/issues/:id", { preHandler: [app.authenticate, requireRoles(...STAFF, UserRole.FIELD_AGENT)] }, async (request) => {
    const { id } = z.object({ id: z.uuid() }).parse(request.params);
    const now = ctx.now();
    const issue = await ctx.prisma.issue.findUnique({
      where: { id },
      select: {
        ...issueListSelect,
        description: true,
        addressText: true,
        departmentId: true,
        resolutionNote: true,
        resolutionActions: true,
        recurrenceOfId: true,
        assignedAt: true,
        startedAt: true,
        department: { select: { id: true, name: true } },
        weatherAlert: { select: { title: true, severity: true } },
        reports: {
          orderBy: { createdAt: "asc" },
          select: {
            id: true,
            createdAt: true,
            description: true,
            citizenUrgency: true,
            channel: true,
            wasMerged: true,
            mergeDistanceM: true,
            camera: { select: { id: true, code: true, name: true } },
            aiUrgency: true,
            aiSignals: true,
          },
        },
        attachments: {
          orderBy: { createdAt: "asc" },
          select: { id: true, kind: true, storageKey: true, createdAt: true, report: { select: { channel: true } } },
        },
        statusHistory: {
          orderBy: { createdAt: "asc" },
          select: { fromStatus: true, toStatus: true, note: true, createdAt: true, actor: { select: { role: true } } },
        },
      },
    });
    if (!issue) throw notFound("Sorun kaydı");
    const actor = request.user;
    if (actor.role === UserRole.DEPT_MANAGER && actor.departmentId !== issue.departmentId) throw forbidden();
    if (actor.role === UserRole.FIELD_AGENT) {
      const member = issue.assignedTeam
        ? await ctx.prisma.teamMember.count({ where: { teamId: issue.assignedTeam.id, userId: actor.id } })
        : 0;
      if (member === 0) throw forbidden("Bu iş ekibinize atanmamış.");
    }

    // Kronik nokta zinciri: bu noktada daha önce çözülen kayıtlar (en fazla 10)
    const chain: Array<{ id: string; trackingCode: string; firstReportedAt: string; resolvedAt: string | null }> = [];
    let cursor = issue.recurrenceOfId;
    while (cursor && chain.length < 10) {
      const prev = await ctx.prisma.issue.findUnique({
        where: { id: cursor },
        select: { id: true, trackingCode: true, firstReportedAt: true, resolvedAt: true, recurrenceOfId: true },
      });
      if (!prev) break;
      chain.push({
        id: prev.id,
        trackingCode: prev.trackingCode,
        firstReportedAt: prev.firstReportedAt.toISOString(),
        resolvedAt: prev.resolvedAt?.toISOString() ?? null,
      });
      cursor = prev.recurrenceOfId;
    }

    const { reports, attachments, statusHistory, department, weatherAlert, ...rest } = issue;
    return ok({
      ...toListItem(rest, now),
      description: issue.description,
      addressText: issue.addressText,
      resolutionNote: issue.resolutionNote,
      resolutionActions: issue.resolutionActions,
      assignedAt: issue.assignedAt?.toISOString() ?? null,
      startedAt: issue.startedAt?.toISOString() ?? null,
      department,
      weatherAlert,
      geo: geoReference(issue.latitude, issue.longitude),
      reports: reports.map((r) => ({ ...r, createdAt: r.createdAt.toISOString() })),
      attachments: attachments.map((a) => ({
        id: a.id,
        kind: a.kind,
        source: a.report?.channel ?? null,
        url: ctx.storage.publicUrl(a.storageKey),
        createdAt: a.createdAt.toISOString(),
      })),
      history: statusHistory.map((h) => ({
        from: h.fromStatus,
        to: h.toStatus,
        label: ISSUE_STATUS_LABELS[h.toStatus],
        note: h.note,
        at: h.createdAt.toISOString(),
        actorRole: h.actor?.role ?? null,
      })),
      recurrenceChain: chain,
    });
  });

  /** Ekipler: görev durumu, sahadaki son konum, açık iş sayısı */
  app.get("/teams", { preHandler: [app.authenticate, requireRoles(...STAFF)] }, async (request) => {
    const now = ctx.now();
    const teams = await ctx.prisma.team.findMany({
      where: {
        isActive: true,
        ...(request.user.role === UserRole.DEPT_MANAGER && request.user.departmentId
          ? { departmentId: request.user.departmentId }
          : {}),
      },
      orderBy: [{ department: { name: "asc" } }, { name: "asc" }],
      include: {
        department: { select: { id: true, name: true, code: true } },
        _count: { select: { issues: { where: { status: { in: [...OPEN_STATUSES] } } }, members: true } },
      },
    });
    return ok({
      items: teams.map((t) => ({
        id: t.id,
        name: t.name,
        department: t.department,
        vehicleCode: t.vehicleCode,
        dutyStatus: t.dutyStatus,
        isInField: isTeamInField(t, now, ctx.config.FIELD_LOCATION_TTL_MIN),
        location:
          t.lastLatitude !== null && t.lastLongitude !== null
            ? { latitude: t.lastLatitude, longitude: t.lastLongitude, updatedAt: t.lastLocationAt?.toISOString() ?? null }
            : null,
        base: t.baseLatitude !== null && t.baseLongitude !== null ? { latitude: t.baseLatitude, longitude: t.baseLongitude } : null,
        openTaskCount: t._count.issues,
        memberCount: t._count.members,
      })),
    });
  });

  // ── Herkese açık uçlar (oturum gerektirmez) ───────────────────────────

  app.get("/public/categories", async () => {
    const categories = await ctx.prisma.category.findMany({
      where: { isActive: true },
      orderBy: [{ group: "asc" }, { nameTr: "asc" }],
      select: {
        id: true,
        code: true,
        group: true,
        nameTr: true,
        icon: true,
        color: true,
        mergeEnabled: true,
        dedupRadiusM: true,
        winterOps: true,
        defaultDepartmentId: true,
      },
    });
    return ok({ items: categories });
  });

  /** Takip koduyla sorgulama — kişisel veri ve iç notlar içermez, konum ~100 m'ye yuvarlanır */
  app.get(
    "/public/track/:code",
    { config: { rateLimit: { max: 30, timeWindow: "1 minute" } } },
    async (request) => {
      const { code } = z
        .object({ code: z.string().trim().toUpperCase().regex(/^KG-\d{2}-[2-9A-Z]{8}$/, "Geçersiz takip kodu biçimi") })
        .parse(request.params);
      const issue = await ctx.prisma.issue.findUnique({
        where: { trackingCode: code },
        select: {
          trackingCode: true,
          status: true,
          recurrenceIndex: true,
          latitude: true,
          longitude: true,
          reportCount: true,
          firstReportedAt: true,
          resolvedAt: true,
          mergedIntoId: true,
          category: { select: { nameTr: true, group: true } },
          neighbourhood: { select: { name: true } },
          assignedTeam: { select: { department: { select: { name: true } } } },
          statusHistory: { orderBy: { createdAt: "asc" }, select: { toStatus: true, createdAt: true } },
          attachments: { where: { kind: "AFTER" }, select: { id: true } },
        },
      });
      if (!issue) throw notFound("Bu takip koduna ait bildirim");
      return ok({
        trackingCode: issue.trackingCode,
        status: issue.status,
        statusLabel: ISSUE_STATUS_LABELS[issue.status],
        lifecycle: lifecycleOf(issue.status, issue.recurrenceIndex),
        category: { name: issue.category.nameTr, group: issue.category.group },
        neighbourhood: issue.neighbourhood?.name ?? null,
        responsibleUnit: issue.assignedTeam?.department.name ?? null,
        approximateLocation: {
          latitude: Math.round(issue.latitude * 1000) / 1000,
          longitude: Math.round(issue.longitude * 1000) / 1000,
        },
        reportCount: issue.reportCount,
        firstReportedAt: issue.firstReportedAt.toISOString(),
        resolvedAt: issue.resolvedAt?.toISOString() ?? null,
        hasResolutionPhoto: issue.attachments.length > 0,
        timeline: issue.statusHistory.map((h) => ({
          status: h.toStatus,
          label: ISSUE_STATUS_LABELS[h.toStatus],
          at: h.createdAt.toISOString(),
        })),
      });
    },
  );
}
