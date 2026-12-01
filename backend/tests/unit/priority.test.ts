import { describe, expect, it } from "vitest";
import { AlertSeverity, Priority } from "../../src/generated/prisma/enums.ts";
import { computePriority, isMoreUrgent, priorityFromScore } from "../../src/modules/issues/priority.ts";

const base = {
  categoryBaseWeight: 7,
  reportCount: 1,
  supportCount: 0,
  averageCitizenUrgency: 2,
  nearCriticalFacility: false,
  weatherAlertSeverity: null,
  recurrenceIndex: 0,
};

describe("computePriority", () => {
  it("tek bildirimde yalnızca kategori ve aciliyet puanı verir", () => {
    const r = computePriority(base);
    expect(r.breakdown.reports).toBe(0);
    expect(r.score).toBe(28 + 2.5);
    expect(r.priority).toBe(Priority.P4);
  });

  it("bildirim sayısı arttıkça puan logaritmik artar ve 20'de doyar", () => {
    const s2 = computePriority({ ...base, reportCount: 2 }).breakdown.reports;
    const s4 = computePriority({ ...base, reportCount: 4 }).breakdown.reports;
    const s100 = computePriority({ ...base, reportCount: 100 }).breakdown.reports;
    expect(s2).toBe(7);
    expect(s4).toBe(14);
    expect(s100).toBe(20);
  });

  it("kritik tesis, hava uyarısı ve tekrar puanı ekler; toplam 100'ü aşmaz", () => {
    const r = computePriority({
      categoryBaseWeight: 10,
      reportCount: 500,
      supportCount: 500,
      averageCitizenUrgency: 3,
      nearCriticalFacility: true,
      weatherAlertSeverity: AlertSeverity.RED,
      recurrenceIndex: 9,
    });
    expect(r.score).toBe(100);
    expect(r.priority).toBe(Priority.P1);
  });

  it("kış operasyonunda ulaşım etkisi puanı artırır", () => {
    const none = computePriority(base).score;
    expect(computePriority({ ...base, mobilityImpact: "SLOWED" }).score).toBe(none + 3);
    expect(computePriority({ ...base, mobilityImpact: "BLOCKED" }).breakdown.mobility).toBe(10);
  });

  it("puan → öncelik eşikleri", () => {
    expect(priorityFromScore(75)).toBe(Priority.P1);
    expect(priorityFromScore(55)).toBe(Priority.P2);
    expect(priorityFromScore(35)).toBe(Priority.P3);
    expect(priorityFromScore(34.99)).toBe(Priority.P4);
    expect(isMoreUrgent(Priority.P1, Priority.P2)).toBe(true);
    expect(isMoreUrgent(Priority.P3, Priority.P3)).toBe(false);
  });
});
