import { describe, expect, it } from "vitest";
import { containerState, estimateFillRate, predictFullAt, shouldDispatch } from "../../src/modules/waste/waste.service.ts";

const T0 = new Date("2026-12-01T08:00:00Z");
const at = (h: number) => new Date(T0.getTime() + h * 3_600_000);

describe("doluluk hızı ve tahmin", () => {
  it("doğrusal artışta eğimi bulur", () => {
    const r = estimateFillRate([0, 1, 2, 3, 4].map((h) => ({ fillPercent: 10 + 5 * h, recordedAt: at(h) })));
    expect(r).toBeCloseTo(5);
  });

  it("tek okuma veya çok kısa aralıkta hız hesaplanmaz", () => {
    expect(estimateFillRate([{ fillPercent: 10, recordedAt: at(0) }])).toBeNull();
    expect(estimateFillRate([{ fillPercent: 10, recordedAt: at(0) }, { fillPercent: 11, recordedAt: at(0.1) }])).toBeNull();
  });

  it("dolma zamanı tahmini", () => {
    expect(predictFullAt(70, 85, 5, at(0))?.toISOString()).toBe(at(3).toISOString());
    expect(predictFullAt(90, 85, 5, at(0))?.toISOString()).toBe(at(0).toISOString());
    expect(predictFullAt(40, 85, 0.1, at(0))).toBeNull();
  });
});

describe("görev kararı", () => {
  const base = { fullThreshold: 85, nearFullThreshold: 70 };
  it("eşik aşılınca görev açılır", () => {
    expect(shouldDispatch({ ...base, fillPercent: 86, predictedFullAt: null }, at(0), 3).dispatch).toBe(true);
  });
  it("yakında dolu ve 3 saat içinde dolacaksa taşmadan önce görev açılır", () => {
    const d = shouldDispatch({ ...base, fillPercent: 75, predictedFullAt: at(2) }, at(0), 3);
    expect(d.dispatch).toBe(true);
    expect(d.reason).toContain("önleyici");
  });
  it("yavaş dolan konteynerde görev açılmaz", () => {
    expect(shouldDispatch({ ...base, fillPercent: 75, predictedFullAt: at(10) }, at(0), 3).dispatch).toBe(false);
    expect(shouldDispatch({ ...base, fillPercent: 50, predictedFullAt: at(1) }, at(0), 3).dispatch).toBe(false);
  });
  it("6 saattir veri gelmeyen sensör çevrimdışıdır", () => {
    expect(containerState({ ...base, fillPercent: 90, lastReadingAt: at(-7) }, at(0))).toBe("OFFLINE");
    expect(containerState({ ...base, fillPercent: 90, lastReadingAt: at(-1) }, at(0))).toBe("FULL");
    expect(containerState({ ...base, fillPercent: 72, lastReadingAt: at(-1) }, at(0))).toBe("NEAR_FULL");
  });
});
