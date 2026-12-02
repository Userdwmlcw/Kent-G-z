import { Flame, Truck } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { ListSkeleton } from "@/components/ui/skeleton";
import { EmptyState, ErrorState } from "@/components/ui/states";
import { errorMessage } from "@/lib/api";
import { relativeTime } from "@/lib/format";
import { DUTY } from "@/lib/issue-style";
import type { BlindSpotLevel, BlindSpotReport, TeamItem } from "@/lib/types";

const LEVEL_COLOR: Record<BlindSpotLevel, string> = {
  CRITICAL: "var(--critical)",
  HIGH: "var(--high)",
  MEDIUM: "var(--warning)",
  LOW: "var(--muted)",
};
const LEVEL_LABEL: Record<BlindSpotLevel, string> = { CRITICAL: "Kritik", HIGH: "Yüksek", MEDIUM: "Orta", LOW: "Düşük" };
const REASON_LABEL: Record<string, string> = {
  FREQUENT_FAILURES: "Sık arıza",
  DELAYED_RESOLUTION: "Geciken çözüm",
  RECURRING: "Tekrarlayan",
  HIGH_CITIZEN_PRESSURE: "Yoğun bildirim",
};

export function OverviewPanel({
  blindSpots,
  blindSpotsLoading,
  blindSpotsError,
  onRetryBlindSpots,
  teams,
  teamsLoading,
  onFocus,
}: {
  blindSpots: BlindSpotReport | undefined;
  blindSpotsLoading: boolean;
  blindSpotsError: unknown;
  onRetryBlindSpots: () => void;
  teams: TeamItem[] | undefined;
  teamsLoading: boolean;
  onFocus: (p: { latitude: number; longitude: number }) => void;
}) {
  const inField = (teams ?? []).filter((t) => t.isInField);
  return (
    <div className="scrollbar-thin h-full space-y-6 overflow-y-auto p-4">
      <section>
        <div className="mb-2 flex items-center justify-between">
          <h2 className="flex items-center gap-1.5 text-sm font-semibold text-fg">
            <Flame className="size-4 text-critical" /> Kör noktalar
          </h2>
          <span className="text-[11px] text-muted">Son {blindSpots?.window.days ?? 30} gün · H3 altıgen · Gi*</span>
        </div>
        <p className="mb-3 text-xs text-muted">Sık arıza veren veya çözümü geciken bölgeler. Tıklayınca harita odaklanır.</p>
        {blindSpotsLoading && <ListSkeleton rows={4} />}
        {blindSpotsError !== null && blindSpotsError !== undefined && (
          <ErrorState message={errorMessage(blindSpotsError)} onRetry={onRetryBlindSpots} />
        )}
        {blindSpots && blindSpots.blindSpots.length === 0 && (
          <EmptyState title="Kör nokta bulunmadı" description="Son 30 günde eşik üzerinde yoğunlaşma yok." />
        )}
        {blindSpots && blindSpots.blindSpots.length > 0 && (
          <ol className="space-y-2">
            {blindSpots.blindSpots.slice(0, 10).map((b, i) => (
              <li key={b.cell}>
                <button
                  type="button"
                  onClick={() => onFocus(b.center)}
                  className="w-full rounded-xl border border-border bg-surface p-3 text-left transition hover:border-accent"
                >
                  <div className="flex items-center gap-2">
                    <span className="flex size-6 items-center justify-center rounded-md bg-surface-3 text-xs font-bold text-fg-2 tabular">{i + 1}</span>
                    <span className="min-w-0 flex-1 truncate text-sm font-semibold text-fg">{b.neighbourhood ?? "Bilinmeyen bölge"}</span>
                    <span className="text-sm font-bold tabular" style={{ color: LEVEL_COLOR[b.level] }}>
                      {b.scores.densityScore.toFixed(0)}
                    </span>
                  </div>
                  <p className="mt-1 truncate text-xs text-muted">
                    {b.dominantCategory.name} · {b.metrics.issueCount} iş · {b.metrics.overdueCount} gecikmiş
                  </p>
                  <div className="mt-2 flex flex-wrap gap-1">
                    <Badge color={LEVEL_COLOR[b.level]}>{LEVEL_LABEL[b.level]}</Badge>
                    {b.scores.giConfidence !== null && b.scores.giConfidence !== undefined && (
                      <Badge color="var(--recurring)" title={`Getis-Ord Gi* z = ${b.scores.giStar}`}>
                        Anlamlı sıcak nokta · %{b.scores.giConfidence}
                      </Badge>
                    )}
                    {b.reasons.map((r) => (
                      <Badge key={r}>{REASON_LABEL[r] ?? r}</Badge>
                    ))}
                  </div>
                </button>
              </li>
            ))}
          </ol>
        )}
      </section>

      <section>
        <div className="mb-2 flex items-center justify-between">
          <h2 className="flex items-center gap-1.5 text-sm font-semibold text-fg">
            <Truck className="size-4 text-resolved" /> Sahadaki ekipler
          </h2>
          <span className="text-[11px] text-muted tabular">
            {inField.length}/{teams?.length ?? 0}
          </span>
        </div>
        <p className="mb-3 text-xs text-muted">Yeni işler önce bu ekiplere yönlendirilir; merkezden araç çıkışı azalır.</p>
        {teamsLoading && <ListSkeleton rows={3} />}
        {teams && inField.length === 0 && (
          <EmptyState title="Sahada ekip yok" description="Saha uygulamasını açan ekipler burada görünür." icon={<Truck className="size-6" />} />
        )}
        <ul className="space-y-1.5">
          {inField.map((t) => (
            <li key={t.id}>
              <button
                type="button"
                onClick={() => t.location && onFocus(t.location)}
                className="flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-left hover:bg-surface-2"
              >
                <span className="size-2.5 rounded-full" style={{ background: DUTY[t.dutyStatus].cssVar }} />
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-sm font-medium text-fg">{t.name}</span>
                  <span className="block truncate text-[11px] text-muted">
                    {t.department.name} · {DUTY[t.dutyStatus].label}
                  </span>
                </span>
                <span className="shrink-0 text-[11px] text-muted">
                  {t.location?.updatedAt ? relativeTime(t.location.updatedAt) : ""}
                </span>
              </button>
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}
