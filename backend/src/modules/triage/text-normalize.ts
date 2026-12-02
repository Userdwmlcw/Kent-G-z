/**
 * Türkçe metin normalizasyonu — eşleştirmeyi yazım farklarına dayanıklı yapar.
 * "Çukur", "ÇUKUR", "cukur" → "cukur"; "ı/i", "ş/s" vb. farklar kaldırılır.
 */
const MAP: Record<string, string> = { ç: "c", ğ: "g", ı: "i", ö: "o", ş: "s", ü: "u", â: "a", î: "i", û: "u" };

export function normalizeTr(text: string): string {
  return text
    .toLocaleLowerCase("tr-TR")
    .replace(/[çğıöşüâîû]/g, (ch) => MAP[ch] ?? ch)
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

const STOPWORDS = new Set([
  "ve", "ile", "bir", "bu", "su", "o", "da", "de", "ki", "mi", "mu", "icin", "gibi", "ama", "fakat", "ya", "en",
  "olan", "olarak", "var", "cok", "daha", "her", "ne", "nasil", "lutfen", "acaba", "yani", "hem", "veya",
]);

export function tokenize(text: string): string[] {
  return normalizeTr(text)
    .split(" ")
    .filter((t) => t.length >= 2);
}

/**
 * Hafif Türkçe gövdeleme: eklemeli yapıda kelimenin ilk 5 harfi çoğu çekimi aynı gövdeye indirir
 * ("cukurlar", "cukuru", "cukurda" → "cukur"). Benzerlik hesabı için yeterli ve öngörülebilir.
 */
export function stems(text: string): Set<string> {
  return new Set(
    tokenize(text)
      .filter((t) => !STOPWORDS.has(t) && t.length >= 3)
      .map((t) => t.slice(0, 5)),
  );
}

export function jaccard(a: Set<string>, b: Set<string>): number {
  if (a.size === 0 || b.size === 0) return 0;
  let inter = 0;
  for (const x of a) if (b.has(x)) inter++;
  return inter / (a.size + b.size - inter);
}

const NEGATIONS = new Set(["yok", "degil", "yoktur", "degildir"]);

export interface PhraseMatch {
  phrase: string;
  index: number;
}

/**
 * İfadeyi belirteç dizisinde arar. İfadedeki her kelime, ardışık belirteçlerin BAŞINA uymalıdır
 * (ör. "su bas" → "su basti", "su basmis"). "$" ile biten kelime tam eşleşir ("kar$" ≠ "karanlik").
 * Hemen ardından "yok/değil" gelirse olumsuz sayılır.
 */
export function findPhrase(tokens: readonly string[], phrase: string): PhraseMatch | null {
  const words = phrase.split(" ");
  outer: for (let i = 0; i + words.length <= tokens.length; i++) {
    for (let k = 0; k < words.length; k++) {
      const word = words[k] ?? "";
      const token = tokens[i + k] ?? "";
      const ok = word.endsWith("$") ? token === word.slice(0, -1) : token.startsWith(word);
      if (!ok) continue outer;
    }
    const next = tokens[i + words.length];
    if (next && NEGATIONS.has(next)) continue;
    return { phrase, index: i };
  }
  return null;
}
