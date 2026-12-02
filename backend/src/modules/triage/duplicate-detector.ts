import { Prisma } from "../../generated/prisma/client.ts";
import type { IssueStatus } from "../../generated/prisma/enums.ts";
import { notFound } from "../../lib/errors.ts";
import type { LatLng } from "../../lib/geo.ts";
import type { ServiceContext } from "../../lib/service-context.ts";
import { OPEN_STATUSES } from "../issues/issue-status.ts";
import { jaccard, stems } from "./text-normalize.ts";

/**
 * MÜKERRER KAYIT TESPİTİ
 *
 * Aynı kategori grubundaki açık kayıtlar, kategorinin birleştirme yarıçapının 4 katı (en az 200 m)
 * içinde aranır ve üç sinyal birleştirilir:
 *
 *   benzerlik = 0,5 × yakınlık + 0,3 × metin benzerliği + 0,2 × aynı kategori
 *     yakınlık         = 1 − mesafe / arama yarıçapı
 *     metin benzerliği = min(1, 2 × Jaccard(gövdeler))   (açıklama ve başlıklar)
 *
 *   ≥ 0,6 → "muhtemel mükerrer" (operatör birleştirmeyi onaylar).
 *
 * Kategori yarıçapı içindeki aynı kategorili kayıtlar zaten bildirim anında otomatik birleştirilir;
 * bu modül yarıçap dışında kalan veya farklı alt kategoriyle girilen tekrarları yakalar.
 */

export interface DuplicateCandidate {
  issueId: string;
  trackingCode: string;
  title: string;
  status: IssueStatus;
  categoryCode: string;
  distanceM: number;
  textSimilarity: number;
  score: number;
  likely: boolean;
  reasons: string[];
}

interface Row {
  id: string;
  tracking_code: string;
  title: string;
  status: IssueStatus;
  category_id: string;
  category_code: string;
  description: string | null;
  report_text: string | null;
  distance_m: number;
}

const statusList = Prisma.join(OPEN_STATUSES.map((s) => Prisma.sql`${s}::"IssueStatus"`));
const round2 = (v: number) => Math.round(v * 100) / 100;

export async function findDuplicateSuspects(
  ctx: ServiceContext,
  input: { categoryId: string; point: LatLng; text?: string | null | undefined; excludeIssueId?: string | undefined; limit?: number },
): Promise<DuplicateCandidate[]> {
  const category = await ctx.prisma.category.findUnique({
    where: { id: input.categoryId },
    select: { id: true, group: true, dedupRadiusM: true },
  });
  if (!category) throw notFound("Kategori");
  const radius = Math.max(200, (category.dedupRadiusM || ctx.config.DEFAULT_DEDUP_RADIUS_M) * 4);
  const pt = Prisma.sql`ST_SetSRID(ST_MakePoint(${input.point.longitude}::float8, ${input.point.latitude}::float8), 4326)::geography`;

  const rows = await ctx.prisma.$queryRaw<Row[]>`
    SELECT i.id, i.tracking_code, i.title, i.status, i.category_id, c.code AS category_code, i.description,
           (SELECT string_agg(r.description, ' ') FROM (
              SELECT description FROM reports WHERE issue_id = i.id AND description IS NOT NULL ORDER BY created_at LIMIT 5
            ) r) AS report_text,
           ST_Distance(i.location, ${pt})::float8 AS distance_m
    FROM issues i
    JOIN categories c ON c.id = i.category_id
    WHERE c."group" = ${category.group}::"CategoryGroup"
      AND i.merged_into_id IS NULL
      AND i.status IN (${statusList})
      AND ST_DWithin(i.location, ${pt}, ${radius}::float8)
      ${input.excludeIssueId ? Prisma.sql`AND i.id <> ${input.excludeIssueId}::uuid` : Prisma.empty}
    ORDER BY distance_m
    LIMIT 20`;

  const textStems = stems(input.text ?? "");
  const candidates = rows.map((r): DuplicateCandidate => {
    const proximity = Math.max(0, 1 - r.distance_m / radius);
    const otherStems = stems([r.title, r.description ?? "", r.report_text ?? ""].join(" "));
    const textSimilarity = textStems.size > 0 ? Math.min(1, 2 * jaccard(textStems, otherStems)) : 0;
    const sameCategory = r.category_id === category.id ? 1 : 0;
    const score = 0.5 * proximity + 0.3 * textSimilarity + 0.2 * sameCategory;
    const reasons = [`${Math.round(r.distance_m)} m uzaklıkta`];
    if (sameCategory) reasons.push("Aynı kategori");
    else reasons.push("Aynı kategori grubu");
    if (textSimilarity >= 0.2) reasons.push(`Açıklama benzerliği %${Math.round(textSimilarity * 100)}`);
    return {
      issueId: r.id,
      trackingCode: r.tracking_code,
      title: r.title,
      status: r.status,
      categoryCode: r.category_code,
      distanceM: Math.round(r.distance_m),
      textSimilarity: round2(textSimilarity),
      score: round2(score),
      likely: score >= 0.6,
      reasons,
    };
  });
  return candidates.sort((a, b) => b.score - a.score).slice(0, input.limit ?? 5);
}
