import type { MobilityImpact } from "../../generated/prisma/enums.ts";
import { CATEGORY_TERMS, KIND_CAP, MOBILITY_TERMS, URGENCY_SIGNALS, type SignalKind } from "./lexicon.ts";
import { findPhrase, tokenize } from "./text-normalize.ts";

/**
 * OTOMATİK SINIFLANDIRMA VE ÖNCELİKLENDİRME
 *
 * Kural tabanlı, açıklanabilir Türkçe metin analizi (dış servis / anahtar gerektirmez, her
 * kararın gerekçesi döner):
 *
 *   aciliyet (1–10) = taban + Σ sinyal puanı (tür başına sınırlı) + ulaşım etkisi + vurgu
 *     taban          = kategori önem ağırlığı (1–10) × 0,5
 *     sinyaller      = can güvenliği (≤4), tehlike (≤3), kırılgan grup (≤2), ulaşım (≤2),
 *                      büyüklük (≤1), süre/tekrar (≤1), "acil" (≤1), hafifletici (≥−2)
 *     ulaşım etkisi  = yavaş 0,5 · yaya 1 · araç 1,5 · kapalı 2
 *     vurgu          = "!!" veya BÜYÜK HARFLE yazılmış kelime → +0,5
 *
 *   Seviye: 1–3 Düşük · 4–6 Orta · 7–8 Yüksek · 9–10 Kritik
 *
 * Ayrıca metne en çok uyan kategori önerilir (vatandaş yanlış kategori seçtiyse) ve kış
 * kategorilerinde metinden ulaşım etkisi çıkarılır.
 */

export type UrgencyLevel = "LOW" | "MEDIUM" | "HIGH" | "CRITICAL";

export interface MatchedSignal {
  label: string;
  kind: SignalKind;
  points: number;
  term: string;
}

export interface TriageInput {
  text: string | null | undefined;
  category: { code: string; baseWeight: number; winterOps: boolean };
  mobilityImpact?: MobilityImpact | null | undefined;
}

export interface TriageResult {
  score: number;
  level: UrgencyLevel;
  base: number;
  signals: MatchedSignal[];
  /** Metne göre farklı bir kategori daha uygun görünüyorsa */
  suggestedCategory: { code: string; confidence: number; terms: string[] } | null;
  /** Kış kategorilerinde metinden çıkarılan ulaşım etkisi */
  detectedMobilityImpact: MobilityImpact | null;
}

const MOBILITY_POINTS: Record<MobilityImpact, number> = {
  SLOWED: 0.5,
  PEDESTRIAN_DIFFICULT: 1,
  VEHICLE_DIFFICULT: 1.5,
  BLOCKED: 2,
};

const MOBILITY_RANK: Record<MobilityImpact, number> = { SLOWED: 1, PEDESTRIAN_DIFFICULT: 2, VEHICLE_DIFFICULT: 3, BLOCKED: 4 };

export function levelOf(score: number): UrgencyLevel {
  if (score >= 9) return "CRITICAL";
  if (score >= 7) return "HIGH";
  if (score >= 4) return "MEDIUM";
  return "LOW";
}

/** Metindeki kategori terimlerine göre her kategorinin puanı */
export function categoryScores(text: string): Map<string, { score: number; terms: string[] }> {
  const tokens = tokenize(text);
  const scores = new Map<string, { score: number; terms: string[] }>();
  if (tokens.length === 0) return scores;
  for (const [code, terms] of Object.entries(CATEGORY_TERMS)) {
    let score = 0;
    const matched: string[] = [];
    for (const [phrase, weight] of terms) {
      if (findPhrase(tokens, phrase)) {
        score += weight;
        matched.push(phrase.replace(/\$/g, ""));
      }
    }
    if (score > 0) scores.set(code, { score, terms: matched });
  }
  return scores;
}

export function detectMobility(text: string): MobilityImpact | null {
  const tokens = tokenize(text);
  let best: MobilityImpact | null = null;
  for (const [phrase, impact] of MOBILITY_TERMS) {
    if (findPhrase(tokens, phrase) && (!best || MOBILITY_RANK[impact] > MOBILITY_RANK[best])) best = impact;
  }
  return best;
}

function emphasis(raw: string): boolean {
  if (/!{2,}/.test(raw)) return true;
  return raw.split(/\s+/).some((w) => w.length >= 4 && /\p{L}/u.test(w) && w === w.toLocaleUpperCase("tr-TR") && w !== w.toLocaleLowerCase("tr-TR"));
}

const round1 = (v: number): number => Math.round(v * 10) / 10;

export function triage(input: TriageInput): TriageResult {
  const raw = input.text ?? "";
  const tokens = tokenize(raw);
  const base = Math.min(10, Math.max(1, input.category.baseWeight)) * 0.5;

  // Aciliyet sinyalleri (aynı etiket bir kez sayılır, tür başına sınır uygulanır)
  const signals: MatchedSignal[] = [];
  const seenLabels = new Set<string>();
  for (const s of URGENCY_SIGNALS) {
    if (seenLabels.has(s.label)) continue;
    if (findPhrase(tokens, s.phrase)) {
      seenLabels.add(s.label);
      signals.push({ label: s.label, kind: s.kind, points: s.points, term: s.phrase.replace(/\$/g, "") });
    }
  }
  const byKind = new Map<SignalKind, number>();
  for (const s of signals) byKind.set(s.kind, (byKind.get(s.kind) ?? 0) + s.points);
  let signalTotal = 0;
  for (const [kind, sum] of byKind) {
    const [min, max] = KIND_CAP[kind];
    signalTotal += Math.min(max, Math.max(min, sum));
  }

  // Ulaşım etkisi: kullanıcı seçtiyse o, yoksa metinden (yalnız kış kategorilerinde)
  const detectedMobilityImpact = input.category.winterOps ? detectMobility(raw) : null;
  const mobility = input.mobilityImpact ?? detectedMobilityImpact;
  const mobilityPoints = mobility ? MOBILITY_POINTS[mobility] : 0;
  const emphasisPoints = emphasis(raw) ? 0.5 : 0;

  const score = Math.round(Math.min(10, Math.max(1, base + signalTotal + mobilityPoints + emphasisPoints)));

  // Kategori önerisi: metne açıkça daha çok uyan başka bir kategori varsa
  let suggestedCategory: TriageResult["suggestedCategory"] = null;
  const cats = categoryScores(raw);
  const ranked = [...cats.entries()].sort((a, b) => b[1].score - a[1].score);
  const best = ranked[0];
  if (best && best[0] !== input.category.code) {
    const selected = cats.get(input.category.code)?.score ?? 0;
    if (best[1].score >= 3 && best[1].score >= selected * 2) {
      suggestedCategory = {
        code: best[0],
        confidence: round1(best[1].score / (best[1].score + selected + 1)),
        terms: best[1].terms,
      };
    }
  }

  return {
    score,
    level: levelOf(score),
    base: round1(base),
    signals,
    suggestedCategory,
    detectedMobilityImpact,
  };
}
