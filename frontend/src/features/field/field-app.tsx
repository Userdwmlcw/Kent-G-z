"use client";

import { BellRing, ClipboardList, List, LocateFixed, LocateOff, LogOut, Map as MapIcon, Navigation, RefreshCw } from "lucide-react";
import { useMemo, useState } from "react";
import { AuthGate } from "@/components/auth-gate";
import { Brand } from "@/components/brand";
import { TaskMap } from "@/components/map/lazy";
import { ThemeToggle } from "@/components/theme-toggle";
import { cn } from "@/components/ui/cn";
import { Segmented } from "@/components/ui/segmented";
import { ListSkeleton, Skeleton } from "@/components/ui/skeleton";
import { EmptyState, ErrorState, Notice } from "@/components/ui/states";
import { useToast } from "@/components/ui/toast";
import { errorMessage } from "@/lib/api";
import { useSession } from "@/lib/auth";
import { relativeTime } from "@/lib/format";
import { haversineKm } from "@/lib/geo";
import { URGENCY } from "@/lib/issue-style";
import { useFieldStatus, useMyTasks, useNotifications, useSetDuty } from "@/lib/queries";
import type { FieldTask, TeamDutyStatus } from "@/lib/types";
import { ResolveSheet } from "./resolve-sheet";
import { TaskCard } from "./task-card";
import { useLocationBeacon, type BeaconState } from "./use-location-beacon";

const BEACON_TEXT: Record<BeaconState, { text: string; tone: string }> = {
  idle: { text: "Konum paylaşımı kapalı", tone: "var(--muted)" },
  locating: { text: "Konum alınıyor…", tone: "var(--warning)" },
  active: { text: "Konum paylaşılıyor", tone: "var(--resolved)" },
  denied: { text: "Konum izni verilmedi", tone: "var(--critical)" },
  unsupported: { text: "Cihaz konumu desteklemiyor", tone: "var(--critical)" },
  error: { text: "Konum gönderilemedi", tone: "var(--warning)" },
};

