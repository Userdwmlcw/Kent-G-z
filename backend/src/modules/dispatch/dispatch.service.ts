import { IssueStatus, NotificationType, TeamDutyStatus, UserRole } from "../../generated/prisma/enums.ts";
import { AppError, forbidden, notFound } from "../../lib/errors.ts";
import { haversineMeters, type LatLng } from "../../lib/geo.ts";
import type { Actor, ServiceContext, TransactionClient } from "../../lib/service-context.ts";
import { OPEN_STATUSES } from "../issues/issue-status.ts";
import { geoReference } from "../issues/issue-presenter.ts";
import { notifyUsers } from "../notifications/notification.service.ts";

/**
 * SAHA ÖNCELİKLİ YÖNLENDİRME
 *
 * Amaç: her iş için merkezden (şantiye/garaj) araç çıkarmak yerine, o anda sahada olan ve
 * soruna en yakın ekibi öne çıkarmak. Böylece yol, yakıt ve zaman maliyeti düşer.
 *
 *  - Saha uygulaması açık olan personel konumunu periyodik olarak gönderir (`updateFieldLocation`).
 *  - Konumu FIELD_LOCATION_TTL_MIN dakikadan yeni ve görev durumu OFF_DUTY olmayan ekip "sahada" sayılır.
 *  - Yeni bir sorun açıldığında, aynı birimin NEARBY_DISPATCH_RADIUS_KM içindeki sahadaki
 *    ekiplerine anında bildirim düşer (`notifyNearbyFieldTeams`).
 *  - Operatör "Ekip Ata" panelinde `suggestTeams` sıralamasını görür: sahadaki yakın ekipler
 *    önce; her öneride merkezden çıkışa göre tahmini km / dakika / TL tasarrufu gösterilir.
 */

export interface DispatchAssumptions {
  roadFactor: number;
  avgSpeedKmh: number;
  costPerKmTry: number;
  locationTtlMinutes: number;
}

export type DispatchSource = "FIELD" | "BASE" | "UNKNOWN";

export interface TeamSuggestion {
  team: { id: string; name: string; department: { id: string; name: string }; vehicleCode: string | null };
  dutyStatus: TeamDutyStatus;
  isInField: boolean;
  /** Mesafenin hangi noktadan hesaplandığı: sahadaki son konum / şantiye / bilinmiyor */
  source: DispatchSource;
  location: { latitude: number; longitude: number; updatedAt: string | null; ageMinutes: number | null } | null;
  /** Tahmini yol mesafesi (km) — kuş uçuşu × yol katsayısı */
  distanceKm: number | null;
  etaMinutes: number | null;
  estimatedCostTry: number | null;
  /** Aynı ekip merkezden çıksaydı gidilecek yol (km) */
  baseDistanceKm: number | null;
  /** Merkezden çıkışa göre tasarruf */
  savings: { km: number; minutes: number; costTry: number } | null;
  openTaskCount: number;
  score: number;
  recommended: boolean;
  reasons: string[];
}

export interface TeamSuggestionResult {
  issue: { id: string; trackingCode: string; latitude: number; longitude: number; departmentId: string };
  suggestions: TeamSuggestion[];
  assumptions: DispatchAssumptions;
}

function assumptionsOf(ctx: ServiceContext): DispatchAssumptions {
  return {
    roadFactor: ctx.config.DISPATCH_ROAD_FACTOR,
    avgSpeedKmh: ctx.config.DISPATCH_AVG_SPEED_KMH,
    costPerKmTry: ctx.config.DISPATCH_COST_PER_KM_TRY,
    locationTtlMinutes: ctx.config.FIELD_LOCATION_TTL_MIN,
  };
}

interface TeamLocationState {
  dutyStatus: TeamDutyStatus;
  lastLatitude: number | null;
  lastLongitude: number | null;
  lastLocationAt: Date | null;
}

export function isTeamInField(team: TeamLocationState, now: Date, ttlMinutes: number): boolean {
  return (
    team.dutyStatus !== TeamDutyStatus.OFF_DUTY &&
    team.lastLatitude !== null &&
    team.lastLongitude !== null &&
    team.lastLocationAt !== null &&
    now.getTime() - team.lastLocationAt.getTime() <= ttlMinutes * 60_000
  );
}

const round1 = (v: number): number => Math.round(v * 10) / 10;

function roadKm(a: LatLng, b: LatLng, roadFactor: number): number {
  return (haversineMeters(a, b) / 1000) * roadFactor;
}

/**
 * Bir sorun için ekip önerileri — skor düşük olan önce gelir.
 *   skor = etkinMesafe(km) + 1.5 × açıkİşSayısı + (ON_TASK ? 1 : 0) + (sahada değil ? 3 : 0)
 * "Sahada değil" cezası, aynı mesafedeki iki ekipten sahada olanın öne geçmesini sağlar.
 */
