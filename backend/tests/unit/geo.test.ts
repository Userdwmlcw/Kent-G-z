import { describe, expect, it } from "vitest";
import { cellsCoveringRadius, destinationPoint, h3Indexes, haversineMeters, isWithinBoundingBox } from "../../src/lib/geo.ts";

const CIFTE_MINARE = { latitude: 39.9037, longitude: 41.2772 };

describe("geo", () => {
  it("destinationPoint ve haversine birbirini doğrular", () => {
    for (const bearing of [0, 45, 133, 270]) {
      const p = destinationPoint(CIFTE_MINARE, bearing, 50);
      expect(haversineMeters(CIFTE_MINARE, p)).toBeCloseTo(50, 1);
    }
  });

  it("Erzurum merkezindeki iki bilinen nokta arası mesafe makul", () => {
    const kale = { latitude: 39.9067, longitude: 41.2717 };
    const d = haversineMeters(CIFTE_MINARE, kale);
    expect(d).toBeGreaterThan(450);
    expect(d).toBeLessThan(700);
  });

  it("H3 indeksleri hiyerarşik ve doğru çözünürlükte", () => {
    const idx = h3Indexes(CIFTE_MINARE);
    expect(idx.h3R7).toMatch(/^87/);
    expect(idx.h3R9).toMatch(/^89/);
    expect(idx.h3R10).toMatch(/^8a/);
  });

  it("yarıçap kilidi en az bir, sıralı ve tekil hücre döndürür", () => {
    const cells = cellsCoveringRadius(CIFTE_MINARE, 50, 7);
    expect(cells.length).toBeGreaterThanOrEqual(1);
    expect([...cells].sort()).toEqual(cells);
    expect(new Set(cells).size).toBe(cells.length);
  });

  it("sınır kutusu kontrolü", () => {
    const bbox = { minLat: 39.78, maxLat: 40.02, minLng: 41.05, maxLng: 41.45 };
    expect(isWithinBoundingBox(CIFTE_MINARE, bbox)).toBe(true);
    expect(isWithinBoundingBox({ latitude: 41.0082, longitude: 28.9784 }, bbox)).toBe(false);
  });
});
