"use client";

import { AlertTriangle, BatteryLow, Clock, Thermometer, Truck, X } from "lucide-react";
import { Area, AreaChart, CartesianGrid, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { ErrorState, Notice } from "@/components/ui/states";
import { useToast } from "@/components/ui/toast";
import { axisProps, useChartColors } from "@/features/report/chart-kit";
import { errorMessage } from "@/lib/api";
import { formatDateTime, formatTime, relativeTime } from "@/lib/format";
import { CONTAINER_STATE } from "@/lib/issue-style";
import { useContainer, useDispatchContainer } from "@/lib/queries";
import type { ContainerDetail } from "@/lib/types";

const TYPE_LABEL: Record<ContainerDetail["type"], string> = {
  DOMESTIC: "Evsel atık",
  RECYCLING: "Geri dönüşüm",
  GLASS: "Cam",
  UNDERGROUND: "Yeraltı konteyneri",
};

function FillChart({ c }: { c: ContainerDetail }) {
  const colors = useChartColors();
  const data = c.readings.map((r) => ({ t: new Date(r.at).getTime(), fill: r.fillPercent }));
  return (
    <div className="h-44" role="img" aria-label={`Son 72 saat doluluk grafiği, dolu eşiği yüzde ${c.fullThreshold}`}>
      <ResponsiveContainer width="100%" height="100%">
        <AreaChart data={data} margin={{ top: 6, right: 8, bottom: 0, left: -18 }}>
          <CartesianGrid stroke={colors.grid} vertical={false} />
          <XAxis
            dataKey="t"
            type="number"
            scale="time"
            domain={["dataMin", "dataMax"]}
            tickFormatter={(v: number) => formatTime(new Date(v).toISOString())}
            {...axisProps(colors)}
          />
          <YAxis domain={[0, 100]} ticks={[0, 50, 100]} unit="%" {...axisProps(colors)} />
          <Tooltip
            labelFormatter={(v) => formatDateTime(new Date(Number(v)).toISOString())}
            formatter={(v) => [`%${String(v)}`, "Doluluk"]}
            contentStyle={{ background: colors.surface, borderColor: colors.grid, fontSize: 12 }}
          />
          <ReferenceLine y={c.fullThreshold} stroke="var(--critical)" strokeDasharray="4 3" label={{ value: "Dolu eşiği", fill: colors.axis, fontSize: 10, position: "insideTopLeft" }} />
          <Area type="monotone" dataKey="fill" stroke={colors.series[0]} fill={colors.series[0]} fillOpacity={0.18} strokeWidth={2} isAnimationActive={false} />
        </AreaChart>
      </ResponsiveContainer>
    </div>
  );
}

export function ContainerPanel({ containerId, canAct, onClose }: { containerId: string; canAct: boolean; onClose: () => void }) {
  const q = useContainer(containerId);
  const dispatch = useDispatchContainer();
  const toast = useToast();

  if (q.isLoading) {
    return (
      <div className="space-y-3 p-4" role="status" aria-label="Yükleniyor">
        <Skeleton className="h-6 w-1/2" />
        <Skeleton className="h-24" />
        <Skeleton className="h-44" />
      </div>
    );
  }
  if (q.error || !q.data) return <ErrorState className="m-4" message={errorMessage(q.error)} onRetry={() => void q.refetch()} />;

  const c = q.data;
  const st = CONTAINER_STATE[c.state];
  const send = () =>
    dispatch.mutate(
      { id: c.id },
      {
        onSuccess: (r) => toast({ tone: "success", title: "Toplama görevi açıldı", description: `${r.report.issue.trackingCode} · ${r.assignment?.issue.assignedTeam?.name ?? "ekip ataması bekleniyor"}` }),
        onError: (e) => toast({ tone: "error", title: "Görev açılamadı", description: errorMessage(e) }),
      },
    );

  return (
    <div className="scrollbar-thin flex h-full flex-col overflow-y-auto">
      <div className="flex items-start gap-2 border-b border-border p-4">
        <div className="min-w-0 flex-1">
          <p className="font-mono text-xs text-muted">{c.code} · {c.sensorId ?? "sensörsüz"}</p>
          <h2 className="truncate text-base font-bold text-fg">{c.address ?? c.neighbourhood ?? "Konteyner"}</h2>
          <p className="text-xs text-muted">{TYPE_LABEL[c.type]} · {c.capacityLiters} L · {c.neighbourhood ?? "—"}</p>
        </div>
        <button type="button" onClick={onClose} aria-label="Kapat" className="rounded-lg p-1.5 text-muted hover:bg-surface-3 hover:text-fg">
          <X className="size-4" />
        </button>
      </div>

      <div className="space-y-4 p-4">
        <div className="flex items-center gap-4">
          <div className="relative h-24 w-16 overflow-hidden rounded-lg border-2 bg-surface-3" style={{ borderColor: st.cssVar }}>
            <div className="absolute inset-x-0 bottom-0 transition-all" style={{ height: `${c.fillPercent}%`, background: st.cssVar, opacity: 0.85 }} />
            <div className="absolute inset-x-0 border-t border-dashed border-fg/60" style={{ bottom: `${c.fullThreshold}%` }} />
          </div>
          <div className="space-y-1">
            <p className="text-3xl font-bold tabular-nums text-fg">%{c.fillPercent}</p>
            <Badge color={st.cssVar} solid>{st.label}</Badge>
            <p className="text-xs text-muted">
              {c.lastReadingAt ? `Son okuma ${relativeTime(c.lastReadingAt)}` : "Henüz okuma yok"}
            </p>
          </div>
        </div>

        <dl className="grid grid-cols-2 gap-2 text-xs">
          <div className="rounded-lg bg-surface-2 p-2">
            <dt className="flex items-center gap-1 text-muted"><Clock className="size-3" /> Tahmini dolma</dt>
            <dd className="font-semibold text-fg">
              {c.state === "FULL" ? "Dolu" : c.predictedFullAt ? formatDateTime(c.predictedFullAt) : "Tahmin için veri az"}
            </dd>
          </div>
          <div className="rounded-lg bg-surface-2 p-2">
            <dt className="text-muted">Dolma hızı</dt>
            <dd className="font-semibold text-fg">{c.fillRatePerHour !== null ? `%${c.fillRatePerHour.toFixed(1)} / saat` : "—"}</dd>
          </div>
          <div className="rounded-lg bg-surface-2 p-2">
            <dt className="flex items-center gap-1 text-muted"><BatteryLow className="size-3" /> Sensör pili</dt>
            <dd className={c.batteryPercent !== null && c.batteryPercent < 20 ? "font-semibold text-critical" : "font-semibold text-fg"}>
              {c.batteryPercent !== null ? `%${c.batteryPercent}` : "—"}
            </dd>
          </div>
          <div className="rounded-lg bg-surface-2 p-2">
            <dt className="flex items-center gap-1 text-muted"><Thermometer className="size-3" /> Sıcaklık</dt>
            <dd className="font-semibold text-fg">{c.temperatureC !== null ? `${c.temperatureC.toFixed(1)} °C` : "—"}</dd>
          </div>
        </dl>

        {c.state === "OFFLINE" && (
          <Notice tone="warning">Sensör 6 saatten uzun süredir veri göndermiyor. Bakım ekibine bildirin; bu arada doluluk değeri güncel olmayabilir.</Notice>
        )}

        <section>
          <h3 className="mb-1 text-sm font-semibold text-fg">Son 72 saat doluluk</h3>
          {c.readings.length > 1 ? <FillChart c={c} /> : <p className="text-sm text-muted">Grafik için yeterli okuma yok.</p>}
          <p className="mt-1 text-[11px] text-muted">
            {c.lastEmptiedAt ? `Son boşaltma ${relativeTime(c.lastEmptiedAt)}.` : "Bu dönemde boşaltma kaydı yok."} Ani düşüşler boşaltma olarak algılanır.
          </p>
        </section>

        <section className="rounded-xl border border-border p-3">
          <h3 className="mb-2 flex items-center gap-1.5 text-sm font-semibold text-fg"><Truck className="size-4" /> Toplama görevi</h3>
          {c.activeIssue ? (
            <div className="text-sm">
              <p className="font-mono text-xs text-muted">{c.activeIssue.trackingCode}</p>
              <p className="text-fg">
                {c.activeIssue.assignedTeam ? <><b>{c.activeIssue.assignedTeam.name}</b> yönlendirildi</> : "Ekip ataması bekleniyor"}
              </p>
              <p className="text-xs text-muted">Görev çözüldü işaretlenince konteyner otomatik olarak boşaltıldı kabul edilir.</p>
            </div>
          ) : (
            <div className="space-y-2">
              <p className="text-sm text-muted">
                Açık görev yok. Doluluk %{c.fullThreshold} eşiğini geçtiğinde ya da yakında dolacağı öngörüldüğünde sistem en uygun ekibi kendisi gönderir.
              </p>
              {canAct && (
                <Button size="sm" onClick={send} loading={dispatch.isPending}>
                  <Truck className="size-3.5" /> Şimdi ekip gönder
                </Button>
              )}
            </div>
          )}
        </section>

        <section>
          <h3 className="mb-1 flex items-center gap-1.5 text-sm font-semibold text-fg">
            <AlertTriangle className="size-4 text-high" /> Çevredeki çöp kirliliği (60 m · 60 gün)
          </h3>
          {c.nearbyLittering.length === 0 ? (
            <p className="text-sm text-muted">Bu konteyner çevresinde kirlilik bildirimi yok.</p>
          ) : (
            <ul className="divide-y divide-border text-sm">
              {c.nearbyLittering.map((l) => (
                <li key={l.id} className="flex items-center gap-2 py-1.5">
                  <span className="min-w-0 flex-1 truncate text-fg">{l.title}</span>
                  <span className="shrink-0 text-xs text-muted">{l.distanceM} m · {relativeTime(l.firstReportedAt)}</span>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>
    </div>
  );
}