export async function suggestTeams(ctx: ServiceContext, actor: Actor, issueId: string): Promise<TeamSuggestionResult> {
  const issue = await ctx.prisma.issue.findUnique({
    where: { id: issueId },
    select: { id: true, trackingCode: true, latitude: true, longitude: true, departmentId: true },
  });
  if (!issue) throw notFound("Sorun kaydı");
  if (actor.role === UserRole.DEPT_MANAGER && actor.departmentId !== issue.departmentId) {
    throw forbidden("Bu iş sizin biriminize ait değil.");
  }

  const now = ctx.now();
  const a = assumptionsOf(ctx);
  const teams = await ctx.prisma.team.findMany({
    where: { departmentId: issue.departmentId, isActive: true },
    include: {
      department: { select: { id: true, name: true } },
      _count: { select: { issues: { where: { status: { in: [...OPEN_STATUSES] } } } } },
    },
  });

  const suggestions = teams.map((team): TeamSuggestion => {
    const inField = isTeamInField(team, now, a.locationTtlMinutes);
    const reasons: string[] = [];
    const current =
      team.lastLatitude !== null && team.lastLongitude !== null
        ? { latitude: team.lastLatitude, longitude: team.lastLongitude }
        : null;
    const base =
      team.baseLatitude !== null && team.baseLongitude !== null
        ? { latitude: team.baseLatitude, longitude: team.baseLongitude }
        : null;

    const fieldKm = inField && current ? roadKm(current, issue, a.roadFactor) : null;
    const baseKm = base ? roadKm(base, issue, a.roadFactor) : null;
    const distanceKm = fieldKm ?? baseKm;
    const source: DispatchSource = fieldKm !== null ? "FIELD" : baseKm !== null ? "BASE" : "UNKNOWN";
    const openTaskCount = team._count.issues;

    if (source === "FIELD") reasons.push(`Sahada, soruna ~${round1(fieldKm ?? 0)} km uzaklıkta`);
    else if (source === "BASE") reasons.push("Şantiyeden çıkış gerekir");
    else reasons.push("Konum bilgisi yok");
    if (team.dutyStatus === TeamDutyStatus.ON_TASK) reasons.push("Şu an başka bir işte");
    if (openTaskCount > 0) reasons.push(`${openTaskCount} açık işi var`);
    else reasons.push("Bekleyen işi yok");

    const score =
      (distanceKm ?? 50) + 1.5 * openTaskCount + (team.dutyStatus === TeamDutyStatus.ON_TASK ? 1 : 0) + (inField ? 0 : 3);
    const savings =
      fieldKm !== null && baseKm !== null && baseKm > fieldKm
        ? {
            km: round1(baseKm - fieldKm),
            minutes: Math.round(((baseKm - fieldKm) / a.avgSpeedKmh) * 60),
            costTry: Math.round((baseKm - fieldKm) * a.costPerKmTry),
          }
        : null;

    return {
      team: { id: team.id, name: team.name, department: team.department, vehicleCode: team.vehicleCode },
      dutyStatus: team.dutyStatus,
      isInField: inField,
      source,
      location: current
        ? {
            ...current,
            updatedAt: team.lastLocationAt?.toISOString() ?? null,
            ageMinutes: team.lastLocationAt ? Math.round((now.getTime() - team.lastLocationAt.getTime()) / 60_000) : null,
          }
        : null,
      distanceKm: distanceKm === null ? null : round1(distanceKm),
      etaMinutes: distanceKm === null ? null : Math.max(1, Math.round((distanceKm / a.avgSpeedKmh) * 60)),
      estimatedCostTry: distanceKm === null ? null : Math.round(distanceKm * a.costPerKmTry),
      baseDistanceKm: baseKm === null ? null : round1(baseKm),
      savings,
      openTaskCount,
      score: round1(score),
      recommended: false,
      reasons,
    };
  });

  suggestions.sort((x, y) => x.score - y.score);
  const first = suggestions[0];
  if (first) first.recommended = true;

  return {
    issue: {
      id: issue.id,
      trackingCode: issue.trackingCode,
      latitude: issue.latitude,
      longitude: issue.longitude,
      departmentId: issue.departmentId,
    },
    suggestions,
    assumptions: a,
  };
}

/**
 * Yeni açılan sorunu, aynı birimin yakındaki sahadaki ekiplerine anında iletir.
 * `createOrMergeReport` işlemi içinde çağrılır; bildirim alan kullanıcı kimliklerini döner.
 */