function FieldAppInner() {
  const toast = useToast();
  const { session, logout } = useSession();
  const status = useFieldStatus(true);
  const tasks = useMyTasks(true);
  const notifications = useNotifications(true);
  const setDuty = useSetDuty();
  const [view, setView] = useState<"list" | "map">("list");
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [resolving, setResolving] = useState<FieldTask | null>(null);

  const team = status.data?.teams[0];
  const onDuty = team ? team.dutyStatus !== "OFF_DUTY" : false;
  const beacon = useLocationBeacon(onDuty);

  const sorted = useMemo(() => {
    const items = tasks.data ?? [];
    return items
      .map((t) => ({ task: t, km: beacon.position ? haversineKm(beacon.position, t) : null }))
      .sort((a, b) => URGENCY[a.task.urgency].rank - URGENCY[b.task.urgency].rank || (a.km ?? 0) - (b.km ?? 0));
  }, [tasks.data, beacon.position]);

  // Yakındaki yeni iş uyarıları (son 3 saat) — ekibe zaten atanmış olanlar gösterilmez
  const myTaskIds = new Set((tasks.data ?? []).map((t) => t.id));
  const nearby = (notifications.data?.items ?? []).filter(
    (n) =>
      n.type === "NEARBY_ISSUE" &&
      notifications.dataUpdatedAt - new Date(n.createdAt).getTime() < 3 * 3_600_000 &&
      !myTaskIds.has(String(n.payload?.issueId ?? "")),
  );

  const changeDuty = (value: TeamDutyStatus) =>
    setDuty.mutate(value, {
      onSuccess: () =>
        toast({
          tone: "info",
          title: value === "OFF_DUTY" ? "Vardiya dışı" : "Sahadasınız",
          description: value === "OFF_DUTY" ? "Konum paylaşımı durduruldu." : "Yakındaki yeni işler size öncelikli iletilecek.",
        }),
      onError: (e) => toast({ tone: "error", title: "Durum değiştirilemedi", description: errorMessage(e) }),
    });

  const selectedTask = sorted.find((s) => s.task.id === selectedId);

  return (
    <div className="min-h-dvh pb-10">
      <header className="sticky top-0 z-30 border-b border-border bg-surface/95 backdrop-blur">
        <div className="mx-auto flex max-w-xl items-center justify-between gap-2 px-4 py-2.5">
          <Brand subtitle="Saha Görev Ekranı" />
          <div className="flex items-center gap-2">
            <ThemeToggle />
            <button
              type="button"
              onClick={logout}
              aria-label="Çıkış yap"
              className="inline-flex size-9 items-center justify-center rounded-lg border border-border bg-surface text-fg-2"
            >
              <LogOut className="size-4" />
            </button>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-xl space-y-4 px-4 pt-4">
        {/* Ekip ve görev durumu */}
        <section className="rounded-2xl border border-border bg-surface p-4 shadow-sm">
          {status.isLoading ? (
            <div className="space-y-2">
              <Skeleton className="h-5 w-1/2" />
              <Skeleton className="h-10 w-full" />
            </div>
          ) : status.error ? (
            <ErrorState message={errorMessage(status.error)} onRetry={() => void status.refetch()} />
          ) : team ? (
            <>
              <div className="flex items-start justify-between gap-2">
                <div>
                  <p className="text-xs text-muted">{session?.user.fullName}</p>
                  <h1 className="text-lg font-bold text-fg">{team.name}</h1>
                  <p className="text-xs text-muted">{team.department}</p>
                </div>
                <span className="inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full bg-surface-3 px-2.5 py-1 text-[11px] font-semibold" style={{ color: BEACON_TEXT[beacon.state].tone }}>
                  {beacon.state === "active" ? <LocateFixed className="size-3.5" /> : <LocateOff className="size-3.5" />}
                  {BEACON_TEXT[beacon.state].text}
                </span>
              </div>
              <Segmented<"AVAILABLE" | "OFF_DUTY">
                ariaLabel="Görev durumu"
                className="mt-3"
                value={onDuty ? "AVAILABLE" : "OFF_DUTY"}
                onChange={changeDuty}
                options={[
                  { value: "AVAILABLE", label: <><span className="size-2 rounded-full bg-resolved" /> Sahadayım</> },
                  { value: "OFF_DUTY", label: <><span className="size-2 rounded-full bg-muted" /> Vardiya dışı</> },
                ]}
              />
              <p className="mt-2 text-xs text-muted">
                {onDuty
                  ? `Konumunuz merkeze iletiliyor${beacon.lastSentAt ? ` (son: ${relativeTime(new Date(beacon.lastSentAt).toISOString())})` : ""}. Yakındaki yeni işler önce size yönlendirilir.`
                  : "Vardiya dışındayken konum paylaşılmaz ve size yeni iş önerilmez."}
              </p>
              {beacon.state === "denied" && (
                <Notice tone="danger" className="mt-3">
                  Konum izni kapalı. Tarayıcı ayarlarından bu siteye konum izni verin; aksi hâlde yakın iş yönlendirmesi çalışmaz.
                </Notice>
              )}
            </>
          ) : (
            <EmptyState title="Ekip kaydınız yok" description="Birim yöneticinizden sizi bir ekibe eklemesini isteyin." />
          )}
        </section>

        {/* Yakındaki yeni iş uyarıları */}
        {nearby.slice(0, 2).map((n) => {
          const url = typeof n.payload?.directionsUrl === "string" ? n.payload.directionsUrl : null;
          return (
            <div key={n.id} className="flex items-start gap-3 rounded-2xl border border-[color-mix(in_oklab,var(--high)_40%,transparent)] bg-[color-mix(in_oklab,var(--high)_8%,transparent)] p-3">
              <BellRing className="mt-0.5 size-5 shrink-0 text-high" />
              <div className="min-w-0 flex-1">
                <p className="text-sm font-semibold text-fg">{n.title}</p>
                <p className="truncate text-xs text-fg-2">{n.body}</p>
                <p className="mt-0.5 text-[11px] text-muted">{relativeTime(n.createdAt)} · Operatör ataması bekleniyor</p>
              </div>
              {url && (
                <a href={url} target="_blank" rel="noreferrer" className="inline-flex size-9 shrink-0 items-center justify-center rounded-lg bg-surface text-accent" aria-label="Yol tarifi">
                  <Navigation className="size-4" />
                </a>
              )}
            </div>
          );
        })}

        {/* İşler */}
        <section>
          <div className="mb-3 flex items-center justify-between gap-2">
            <h2 className="flex items-center gap-2 text-base font-bold text-fg">
              <ClipboardList className="size-5 text-accent" /> Görevlerim
              {tasks.data && <span className="rounded-full bg-accent px-2 text-xs font-bold text-accent-fg tabular">{tasks.data.length}</span>}
            </h2>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => void tasks.refetch()}
                className={cn("inline-flex size-9 items-center justify-center rounded-lg border border-border bg-surface text-fg-2", tasks.isFetching && "animate-spin")}
                aria-label="Yenile"
              >
                <RefreshCw className="size-4" />
              </button>
              <Segmented<"list" | "map">
                ariaLabel="Görünüm"
                value={view}
                onChange={setView}
                options={[
                  { value: "list", label: <List className="size-4" aria-label="Liste" /> },
                  { value: "map", label: <MapIcon className="size-4" aria-label="Harita" /> },
                ]}
              />
            </div>
          </div>

          {tasks.isLoading && <ListSkeleton rows={3} />}
          {tasks.error && <ErrorState message={errorMessage(tasks.error)} onRetry={() => void tasks.refetch()} />}
          {tasks.data && tasks.data.length === 0 && (
            <EmptyState
              title="Atanmış işiniz yok"
              description={onDuty ? "Yeni iş atandığında burada ve bildirimlerde görünecek." : "Sahaya çıktığınızda yakındaki işler size yönlendirilir."}
              icon={<ClipboardList className="size-6" />}
            />
          )}

          {tasks.data && tasks.data.length > 0 && view === "map" && (
            <div className="space-y-3">
              <div className="h-80 overflow-hidden rounded-2xl border border-border">
                <TaskMap tasks={tasks.data} me={beacon.position} selectedId={selectedId} onSelect={setSelectedId} />
              </div>
              {selectedTask ? (
                <TaskCard task={selectedTask.task} distanceKm={selectedTask.km} selected onResolve={setResolving} />
              ) : (
                <p className="text-center text-sm text-muted">Ayrıntı için haritadaki bir işe dokunun.</p>
              )}
            </div>
          )}

          {tasks.data && tasks.data.length > 0 && view === "list" && (
            <div className="space-y-3">
              {sorted.map(({ task, km }) => (
                <TaskCard key={task.id} task={task} distanceKm={km} onResolve={setResolving} />
              ))}
            </div>
          )}
        </section>
      </main>

      {resolving && <ResolveSheet task={resolving} onClose={() => setResolving(null)} />}
    </div>
  );
}

export function FieldApp() {
  return (
    <AuthGate roles={["FIELD_AGENT"]} next="/saha">
      <FieldAppInner />
    </AuthGate>
  );
}
