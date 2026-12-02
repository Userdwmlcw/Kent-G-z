"use client";

import { BatteryMedium, Plane, Route } from "lucide-react";
import { useState } from "react";
import { AuthGate } from "@/components/auth-gate";
import { DroneMap } from "@/components/map/lazy";
import { OpsHeader } from "@/components/ops-header";
import { Button } from "@/components/ui/button";
import { cn } from "@/components/ui/cn";
import { Segmented } from "@/components/ui/segmented";
import { ListSkeleton } from "@/components/ui/skeleton";
import { EmptyState, ErrorState } from "@/components/ui/states";
import { useToast } from "@/components/ui/toast";
import { errorMessage } from "@/lib/api";
import { useSession } from "@/lib/auth";
import { relativeTime } from "@/lib/format";
import { DRONE_STATUS } from "@/lib/issue-style";
import { useDetections, useDrones, useMissions, usePlanMission } from "@/lib/queries";
import type { DetectionStatus, DroneItem, MissionPurpose } from "@/lib/types";
import { DetectionReview } from "./detection-review";

/** Hazır uçuş rotaları (Erzurum) — operatör tek tıkla görev planlar */
const ROUTE_PRESETS: Array<{ key: string; name: string; purpose: MissionPurpose; waypoints: Array<{ latitude: number; longitude: number }> }> = [
  {
    key: "palandoken",
    name: "Palandöken yolu kar taraması",
    purpose: "WINTER_SURVEY",
    waypoints: [
      { latitude: 39.8935, longitude: 41.2705 },
      { latitude: 39.8852, longitude: 41.2722 },
      { latitude: 39.8775, longitude: 41.2755 },
      { latitude: 39.8705, longitude: 41.2785 },
      { latitude: 39.8655, longitude: 41.2815 },
    ],
  },
  {
    key: "carsi",
    name: "Çarşı ve konteyner hattı taraması",
    purpose: "WASTE_SURVEY",
    waypoints: [
      { latitude: 39.9085, longitude: 41.2745 },
      { latitude: 39.9045, longitude: 41.2795 },
      { latitude: 39.9005, longitude: 41.2768 },
      { latitude: 39.9032, longitude: 41.2702 },
    ],
  },
  {
    key: "trafik",
    name: "Cumhuriyet Cd. trafik gözlemi",
    purpose: "TRAFFIC",
    waypoints: [
      { latitude: 39.9078, longitude: 41.2605 },
      { latitude: 39.9062, longitude: 41.2705 },
      { latitude: 39.9049, longitude: 41.2812 },
    ],
  },
];

function DroneRow({ d }: { d: DroneItem }) {
  const st = DRONE_STATUS[d.status];
  return (
    <li className="flex items-center gap-3 px-3 py-2">
      <span className="flex size-8 items-center justify-center rounded-full bg-surface-3" style={{ boxShadow: `inset 0 0 0 2px ${st.cssVar}` }}>
        <Plane className="size-4 text-fg" />
      </span>
      <div className="min-w-0 flex-1">
        <p className="truncate text-sm font-semibold text-fg">{d.name} <span className="font-mono text-[11px] text-muted">{d.code}</span></p>
        <p className="truncate text-[11px] text-muted">
          {d.activeMission ? d.activeMission.name : d.department ?? d.model ?? "—"}
          {d.lastTelemetryAt && ` · ${relativeTime(d.lastTelemetryAt)}`}
        </p>
      </div>
      <div className="text-right text-[11px]">
        <p className="font-semibold" style={{ color: st.cssVar }}>{st.label}</p>
        <p className="flex items-center justify-end gap-0.5 text-muted"><BatteryMedium className="size-3" /> {d.batteryPercent ?? "—"}%</p>
      </div>
    </li>
  );
}

function PlanMission({ drones }: { drones: DroneItem[] }) {
  const idle = drones.filter((d) => d.status === "IDLE" || d.status === "CHARGING");
  const [droneId, setDroneId] = useState<string>("");
  const [routeKey, setRouteKey] = useState(ROUTE_PRESETS[0]!.key);
  const plan = usePlanMission();
  const toast = useToast();
  const effectiveDrone = droneId || idle[0]?.id || "";
  if (idle.length === 0) return <p className="p-3 text-xs text-muted">Görev atanabilecek boşta drone yok.</p>;
  return (
    <div className="space-y-2 p-3">
      <p className="flex items-center gap-1.5 text-sm font-semibold text-fg"><Route className="size-4" /> Uçuş görevi planla</p>
      <select aria-label="Drone" value={effectiveDrone} onChange={(e) => setDroneId(e.target.value)} className="h-8 w-full rounded-lg border border-border bg-surface px-2 text-xs text-fg">
        {idle.map((d) => <option key={d.id} value={d.id}>{d.name} ({d.code}) · %{d.batteryPercent ?? "?"}</option>)}
      </select>
      <select aria-label="Rota" value={routeKey} onChange={(e) => setRouteKey(e.target.value)} className="h-8 w-full rounded-lg border border-border bg-surface px-2 text-xs text-fg">
        {ROUTE_PRESETS.map((r) => <option key={r.key} value={r.key}>{r.name}</option>)}
      </select>
      <Button
        size="sm"
        className="w-full"
        loading={plan.isPending}
        onClick={() => {
          const r = ROUTE_PRESETS.find((p) => p.key === routeKey)!;
          plan.mutate(
            { droneId: effectiveDrone, name: r.name, purpose: r.purpose, waypoints: r.waypoints },
            {
              onSuccess: () => toast({ tone: "success", title: "Görev planlandı", description: "Drone istasyonu bir sonraki bağlantısında görevi alır." }),
              onError: (e) => toast({ tone: "error", title: "Görev planlanamadı", description: errorMessage(e) }),
            },
          );
        }}
      >
        Görevi kuyruğa ekle
      </Button>
    </div>
  );
}

