"use client";

import { Lightbulb, MapPin, Recycle, Trash2 } from "lucide-react";
import { useMemo, useState } from "react";
import { AuthGate } from "@/components/auth-gate";
import { WasteMap } from "@/components/map/lazy";
import { OpsHeader } from "@/components/ops-header";
import { cn } from "@/components/ui/cn";
import { Segmented } from "@/components/ui/segmented";
import { ListSkeleton, Skeleton } from "@/components/ui/skeleton";
import { EmptyState, ErrorState } from "@/components/ui/states";
import { errorMessage } from "@/lib/api";
import { useSession } from "@/lib/auth";
import { relativeTime } from "@/lib/format";
import { CONTAINER_STATE } from "@/lib/issue-style";
import { useContainers, useWasteOverview } from "@/lib/queries";
import type { ContainerSummary } from "@/lib/types";
import { ContainerPanel } from "./container-panel";

type ListFilter = "attention" | "all" | "offline";
type Tab = "containers" | "litter";

const STATE_RANK = { FULL: 0, NEAR_FULL: 1, OFFLINE: 2, OK: 3 } as const;

function Kpi({ label, value, tone, hint }: { label: string; value: string | number; tone?: string; hint?: string }) {
  return (
    <div className="rounded-xl border border-border bg-surface p-3">
      <p className="text-[11px] font-medium uppercase tracking-wide text-muted">{label}</p>
      <p className="text-2xl font-bold tabular-nums" style={{ color: tone ?? "var(--fg)" }}>{value}</p>
      {hint && <p className="text-[11px] text-muted">{hint}</p>}
    </div>
  );
}

function ContainerRow({ c, selected, onSelect }: { c: ContainerSummary; selected: boolean; onSelect: () => void }) {
  const st = CONTAINER_STATE[c.state];
  return (
    <li>
      <button
        type="button"
        onClick={onSelect}
        aria-pressed={selected}
        className={cn("flex w-full items-center gap-3 px-3 py-2 text-left transition", selected ? "bg-surface-3" : "hover:bg-surface-2")}
      >
        <div className="h-8 w-2 overflow-hidden rounded-full bg-surface-3" aria-hidden>
          <div className="mt-auto w-full" style={{ height: `${c.fillPercent}%`, background: st.cssVar, marginTop: `${100 - c.fillPercent}%` }} />
        </div>
        <div className="min-w-0 flex-1">
          <p className="truncate text-sm font-semibold text-fg">
            <span className="font-mono text-xs text-muted">{c.code}</span> {c.neighbourhood ?? ""}
          </p>
          <p className="truncate text-[11px] text-muted">
            {c.activeIssue
              ? `Görevde: ${c.activeIssue.assignedTeam?.name ?? "atama bekliyor"}`
              : c.predictedFullAt && c.state !== "FULL"
                ? `Dolması ${relativeTime(c.predictedFullAt)}`
                : c.lastReadingAt
                  ? `Son okuma ${relativeTime(c.lastReadingAt)}`
                  : "Okuma yok"}
          </p>
        </div>
        <div className="text-right">
          <p className="text-sm font-bold tabular-nums" style={{ color: st.cssVar }}>%{c.fillPercent}</p>
          <p className="text-[10px] text-muted">{st.label}</p>
        </div>
      </button>
    </li>
  );
}

