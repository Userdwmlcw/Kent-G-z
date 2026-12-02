import { describe, expect, it } from "vitest";
import { triage } from "../../src/modules/triage/classifier.ts";
import { findPhrase, jaccard, normalizeTr, stems, tokenize } from "../../src/modules/triage/text-normalize.ts";

const pothole = { code: "ROAD.POTHOLE", baseWeight: 7, winterOps: false };
const snow = { code: "WEATHER.SNOW_ACCUMULATION", baseWeight: 8, winterOps: true };
const light = { code: "LIGHT.STREETLIGHT", baseWeight: 5, winterOps: false };

describe("Türkçe normalizasyon", () => {
  it("büyük/küçük harf ve Türkçe karakter farklarını giderir", () => {
    expect(normalizeTr("ÇUKUR İçinde Işık Ağaç Şöyle Üç")).toBe("cukur icinde isik agac soyle uc");
  });

  it("ön ek eşleşmesi çekim eklerini yakalar, $ tam kelime ister", () => {
    const tokens = tokenize("Sokakta karanlık var, kar yağıyor");
    expect(findPhrase(tokens, "kar$")?.index).toBe(3);
    expect(findPhrase(tokenize("Sokak karanlık"), "kar$")).toBeNull();
    expect(findPhrase(tokenize("çukurlar büyüdü"), "cukur")).not.toBeNull();
  });

  it("olumsuzlamayı dikkate alır", () => {
    expect(findPhrase(tokenize("tehlike yok, küçük bir çatlak"), "tehlike")).toBeNull();
  });

  it("gövde benzerliği", () => {
    expect(jaccard(stems("Yolda derin çukurlar var"), stems("yoldaki çukur derinleşti"))).toBeGreaterThan(0.4);
  });
});

describe("aciliyet puanı (1–10)", () => {
  it("açıklamasız bildirimde yalnızca kategori tabanı kullanılır", () => {
    const r = triage({ text: "", category: pothole });
    expect(r.score).toBe(4); // 7 × 0,5 = 3,5 → 4
    expect(r.signals).toEqual([]);
  });

  it("can güvenliği ve kırılgan grup sinyalleri puanı yükseltir", () => {
    const r = triage({ text: "Okul önünde kocaman çukur var, bir öğrenci düştü ve yaralandı!", category: pothole });
    expect(r.score).toBeGreaterThanOrEqual(9);
    expect(r.level).toBe("CRITICAL");
    const labels = r.signals.map((s) => s.label);
    expect(labels).toEqual(expect.arrayContaining(["Yaralanma", "Okul çevresi", "Büyük hasar"]));
  });

  it("tür başına sınır: çok sayıda kırılgan grup kelimesi en fazla +2 ekler", () => {
    const one = triage({ text: "okul", category: light }).score;
    const many = triage({ text: "okul kreş hastane yaşlı engelli bebek", category: light }).score;
    expect(many - one).toBe(0);
  });

  it("hafifletici ifadeler puanı düşürür ama 1'in altına indirmez", () => {
    const r = triage({ text: "küçük ve önemsiz bir çatlak, hafif", category: { code: "ROAD.SIDEWALK", baseWeight: 1, winterOps: false } });
    expect(r.score).toBe(1);
    expect(r.level).toBe("LOW");
  });

  it("kış kategorisinde metinden ulaşım etkisi çıkarılır ve puana eklenir", () => {
    const r = triage({ text: "Cadde kürenmemiş, yol kapandı, araçlar patinaj yapıyor", category: snow });
    expect(r.detectedMobilityImpact).toBe("BLOCKED");
    expect(r.score).toBeGreaterThanOrEqual(8);
  });

  it("kış dışı kategoride ulaşım etkisi çıkarılmaz", () => {
    expect(triage({ text: "yol kapandı", category: pothole }).detectedMobilityImpact).toBeNull();
  });

  it("yanlış seçilen kategori için öneri yapar", () => {
    const r = triage({ text: "Rögar kapağı açık, gece biri düşebilir", category: pothole });
    expect(r.suggestedCategory?.code).toBe("INFRA.MANHOLE");
    expect(r.suggestedCategory?.confidence).toBeGreaterThan(0.5);
  });

  it("metin seçilen kategoriyle uyumluysa öneri yapmaz", () => {
    expect(triage({ text: "Yolda derin çukur var", category: pothole }).suggestedCategory).toBeNull();
  });

  it("'karanlık' kelimesi kar kategorisi önermez", () => {
    const r = triage({ text: "Sokak lambası yanmıyor, her yer karanlık", category: light });
    expect(r.suggestedCategory).toBeNull();
  });
});
