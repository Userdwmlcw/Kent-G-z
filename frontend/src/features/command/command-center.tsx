"use client";

import { AlertOctagon, ListFilter, LogOut, PanelRight, Radio, RotateCcw, Siren, Truck, X } from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { AuthGate } from "@/components/auth-gate";
import { Brand } from "@/components/brand";
import { CommandMap } from "@/components/map/lazy";
import { OpsNav } from "@/components/ops-nav";
import type { CommandMapLayers } from "@/components/map/command-map";
import { ThemeToggle } from "@/components/theme-toggle";
import { cn } from "@/components/ui/cn";
import { Skeleton } from "@/components/ui/skeleton";
import { ErrorState } from "@/components/ui/states";
import { useToast } from "@/components/ui/toast";
import { errorMessage } from "@/lib/api";
import { useSession } from "@/lib/auth";
import { formatTime } from "@/lib/format";
import { LIVE_INTERVAL_MS, useBlindSpots, useCameras, useIssues, useTeamSuggestions, useTeams } from "@/lib/queries";
import { useRouter } from "next/navigation";
import { AssignPanel } from "./assign-panel";
import { FeedFiltersBar, LiveFeed, sortForFeed } from "./feed-panel";
import { activeFilterCount, applyFilters, DEFAULT_FILTERS, type FeedFilters } from "./filters";
import { LayerToggle, MapLegend } from "./map-controls";
import { OverviewPanel } from "./overview-panel";

function Kpi({ icon, label, value, color, loading }: { icon: React.ReactNode; label: string; value: number; color: string; loading: boolean }) {
  return (
    <div className="flex items-center gap-2 rounded-lg border border-border bg-surface px-3 py-1.5">
      <span style={{ color }}>{icon}</span>
      <div className="leading-tight">
        {loading ? <Skeleton className="h-4 w-8" /> : <p className="text-sm font-bold text-fg tabular">{value}</p>}
        <p className="text-[10px] text-muted">{label}</p>
      </div>
    </div>
  );
}

