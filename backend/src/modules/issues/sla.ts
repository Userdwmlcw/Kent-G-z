import type { Priority } from "../../generated/prisma/enums.ts";

export interface SlaPolicyLike {
  responseMinutes: number;
  resolveMinutes: number;
}

/** Politika bulunamazsa kullanılan varsayılan SLA süreleri (dakika) */
export const DEFAULT_SLA: Record<Priority, SlaPolicyLike> = {
  P1: { responseMinutes: 60, resolveMinutes: 8 * 60 },
  P2: { responseMinutes: 4 * 60, resolveMinutes: 48 * 60 },
  P3: { responseMinutes: 24 * 60, resolveMinutes: 5 * 24 * 60 },
  P4: { responseMinutes: 48 * 60, resolveMinutes: 14 * 24 * 60 },
};

export interface SlaDueDates {
  slaResponseDue: Date;
  slaResolveDue: Date;
}

export function computeSlaDueDates(reportedAt: Date, policy: SlaPolicyLike): SlaDueDates {
  return {
    slaResponseDue: new Date(reportedAt.getTime() + policy.responseMinutes * 60_000),
    slaResolveDue: new Date(reportedAt.getTime() + policy.resolveMinutes * 60_000),
  };
}
