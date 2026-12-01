import { IssueStatus, UserRole } from "../../generated/prisma/enums.ts";
import { AppError } from "../../lib/errors.ts";

/** Hâlâ müdahale bekleyen (açık) durumlar — tekilleştirme ve SLA bu durumlara bakar */
export const OPEN_STATUSES: readonly IssueStatus[] = [
  IssueStatus.NEW,
  IssueStatus.VERIFIED,
  IssueStatus.ASSIGNED,
  IssueStatus.IN_PROGRESS,
  IssueStatus.ON_HOLD,
  IssueStatus.REOPENED,
];

/** Çözülmüş sayılan durumlar — tekrar (kronik nokta) analizi bu durumlara bakar */
export const RESOLVED_STATUSES: readonly IssueStatus[] = [IssueStatus.RESOLVED, IssueStatus.CLOSED];

/** İstatistiklerden tamamen dışlanan durumlar */
export const EXCLUDED_FROM_STATS: readonly IssueStatus[] = [IssueStatus.REJECTED, IssueStatus.DUPLICATE];

export function isOpenStatus(status: IssueStatus): boolean {
  return OPEN_STATUSES.includes(status);
}

const STAFF_DISPATCH: readonly UserRole[] = [UserRole.OPERATOR, UserRole.DEPT_MANAGER, UserRole.ADMIN];
const FIELD: readonly UserRole[] = [UserRole.FIELD_AGENT, UserRole.DEPT_MANAGER, UserRole.ADMIN];

/**
 * Durum makinesi: kaynak → hedef → bu geçişi yapabilecek roller.
 * Tüm durum değişiklikleri `assertTransition` üzerinden geçer.
 */
const TRANSITIONS: Readonly<Partial<Record<IssueStatus, Partial<Record<IssueStatus, readonly UserRole[]>>>>> = {
  [IssueStatus.NEW]: {
    [IssueStatus.VERIFIED]: STAFF_DISPATCH,
    [IssueStatus.ASSIGNED]: STAFF_DISPATCH,
    [IssueStatus.REJECTED]: STAFF_DISPATCH,
    [IssueStatus.DUPLICATE]: STAFF_DISPATCH,
  },
  [IssueStatus.VERIFIED]: {
    [IssueStatus.ASSIGNED]: STAFF_DISPATCH,
    [IssueStatus.REJECTED]: STAFF_DISPATCH,
    [IssueStatus.DUPLICATE]: STAFF_DISPATCH,
    [IssueStatus.ON_HOLD]: STAFF_DISPATCH,
  },
  [IssueStatus.ASSIGNED]: {
    [IssueStatus.ASSIGNED]: STAFF_DISPATCH, // başka ekibe yeniden atama
    [IssueStatus.IN_PROGRESS]: FIELD,
    [IssueStatus.RESOLVED]: FIELD,
    [IssueStatus.ON_HOLD]: [...STAFF_DISPATCH, UserRole.FIELD_AGENT],
  },
  [IssueStatus.IN_PROGRESS]: {
    [IssueStatus.ASSIGNED]: STAFF_DISPATCH,
    [IssueStatus.RESOLVED]: FIELD,
    [IssueStatus.ON_HOLD]: [...STAFF_DISPATCH, UserRole.FIELD_AGENT],
  },
  [IssueStatus.ON_HOLD]: {
    [IssueStatus.ASSIGNED]: STAFF_DISPATCH,
    [IssueStatus.IN_PROGRESS]: FIELD,
  },
  [IssueStatus.RESOLVED]: {
    [IssueStatus.CLOSED]: [UserRole.CITIZEN, ...STAFF_DISPATCH],
    [IssueStatus.REOPENED]: [UserRole.CITIZEN, ...STAFF_DISPATCH],
  },
  [IssueStatus.REOPENED]: {
    [IssueStatus.ASSIGNED]: STAFF_DISPATCH,
    [IssueStatus.REJECTED]: STAFF_DISPATCH,
  },
};

export function allowedTransitions(from: IssueStatus, role: UserRole): IssueStatus[] {
  const targets = TRANSITIONS[from] ?? {};
  return (Object.keys(targets) as IssueStatus[]).filter((to) => targets[to]?.includes(role) ?? false);
}

export function assertTransition(from: IssueStatus, to: IssueStatus, role: UserRole): void {
  const roles = TRANSITIONS[from]?.[to];
  if (roles === undefined) {
    throw new AppError("INVALID_TRANSITION", `${from} durumundan ${to} durumuna geçilemez.`);
  }
  if (!roles.includes(role)) {
    throw new AppError("FORBIDDEN", `${role} rolü ${from} → ${to} geçişini yapamaz.`);
  }
}