type Queue = DetectionStatus | "ALL";

function DroneCenterInner() {
  const { session } = useSession();
  const canAct = session?.user.role !== "ANALYST";
  const drones = useDrones();
  const missions = useMissions();
  const [queue, setQueue] = useState<Queue>("PENDING_REVIEW");
  const detections = useDetections(queue);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const items = detections.data ?? [];
  const selected = items.find((d) => d.id === selectedId) ?? null;
  const inFlight = (drones.data ?? []).filter((d) => d.status === "IN_FLIGHT").length;
  const pending = (drones.data ?? []).reduce((s, d) => s + d.pendingDetections, 0);

  return (
    <div className="flex h-dvh flex-col">
      <OpsHeader subtitle="Drone Gözetim Merkezi" />
      <div className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto p-4 lg:flex-row lg:overflow-hidden">
        <section className="flex min-h-[420px] min-w-0 flex-1 flex-col gap-3">
          <div>
            <h1 className="flex items-center gap-2 text-lg font-bold text-fg"><Plane className="size-5 text-accent" /> Kuşbakışı kent gözetimi</h1>
            <p className="text-sm text-muted">
              {inFlight} drone uçuşta · {pending} tespit inceleme bekliyor. Görüntü analizi kar birikimi, buzlanma, taşan konteyner, yol kenarı çöp ve trafik sıkışıklığını işaretler; operatör onayıyla iş açılır.
            </p>
          </div>
          <div className="min-h-[360px] flex-1 overflow-hidden rounded-xl border border-border">
            <DroneMap drones={drones.data ?? []} detections={items} missions={missions.data ?? []} selectedDetectionId={selectedId} onSelectDetection={setSelectedId} />
          </div>
          <div className="grid gap-3 md:grid-cols-[minmax(0,1fr)_280px]">
            <div className="overflow-hidden rounded-xl border border-border bg-surface">
              <p className="border-b border-border px-3 py-2 text-sm font-semibold text-fg">Filo</p>
              {drones.isLoading ? <ListSkeleton rows={3} /> : drones.error ? (
                <ErrorState className="m-3" message={errorMessage(drones.error)} onRetry={() => void drones.refetch()} />
              ) : (drones.data ?? []).length === 0 ? (
                <EmptyState title="Kayıtlı drone yok" icon={<Plane className="size-6" />} />
              ) : (
                <ul className="divide-y divide-border">{drones.data!.map((d) => <DroneRow key={d.id} d={d} />)}</ul>
              )}
            </div>
            {canAct && drones.data && (
              <div className="rounded-xl border border-border bg-surface"><PlanMission drones={drones.data} /></div>
            )}
          </div>
        </section>

        <aside className="flex min-h-[480px] w-full shrink-0 flex-col overflow-hidden rounded-xl border border-border bg-surface lg:w-[400px]" aria-label="Tespit kuyruğu">
          <div className="border-b border-border p-2">
            <Segmented<Queue>
              ariaLabel="Tespit durumu"
              value={queue}
              onChange={(v) => { setQueue(v); setSelectedId(null); }}
              className="text-xs"
              options={[
                { value: "PENDING_REVIEW", label: "İnceleme" },
                { value: "CONFIRMED", label: "Onaylanan" },
                { value: "DISMISSED", label: "Elenen" },
              ]}
            />
          </div>
          <div className="scrollbar-thin min-h-0 flex-1 overflow-y-auto">
            {detections.isLoading ? <ListSkeleton rows={6} /> : detections.error ? (
              <ErrorState className="m-3" message={errorMessage(detections.error)} onRetry={() => void detections.refetch()} />
            ) : items.length === 0 ? (
              <EmptyState
                title={queue === "PENDING_REVIEW" ? "İnceleme bekleyen tespit yok" : "Kayıt yok"}
                description={queue === "PENDING_REVIEW" ? "Yeni hava görüntüleri geldiğinde burada listelenir." : undefined}
                icon={<Plane className="size-6" />}
              />
            ) : (
              <ul className="divide-y divide-border">
                {items.map((d) => (
                  <li key={d.id}>
                    <button
                      type="button"
                      onClick={() => setSelectedId(d.id === selectedId ? null : d.id)}
                      aria-expanded={d.id === selectedId}
                      className={cn("flex w-full items-center gap-2 px-3 py-2 text-left", d.id === selectedId ? "bg-surface-3" : "hover:bg-surface-2")}
                    >
                      <span className="flex size-8 shrink-0 items-center justify-center rounded-md bg-surface-3 text-[11px] font-bold tabular-nums text-fg">
                        {Math.round(d.confidence * 100)}
                      </span>
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-sm font-semibold text-fg">{d.typeLabel}</p>
                        <p className="truncate text-[11px] text-muted">{d.drone.name} · {relativeTime(d.detectedAt)}</p>
                      </div>
                      {d.autoConfirmed && <span className="text-[10px] font-semibold text-resolved">Otomatik</span>}
                    </button>
                    {d.id === selectedId && selected && (
                      <div className="border-t border-border bg-surface-2 p-3">
                        <DetectionReview key={d.id} d={selected} canAct={canAct} onDone={() => setSelectedId(null)} />
                      </div>
                    )}
                  </li>
                ))}
              </ul>
            )}
          </div>
        </aside>
      </div>
    </div>
  );
}

export function DroneCenter() {
  return (
    <AuthGate roles={["OPERATOR", "DEPT_MANAGER", "ANALYST", "ADMIN"]} next="/drone">
      <DroneCenterInner />
    </AuthGate>
  );
}