function CommandCenterInner() {
  const toast = useToast();
  const { session, logout } = useSession();
  const issuesQuery = useIssues();
  const teamsQuery = useTeams();
  const router = useRouter();
  const [layers, setLayers] = useState<CommandMapLayers>({ pins: true, heat: true, blindSpots: false, teams: true, cameras: true });
  const camerasQuery = useCameras(layers.cameras);
  const blindSpotsQuery = useBlindSpots(30, true);
  const [filters, setFilters] = useState<FeedFilters>(DEFAULT_FILTERS);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [focusPoint, setFocusPoint] = useState<{ latitude: number; longitude: number; key: number } | null>(null);
  const [feedOpen, setFeedOpen] = useState(false);
  const [panelOpen, setPanelOpen] = useState(false);

  // Canlı akış: yeni gelen kayıtları vurgula
  const seenIds = useRef<Set<string> | null>(null);
  const [newIds, setNewIds] = useState<Set<string>>(new Set());
  useEffect(() => {
    const items = issuesQuery.data?.items;
    if (!items) return;
    const ids = new Set(items.map((i) => i.id));
    if (seenIds.current) {
      const fresh = items.filter((i) => !seenIds.current?.has(i.id));
      if (fresh.length > 0) {
        setNewIds(new Set(fresh.map((i) => i.id)));
        const critical = fresh.filter((i) => i.urgency === "CRITICAL").length;
        toast({
          tone: critical > 0 ? "error" : "info",
          title: `${fresh.length} yeni bildirim`,
          description: critical > 0 ? `${critical} tanesi kritik öncelikli.` : fresh[0]?.title,
        });
        window.setTimeout(() => setNewIds(new Set()), 6000);
      }
    }
    seenIds.current = ids;
  }, [issuesQuery.data, toast]);

  const allItems = useMemo(() => issuesQuery.data?.items ?? [], [issuesQuery.data]);
  const filtered = useMemo(() => sortForFeed(applyFilters(allItems, filters)), [allItems, filters]);
  const summary = issuesQuery.data?.summary;
  const counts = useMemo(
    () => ({
      urgency: summary?.byUrgency ?? {},
      lifecycle: summary?.byLifecycle ?? {},
      slaBreached: summary?.slaBreached ?? 0,
      winter: (issuesQuery.data?.items ?? []).filter((i) => i.category.winterOps && i.urgency !== "RESOLVED").length,
      staff: (issuesQuery.data?.items ?? []).filter((i) => i.originChannel === "CAMERA" || i.originChannel === "STAFF_OBSERVATION").length,
    }),
    [summary, issuesQuery.data],
  );
  const openCount = allItems.filter((i) => i.urgency !== "RESOLVED").length;
  const fieldTeams = (teamsQuery.data ?? []).filter((t) => t.isInField).length;

  const select = useCallback((id: string | null) => {
    setSelectedId(id);
    if (id) {
      setPanelOpen(true);
      setFeedOpen(false);
    }
  }, []);

  const selected = allItems.find((i) => i.id === selectedId);
  const suggestions = useTeamSuggestions(selectedId, selected !== undefined && selected.urgency !== "RESOLVED");
  const highlightedTeamId = suggestions.data?.suggestions.find((s) => s.recommended && s.isInField)?.team.id ?? null;

  const focus = useCallback((p: { latitude: number; longitude: number }) => {
    setFocusPoint({ ...p, key: Date.now() });
    setPanelOpen(false);
  }, []);

  return (
    <div className="flex h-dvh flex-col">
      {/* Üst çubuk */}
      <header className="flex items-center gap-3 border-b border-border bg-surface px-3 py-2 sm:px-4">
        <Brand subtitle="Komuta ve Kontrol" />
        <OpsNav />
        <div className="ml-2 hidden items-center gap-2 2xl:flex">
          <Kpi icon={<Radio className="size-4" />} label="Açık iş" value={openCount} color="var(--accent)" loading={issuesQuery.isLoading} />
          <Kpi icon={<Siren className="size-4" />} label="Kritik" value={counts.urgency.CRITICAL ?? 0} color="var(--critical)" loading={issuesQuery.isLoading} />
          <Kpi icon={<AlertOctagon className="size-4" />} label="SLA aşımı" value={counts.slaBreached} color="var(--warning)" loading={issuesQuery.isLoading} />
          <Kpi icon={<RotateCcw className="size-4" />} label="Tekrar eden" value={counts.lifecycle.RECURRING ?? 0} color="var(--recurring)" loading={issuesQuery.isLoading} />
          <Kpi icon={<Truck className="size-4" />} label="Sahadaki ekip" value={fieldTeams} color="var(--resolved)" loading={teamsQuery.isLoading} />
        </div>
        <div className="ml-auto flex items-center gap-2">
          <span className="hidden items-center gap-1.5 text-xs text-muted md:inline-flex" title={`${LIVE_INTERVAL_MS / 1000} saniyede bir yenilenir`}>
            <span className="relative flex size-2">
              <span className={cn("absolute inline-flex size-full rounded-full bg-resolved opacity-75", issuesQuery.isFetching && "animate-ping")} />
              <span className="relative inline-flex size-2 rounded-full bg-resolved" />
            </span>
            Canlı{issuesQuery.dataUpdatedAt ? ` · ${formatTime(new Date(issuesQuery.dataUpdatedAt).toISOString())}` : ""}
          </span>
          <button
            type="button"
            onClick={() => setFeedOpen((v) => !v)}
            className="inline-flex size-9 items-center justify-center rounded-lg border border-border bg-surface text-fg-2 lg:hidden"
            aria-label="Bildirim akışı"
          >
            <ListFilter className="size-4" />
          </button>
          <button
            type="button"
            onClick={() => setPanelOpen((v) => !v)}
            className="inline-flex size-9 items-center justify-center rounded-lg border border-border bg-surface text-fg-2 xl:hidden"
            aria-label="Sağ panel"
          >
            <PanelRight className="size-4" />
          </button>
          <ThemeToggle />
          <div className="hidden text-right leading-tight sm:block">
            <p className="text-xs font-semibold text-fg">{session?.user.fullName}</p>
            <p className="text-[10px] text-muted">{session?.user.department?.name ?? "Koordinasyon Merkezi"}</p>
          </div>
          <button
            type="button"
            onClick={logout}
            aria-label="Çıkış yap"
            title="Çıkış yap"
            className="inline-flex size-9 items-center justify-center rounded-lg text-muted hover:bg-surface-3 hover:text-fg"
          >
            <LogOut className="size-4" />
          </button>
        </div>
      </header>

      <div className="relative flex min-h-0 flex-1">
        {/* Sol: canlı akış */}
        <aside
          className={cn(
            "z-20 flex w-[360px] max-w-[92vw] shrink-0 flex-col border-r border-border bg-surface",
            "absolute inset-y-0 left-0 shadow-xl transition-transform lg:static lg:translate-x-0 lg:shadow-none",
            feedOpen ? "translate-x-0" : "-translate-x-full",
          )}
          aria-label="Canlı bildirim akışı ve filtreler"
        >
          <div className="flex items-center justify-between px-3 pt-3">
            <h1 className="text-sm font-semibold text-fg">
              Canlı bildirim akışı
              <span className="ml-1.5 text-xs font-normal text-muted tabular">
                {filtered.length}
                {activeFilterCount(filters) > 0 ? ` / ${allItems.length}` : ""}
              </span>
            </h1>
            <button onClick={() => setFeedOpen(false)} className="text-muted lg:hidden" aria-label="Akışı kapat">
              <X className="size-4" />
            </button>
          </div>
          <FeedFiltersBar filters={filters} onChange={setFilters} counts={counts} />
          <div className="scrollbar-thin min-h-0 flex-1 overflow-y-auto">
            <LiveFeed
              items={filtered}
              isLoading={issuesQuery.isLoading}
              error={issuesQuery.error ? errorMessage(issuesQuery.error) : null}
              onRetry={() => void issuesQuery.refetch()}
              selectedId={selectedId}
              newIds={newIds}
              onSelect={select}
              hasFilters={activeFilterCount(filters) > 0}
            />
          </div>
        </aside>

        {/* Orta: harita */}
        <main className="relative min-w-0 flex-1">
          {issuesQuery.error && !issuesQuery.data ? (
            <div className="flex h-full items-center justify-center p-6">
              <ErrorState title="Harita verisi alınamadı" message={errorMessage(issuesQuery.error)} onRetry={() => void issuesQuery.refetch()} />
            </div>
          ) : (
            <CommandMap
              issues={filtered}
              selectedId={selectedId}
              onSelect={select}
              layers={layers}
              blindSpots={blindSpotsQuery.data}
              teams={teamsQuery.data}
              highlightedTeamId={highlightedTeamId}
              focusPoint={focusPoint}
              cameras={camerasQuery.data}
              onCameraClick={(code) => router.push(`/kameralar?kamera=${encodeURIComponent(code)}`)}
            />
          )}
          <div className="pointer-events-none absolute left-3 top-3 z-10 flex flex-col gap-2">
            <div className="pointer-events-auto">
              <LayerToggle layers={layers} onChange={setLayers} />
            </div>
          </div>
          <div className="pointer-events-auto absolute bottom-6 left-3 z-10">
            <MapLegend showHeat={layers.heat} />
          </div>
          {!issuesQuery.isLoading && filtered.length === 0 && allItems.length > 0 && (
            <div className="absolute left-1/2 top-3 z-10 -translate-x-1/2 rounded-full bg-surface px-4 py-2 text-sm text-muted shadow">
              Filtreye uyan kayıt yok
            </div>
          )}
        </main>

        {/* Sağ: Ekip Ata paneli / genel bakış */}
        <aside
          className={cn(
            "z-20 w-[400px] max-w-[94vw] shrink-0 border-l border-border bg-surface",
            "absolute inset-y-0 right-0 shadow-xl transition-transform xl:static xl:translate-x-0 xl:shadow-none",
            panelOpen ? "translate-x-0" : "translate-x-full",
          )}
          aria-label={selectedId ? "Ekip ata paneli" : "Genel bakış"}
        >
          {selectedId ? (
            <AssignPanel
              issueId={selectedId}
              onSelect={select}
              onClose={() => {
                setSelectedId(null);
                setPanelOpen(false);
              }}
            />
          ) : (
            <OverviewPanel
              blindSpots={blindSpotsQuery.data}
              blindSpotsLoading={blindSpotsQuery.isLoading}
              blindSpotsError={blindSpotsQuery.error}
              onRetryBlindSpots={() => void blindSpotsQuery.refetch()}
              teams={teamsQuery.data}
              teamsLoading={teamsQuery.isLoading}
              onFocus={focus}
            />
          )}
        </aside>
      </div>
    </div>
  );
}

export function CommandCenter() {
  return (
    <AuthGate roles={["OPERATOR", "DEPT_MANAGER", "ANALYST", "ADMIN"]} next="/komuta">
      <CommandCenterInner />
    </AuthGate>
  );
}
