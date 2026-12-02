"use client";

import { ArrowRightLeft, Copy, Sparkles } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { UrgencyMeter } from "@/components/urgency-meter";
import { useSession } from "@/lib/auth";
import type { LatLng } from "@/lib/geo";
import { MOBILITY } from "@/lib/issue-style";
import { useTriage } from "@/lib/queries";
import type { MobilityImpact } from "@/lib/types";
import { useDebounced } from "@/lib/use-debounced";

/**
 * Akıllı ön değerlendirme: vatandaş yazdıkça (600 ms gecikmeyle) aciliyet 1–10, gerekçeler,
 * olası yanlış kategori ve mükerrer kayıtlar gösterilir. Kayıt oluşturmaz.
 */
export function TriagePanel({
  categoryId,
  text,
  point,
  mobility,
  onSwitchCategory,
  onAcceptMobility,
}: {
  categoryId: string;
  text: string;
  point: LatLng | null;
  mobility: MobilityImpact | null;
  onSwitchCategory: (id: string) => void;
  onAcceptMobility: (m: MobilityImpact) => void;
}) {
  const { session } = useSession();
  const debouncedText = useDebounced(text.trim(), 600);
  const query = useTriage(
    session
      ? {
          categoryId,
          text: debouncedText,
          ...(point ? { latitude: point.latitude, longitude: point.longitude } : {}),
          ...(mobility ? { mobilityImpact: mobility } : {}),
        }
      : null,
  );

  if (!session) return null;
  const data = query.data;
  const likely = data?.duplicates.filter((d) => d.likely || d.distanceM <= 120) ?? [];

  return (
    <section className="space-y-3 rounded-xl border border-border bg-surface-2 p-3" aria-live="polite" aria-label="Akıllı ön değerlendirme">
      <p className="flex items-center gap-1.5 text-sm font-semibold text-fg">
        <Sparkles className="size-4 text-accent" /> Akıllı ön değerlendirme
        {query.isFetching && <span className="ml-auto size-3.5 animate-spin rounded-full border-2 border-accent border-t-transparent" />}
      </p>
      {!data && query.isLoading && <Skeleton className="h-10" />}
      {query.error && !data && <p className="text-xs text-muted">Ön değerlendirme şu an yapılamadı; bildiriminizi yine de gönderebilirsiniz.</p>}
      {data && (
        <>
          <div>
            <UrgencyMeter score={data.urgency.score} />
            {data.urgency.signals.length > 0 ? (
              <div className="mt-2 flex flex-wrap gap-1">
                {data.urgency.signals.map((s) => (
                  <Badge key={s.label} color={s.points < 0 ? "var(--muted)" : "var(--high)"}>
                    {s.points > 0 ? "+" : ""}
                    {s.points} {s.label}
                  </Badge>
                ))}
              </div>
            ) : (
              <p className="mt-1.5 text-xs text-muted">
                Açıklamanızda tehlike, kaza, okul/hastane yakınlığı gibi bilgiler varsa yazın; öncelik buna göre belirlenir.
              </p>
            )}
          </div>

          {data.suggestedCategory && data.suggestedCategory.id !== categoryId && (
            <div className="flex items-start gap-2 rounded-lg bg-surface p-2.5 text-sm">
              <ArrowRightLeft className="mt-0.5 size-4 shrink-0 text-accent" />
              <div className="min-w-0 flex-1">
                <p className="text-fg-2">
                  Açıklamanız <strong className="text-fg">{data.suggestedCategory.nameTr}</strong> kategorisine daha uygun görünüyor.
                </p>
                <p className="text-[11px] text-muted">Algılanan: {data.suggestedCategory.terms.join(", ")}</p>
              </div>
              <Button size="sm" variant="secondary" onClick={() => onSwitchCategory(data.suggestedCategory?.id ?? categoryId)}>
                Değiştir
              </Button>
            </div>
          )}

          {data.detectedMobilityImpact && !mobility && (
            <div className="flex items-center gap-2 rounded-lg bg-surface p-2.5 text-sm">
              <span className="flex-1 text-fg-2">
                Metinden algılanan ulaşım etkisi: <strong className="text-fg">{MOBILITY[data.detectedMobilityImpact].label}</strong>
              </span>
              <Button size="sm" variant="secondary" onClick={() => onAcceptMobility(data.detectedMobilityImpact ?? "SLOWED")}>
                Seç
              </Button>
            </div>
          )}

          {likely.length > 0 && (
            <div className="rounded-lg bg-surface p-2.5 text-sm">
              <p className="flex items-center gap-1.5 font-medium text-fg">
                <Copy className="size-4 text-warning" /> Bu sorun zaten bildirilmiş olabilir
              </p>
              <ul className="mt-1.5 space-y-1">
                {likely.slice(0, 3).map((d) => (
                  <li key={d.issueId} className="text-xs text-fg-2">
                    <span className="font-mono">{d.trackingCode}</span> · {d.title} · {d.reasons.join(" · ")}
                  </li>
                ))}
              </ul>
              <p className="mt-1.5 text-[11px] text-muted">
                Göndermeniz sorun değil: aynı noktadaysa mevcut kayda eklenir ve önceliğini yükseltir.
              </p>
            </div>
          )}
        </>
      )}
    </section>
  );
}
