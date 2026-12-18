/**
 * Akıllı ön değerlendirme — backend/app/modules/triage ile aynı algoritma ve aynı sözlük
 * (lexicon.json, Python sözlüğünden üretildi). Çevrimdışı demo modunda sunucu yerine bu çalışır.
 */
import type { MobilityImpact } from "../types";
import lexicon from "./lexicon.json";

type Kind = "LIFE_SAFETY" | "HAZARD" | "VULNERABLE" | "MOBILITY" | "MAGNITUDE" | "DURATION" | "EXPLICIT" | "DOWNGRADE";

const CATEGORY_TERMS = lexicon.categoryTerms as unknown as Record<string, [string, number][]>;
const SIGNALS = lexicon.urgencySignals as unknown as [string, number, Kind, string][];
const KIND_CAP = lexicon.kindCap as unknown as Record<Kind, [number, number]>;
const MOBILITY_TERMS = lexicon.mobilityTerms as unknown as [string, MobilityImpact][];
const MOBILITY_POINTS = lexicon.mobilityPoints as Record<MobilityImpact, number>;
const MOBILITY_RANK = lexicon.mobilityRank as Record<MobilityImpact, number>;

const TR: Record<string, string> = { ç: "c", ğ: "g", ı: "i", ö: "o", ş: "s", ü: "u", â: "a", î: "i", û: "u" };
const NEGATIONS = new Set(["yok", "degil", "yoktur", "degildir"]);
const STOPWORDS = new Set(["ve", "ile", "bir", "bu", "su", "o", "da", "de", "ki", "mi", "mu", "icin", "gibi", "ama", "fakat", "ya", "en", "olan", "olarak", "var", "cok", "daha", "her", "ne", "nasil", "lutfen", "acaba", "yani", "hem", "veya"]);

const trLower = (s: string) => s.replace(/I/g, "ı").replace(/İ/g, "i").toLowerCase();
const trUpper = (s: string) => s.replace(/i/g, "İ").replace(/ı/g, "I").toUpperCase();

export function normalize(text: string): string {
  const s = trLower(text)
    .replace(/[çğıöşüâîû]/g, (ch) => TR[ch] ?? ch)
    .replace(/[\u0300-\u036f]/g, "");
  return s.replace(/[^a-z0-9]+/g, " ").trim();
}

export const tokenize = (text: string): string[] => normalize(text).split(" ").filter((t) => t.length >= 2);
export const stems = (text: string): Set<string> => new Set(tokenize(text).filter((t) => !STOPWORDS.has(t) && t.length >= 3).map((t) => t.slice(0, 5)));

export function jaccard(a: Set<string>, b: Set<string>): number {
  if (!a.size || !b.size) return 0;
  let inter = 0;
  for (const x of a) if (b.has(x)) inter++;
  return inter / (a.size + b.size - inter);
}

/** İfadedeki her kelime ardışık belirteçlerin başına uymalı; "$" tam eşleşme; ardından "yok/değil" gelirse sayılmaz */
function findPhrase(tokens: string[], phrase: string): boolean {
  const words = phrase.split(" ");
  for (let i = 0; i + words.length <= tokens.length; i++) {
    const ok = words.every((w, k) => {
      const t = tokens[i + k] ?? "";
      return w.endsWith("$") ? t === w.slice(0, -1) : t.startsWith(w);
    });
    if (!ok) continue;
    const next = tokens[i + words.length];
    if (next && NEGATIONS.has(next)) continue;
    return true;
  }
  return false;
}

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
const roundHalfUp = (v: number, digits = 0) => {
  const f = 10 ** digits;
  return Math.floor(v * f + 0.5) / f;
};

export type Level = "LOW" | "MEDIUM" | "HIGH" | "CRITICAL";
export const levelOf = (score: number): Level => (score >= 9 ? "CRITICAL" : score >= 7 ? "HIGH" : score >= 4 ? "MEDIUM" : "LOW");

export function categoryScores(text: string): Map<string, { score: number; terms: string[] }> {
  const tokens = tokenize(text);
  const out = new Map<string, { score: number; terms: string[] }>();
  if (!tokens.length) return out;
  for (const [code, terms] of Object.entries(CATEGORY_TERMS)) {
    let score = 0;
    const matched: string[] = [];
    for (const [phrase, weight] of terms) {
      if (findPhrase(tokens, phrase)) {
        score += weight;
        matched.push(phrase.replace("$", ""));
      }
    }
    if (score > 0) out.set(code, { score, terms: matched });
  }
  return out;
}

export function detectMobility(text: string): MobilityImpact | null {
  const tokens = tokenize(text);
  let best: MobilityImpact | null = null;
  for (const [phrase, impact] of MOBILITY_TERMS) {
    if (findPhrase(tokens, phrase) && (best === null || MOBILITY_RANK[impact] > MOBILITY_RANK[best])) best = impact;
  }
  return best;
}

const emphasis = (raw: string) =>
  /!{2,}/.test(raw) || raw.split(/\s+/).some((w) => w.length >= 4 && /[a-zçğıöşü]/i.test(w) && w === trUpper(w) && w !== trLower(w));

export interface TriageCategoryInput {
  code: string;
  baseWeight: number;
  winterOps: boolean;
}

export function triage(text: string | null, category: TriageCategoryInput, mobilityImpact: MobilityImpact | null = null) {
  const raw = text ?? "";
  const tokens = tokenize(raw);
  const base = clamp(category.baseWeight, 1, 10) * 0.5;
  const signals: { label: string; kind: Kind; points: number; term: string }[] = [];
  const seen = new Set<string>();
  for (const [phrase, points, kind, label] of SIGNALS) {
    if (seen.has(label)) continue;
    if (findPhrase(tokens, phrase)) {
      seen.add(label);
      signals.push({ label, kind, points, term: phrase.replace("$", "") });
    }
  }
  const byKind = new Map<Kind, number>();
  for (const s of signals) byKind.set(s.kind, (byKind.get(s.kind) ?? 0) + s.points);
  let signalTotal = 0;
  for (const [kind, total] of byKind) signalTotal += clamp(total, ...KIND_CAP[kind]);

  const detected = category.winterOps ? detectMobility(raw) : null;
  const mobility = mobilityImpact ?? detected;
  const score = Math.round(clamp(base + signalTotal + (mobility ? MOBILITY_POINTS[mobility] : 0) + (emphasis(raw) ? 0.5 : 0), 1, 10));

  let suggested: { code: string; confidence: number; terms: string[] } | null = null;
  const cats = categoryScores(raw);
  if (cats.size) {
    const [bestCode, best] = [...cats.entries()].sort((a, b) => b[1].score - a[1].score)[0] as [string, { score: number; terms: string[] }];
    if (bestCode !== category.code) {
      const selected = cats.get(category.code)?.score ?? 0;
      if (best.score >= 3 && best.score >= selected * 2) {
        suggested = { code: bestCode, confidence: roundHalfUp(best.score / (best.score + selected + 1), 1), terms: best.terms };
      }
    }
  }
  return { score, level: levelOf(score), base: roundHalfUp(base, 1), signals, suggested, detectedMobility: detected };
}