export async function notifyNearbyFieldTeams(
  ctx: ServiceContext,
  tx: TransactionClient,
  issue: { id: string; trackingCode: string; title: string; latitude: number; longitude: number; departmentId: string },
): Promise<string[]> {
  const now = ctx.now();
  const teams = await tx.team.findMany({
    where: {
      departmentId: issue.departmentId,
      isActive: true,
      dutyStatus: { not: TeamDutyStatus.OFF_DUTY },
      lastLocationAt: { gte: new Date(now.getTime() - ctx.config.FIELD_LOCATION_TTL_MIN * 60_000) },
    },
    include: { members: { select: { userId: true } } },
  });
  const geo = geoReference(issue.latitude, issue.longitude);
  const recipients: string[] = [];
  for (const team of teams) {
    if (team.lastLatitude === null || team.lastLongitude === null) continue;
    const km = roadKm({ latitude: team.lastLatitude, longitude: team.lastLongitude }, issue, ctx.config.DISPATCH_ROAD_FACTOR);
    if (km > ctx.config.NEARBY_DISPATCH_RADIUS_KM) continue;
    const sent = await notifyUsers(
      tx,
      team.members.map((m) => m.userId),
      {
        type: NotificationType.NEARBY_ISSUE,
        title: `Yakınınızda yeni iş (~${round1(km)} km)`,
        body: `${issue.title} · ${issue.trackingCode} · Konum: ${geo.decimal}`,
        payload: {
          issueId: issue.id,
          trackingCode: issue.trackingCode,
          teamId: team.id,
          distanceKm: round1(km),
          latitude: issue.latitude,
          longitude: issue.longitude,
          directionsUrl: geo.directionsUrl,
        },
      },
    );
    recipients.push(...sent);
  }
  return recipients;
}

// ─────────────────────────────────────────────────────────────
// Saha personeli: konum ve görev durumu
// ─────────────────────────────────────────────────────────────

export interface FieldStatus {
  teams: Array<{
    id: string;
    name: string;
    department: string;
    dutyStatus: TeamDutyStatus;
    lastLocationAt: string | null;
    isInField: boolean;
  }>;
}

async function memberTeamIds(ctx: ServiceContext, actor: Actor): Promise<string[]> {
  if (actor.role !== UserRole.FIELD_AGENT) throw forbidden("Bu işlem yalnızca saha personeli içindir.");
  const memberships = await ctx.prisma.teamMember.findMany({ where: { userId: actor.id }, select: { teamId: true } });
  if (memberships.length === 0) throw new AppError("NOT_TEAM_MEMBER", "Herhangi bir ekibe kayıtlı değilsiniz.");
  return memberships.map((m) => m.teamId);
}

export async function getFieldStatus(ctx: ServiceContext, actor: Actor): Promise<FieldStatus> {
  const ids = await memberTeamIds(ctx, actor);
  const now = ctx.now();
  const teams = await ctx.prisma.team.findMany({
    where: { id: { in: ids } },
    include: { department: { select: { name: true } } },
    orderBy: { name: "asc" },
  });
  return {
    teams: teams.map((t) => ({
      id: t.id,
      name: t.name,
      department: t.department.name,
      dutyStatus: t.dutyStatus,
      lastLocationAt: t.lastLocationAt?.toISOString() ?? null,
      isInField: isTeamInField(t, now, ctx.config.FIELD_LOCATION_TTL_MIN),
    })),
  };
}

/** Saha uygulamasından gelen konum — kullanıcının üyesi olduğu tüm ekiplerin konumu güncellenir */
export async function updateFieldLocation(
  ctx: ServiceContext,
  actor: Actor,
  input: { latitude: number; longitude: number; accuracyM?: number | undefined },
): Promise<FieldStatus> {
  const ids = await memberTeamIds(ctx, actor);
  const now = ctx.now();
  await ctx.prisma.team.updateMany({
    where: { id: { in: ids } },
    data: {
      lastLatitude: input.latitude,
      lastLongitude: input.longitude,
      lastLocationAccuracyM: input.accuracyM ?? null,
      lastLocationAt: now,
    },
  });
  // Vardiya dışıyken konum gönderen ekip sahaya çıkmış sayılır
  await ctx.prisma.team.updateMany({
    where: { id: { in: ids }, dutyStatus: TeamDutyStatus.OFF_DUTY },
    data: { dutyStatus: TeamDutyStatus.AVAILABLE, dutyChangedAt: now },
  });
  return getFieldStatus(ctx, actor);
}

export async function setDutyStatus(ctx: ServiceContext, actor: Actor, dutyStatus: TeamDutyStatus): Promise<FieldStatus> {
  const ids = await memberTeamIds(ctx, actor);
  await ctx.prisma.team.updateMany({
    where: { id: { in: ids } },
    data: { dutyStatus, dutyChangedAt: ctx.now() },
  });
  return getFieldStatus(ctx, actor);
}

/** İş başlarken ekip ON_TASK olur; çözümden sonra elinde başka işi kalmadıysa AVAILABLE olur */
export async function syncTeamDutyAfterWork(
  tx: TransactionClient,
  teamId: string,
  event: "STARTED" | "RESOLVED",
  now: Date,
): Promise<void> {
  if (event === "STARTED") {
    await tx.team.updateMany({
      where: { id: teamId },
      data: { dutyStatus: TeamDutyStatus.ON_TASK, dutyChangedAt: now },
    });
    return;
  }
  const stillWorking = await tx.issue.count({ where: { assignedTeamId: teamId, status: IssueStatus.IN_PROGRESS } });
  if (stillWorking === 0) {
    await tx.team.updateMany({
      where: { id: teamId, dutyStatus: TeamDutyStatus.ON_TASK },
      data: { dutyStatus: TeamDutyStatus.AVAILABLE, dutyChangedAt: now },
    });
  }
}