function WasteCenterInner() {
  const { session } = useSession();
  const overview = useWasteOverview();
  const containers = useContainers();
  const [filter, setFilter] = useState<ListFilter>("attention");
  const [tab, setTab] = useState<Tab>("containers");
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const canAct = session?.user.role !== "ANALYST";

  const list = useMemo(() => {
    const all = [...(containers.data ?? [])].sort(
      (a, b) => STATE_RANK[a.state] - STATE_RANK[b.state] || b.fillPercent - a.fillPercent,
    );
    if (filter === "attention") return all.filter((c) => c.state === "FULL" || c.state === "NEAR_FULL");
    if (filter === "offline") return all.filter((c) => c.state === "OFFLINE" || (c.batteryPercent ?? 100) < 20);
    return all;
  }, [containers.data, filter]);

  const k = overview.data?.kpis;
  const hotspots = overview.data?.hotspots ?? [];

  return (
    <div className="flex h-dvh flex-col">
      <OpsHeader subtitle="Akıllı Atık Yönetimi" />
      <div className="relative flex min-h-0 flex-1">
        <main className="scrollbar-thin flex min-w-0 flex-1 flex-col gap-3 overflow-y-auto p-4">
          <div>
            <h1 className="flex items-center gap-2 text-lg font-bold text-fg"><Trash2 className="size-5 text-accent" /> Akıllı atık yönetimi</h1>
            <p className="text-sm text-muted">
              Konteyner sensörleri doluluğu anlık bildirir; eşik aşılınca ya da yakında dolacağı öngörülünce en uygun ekip otomatik yönlendirilir.
            </p>
          </div>

          {overview.error ? (
            <ErrorState message={errorMessage(overview.error)} onRetry={() => void overview.refetch()} />
          ) : !k ? (
            <div className="grid grid-cols-2 gap-2 md:grid-cols-3 xl:grid-cols-6">
              {Array.from({ length: 6 }, (_, i) => <Skeleton key={i} className="h-20 rounded-xl" />)}
            </div>
          ) : (
            <div className="grid grid-cols-2 gap-2 md:grid-cols-3 xl:grid-cols-6">
              <Kpi label="Dolu" value={k.full} tone="var(--critical)" hint={`${k.total} konteyner içinde`} />
              <Kpi label="Dolmak üzere" value={k.nearFull} tone="var(--high)" hint={`${k.fillingSoon} tanesi 3 saat içinde`} />
              <Kpi label="Açık toplama görevi" value={k.openTasks} hint={`Son 24 saatte ${k.emptiedLast24h} boşaltma`} />
              <Kpi
                label="Ort. müdahale"
                value={k.medianResponseMinutes !== null ? `${k.medianResponseMinutes} dk` : "—"}
                hint="Dolu → boşaltıldı (medyan)"
              />
              <Kpi label="Sensör sorunu" value={k.offline + k.lowBattery} tone="var(--warning)" hint={`${k.offline} çevrimdışı · ${k.lowBattery} düşük pil`} />
              <Kpi label="Yol kenarı kirlilik" value={k.openLitterReports} tone="var(--recurring)" hint={`60 günde ${k.litterReports60d} bildirim`} />
            </div>
          )}

          <div className="grid min-h-[560px] flex-1 gap-3 lg:grid-cols-[minmax(0,1fr)_340px]">
            <div className="min-h-[360px] overflow-hidden rounded-xl border border-border">
              <WasteMap containers={containers.data ?? []} hotspots={hotspots} selectedId={selectedId} onSelect={setSelectedId} />
            </div>

            <section className="flex min-h-0 flex-col overflow-hidden rounded-xl border border-border bg-surface">
              <div className="space-y-2 border-b border-border p-2">
                <Segmented<Tab>
                  ariaLabel="Liste türü"
                  value={tab}
                  onChange={setTab}
                  options={[
                    { value: "containers", label: <><Recycle className="size-3.5" /> Konteynerler</> },
                    { value: "litter", label: <><MapPin className="size-3.5" /> Kirlilik noktaları</> },
                  ]}
                />
                {tab === "containers" && (
                  <Segmented<ListFilter>
                    ariaLabel="Konteyner filtresi"
                    value={filter}
                    onChange={setFilter}
                    className="text-xs"
                    options={[
                      { value: "attention", label: "Dikkat" },
                      { value: "offline", label: "Sensör" },
                      { value: "all", label: `Tümü (${containers.data?.length ?? 0})` },
                    ]}
                  />
                )}
              </div>

              <div className="scrollbar-thin min-h-0 flex-1 overflow-y-auto">
                {tab === "containers" ? (
                  containers.isLoading ? (
                    <ListSkeleton rows={8} />
                  ) : containers.error ? (
                    <ErrorState className="m-3" message={errorMessage(containers.error)} onRetry={() => void containers.refetch()} />
                  ) : list.length === 0 ? (
                    <EmptyState
                      title={filter === "attention" ? "Dolu konteyner yok" : "Kayıt yok"}
                      description={filter === "attention" ? "Tüm konteynerler normal seviyede." : "Bu filtreye uyan konteyner bulunmuyor."}
                      icon={<Recycle className="size-6" />}
                    />
                  ) : (
                    <ul className="divide-y divide-border">
                      {list.map((c) => (
                        <ContainerRow key={c.id} c={c} selected={c.id === selectedId} onSelect={() => setSelectedId(c.id)} />
                      ))}
                    </ul>
                  )
                ) : overview.isLoading ? (
                  <ListSkeleton rows={6} />
                ) : hotspots.length === 0 ? (
                  <EmptyState title="Kirlilik noktası yok" description="Son 60 günde tekrarlayan yol kenarı çöp bildirimi bulunmuyor." icon={<MapPin className="size-6" />} />
                ) : (
                  <ul className="divide-y divide-border">
                    {hotspots.map((h) => (
                      <li key={`${h.latitude}-${h.longitude}`} className="space-y-1 p-3">
                        <div className="flex items-center gap-2">
                          <span
                            className="rounded-full px-2 py-0.5 text-[10px] font-bold text-white"
                            style={{ background: h.kind === "NO_CONTAINER" ? "var(--recurring)" : "var(--high)" }}
                          >
                            {h.kind === "NO_CONTAINER" ? "Konteyner yok" : "Konteyner çevresi"}
                          </span>
                          <p className="min-w-0 flex-1 truncate text-sm font-semibold text-fg">{h.label}</p>
                          <span className="text-sm font-bold tabular-nums text-fg">{h.litterReports}</span>
                        </div>
                        <p className="text-[11px] text-muted">
                          {h.neighbourhood ?? "—"} · {h.litterReports} kirlilik bildirimi{h.fullEvents > 0 && ` · ${h.fullEvents} dolma olayı`}
                        </p>
                        <p className="flex gap-1.5 text-xs text-fg-2">
                          <Lightbulb className="mt-0.5 size-3.5 shrink-0 text-warning" /> {h.recommendation}
                        </p>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            </section>
          </div>
        </main>

        <aside
          className={cn(
            "z-20 w-[420px] max-w-[96vw] shrink-0 border-l border-border bg-surface",
            "absolute inset-y-0 right-0 shadow-xl transition-transform",
            selectedId ? "translate-x-0" : "translate-x-full",
          )}
          aria-label="Konteyner ayrıntısı"
          aria-hidden={!selectedId}
        >
          {selectedId && <ContainerPanel key={selectedId} containerId={selectedId} canAct={canAct} onClose={() => setSelectedId(null)} />}
        </aside>
      </div>
    </div>
  );
}

export function WasteCenter() {
  return (
    <AuthGate roles={["OPERATOR", "DEPT_MANAGER", "ANALYST", "ADMIN"]} next="/atik">
      <WasteCenterInner />
    </AuthGate>
  );
}
