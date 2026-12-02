"use client";

import {
  AlertTriangle,
  ArrowDownRight,
  ArrowUpRight,
  CalendarClock,
  CheckCircle2,
  CircleAlert,
  ExternalLink,
  HeartPulse,
  LogOut,
  Printer,
  ShieldAlert,
  Wrench,
} from "lucide-react";
import { useState, type ReactNode } from "react";
import { AuthGate } from "@/components/auth-gate";
import { Brand } from "@/components/brand";
import { OpsNav } from "@/components/ops-nav";
import { ThemeToggle } from "@/components/theme-toggle";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { cn } from "@/components/ui/cn";
import { Segmented } from "@/components/ui/segmented";
import { Skeleton } from "@/components/ui/skeleton";
import { EmptyState, ErrorState } from "@/components/ui/states";
import { errorMessage } from "@/lib/api";
import { useSession } from "@/lib/auth";
import { formatDateTime } from "@/lib/format";
import { googleMapsUrl } from "@/lib/geo";
import { GROUP_LABEL } from "@/lib/issue-style";
import { useCityHealth } from "@/lib/queries";
import type { CityHealthReport, HealthLevel } from "@/lib/types";
import { CategoryChart, NeighbourhoodDensityChart, TeamResponseChart, TeamSlaChart, WeatherCharts, WeeklyTrendChart } from "./report-charts";

/** Durum renkleri ayrılmıştır ve her zaman ikon + etiketle birlikte kullanılır */
const LEVEL: Record<HealthLevel, { label: string; color: string; icon: typeof CheckCircle2 }> = {
  GOOD: { label: "İyi", color: "var(--resolved)", icon: CheckCircle2 },
  FAIR: { label: "Orta", color: "var(--warning)", icon: CircleAlert },
  POOR: { label: "Zayıf", color: "var(--high)", icon: AlertTriangle },
  CRITICAL: { label: "Kritik", color: "var(--critical)", icon: ShieldAlert },
};
const RISK: Record<"HIGH" | "MEDIUM" | "LOW", { label: string; color: string }> = {
  HIGH: { label: "Yüksek risk", color: "var(--critical)" },
  MEDIUM: { label: "Orta risk", color: "var(--warning)" },
  LOW: { label: "Düşük risk", color: "var(--muted)" },
};

type Period = "30" | "90" | "180";

const pct = (v: number | null) => (v === null ? "—" : `%${Math.round(v * 100)}`);
const hrs = (v: number | null) => (v === null ? "—" : v < 48 ? `${v.toLocaleString("tr-TR")} sa` : `${(v / 24).toLocaleString("tr-TR", { maximumFractionDigits: 1 })} gün`);

function LevelBadge({ level }: { level: HealthLevel }) {
  const L = LEVEL[level];
  const Icon = L.icon;
  return (
    <Badge color={L.color}>
      <Icon className="size-3" /> {L.label}
    </Badge>
  );
}

/** Önceki döneme göre değişim; `goodWhenUp` iyileşmenin yönünü belirtir */
function Delta({ now, prev, goodWhenUp, format }: { now: number | null; prev: number | null; goodWhenUp: boolean; format: (v: number) => string }) {
  if (now === null || prev === null || prev === 0) return <span className="text-[11px] text-muted">önceki dönem verisi yok</span>;
  const diff = now - prev;
  if (Math.abs(diff) < 1e-9) return <span className="text-[11px] text-muted">değişim yok</span>;
  const up = diff > 0;
  const good = up === goodWhenUp;
  const Icon = up ? ArrowUpRight : ArrowDownRight;
  return (
    <span className={cn("inline-flex items-center gap-0.5 text-[11px] font-semibold", good ? "text-resolved" : "text-critical")}>
      <Icon className="size-3.5" />
      {format(Math.abs(diff))} <span className="font-normal text-muted">önceki döneme göre</span>
    </span>
  );
}

function Tile({ label, value, children, className }: { label: string; value: ReactNode; children?: ReactNode; className?: string }) {
  return (
    <div className={cn("kg-print-avoid rounded-2xl border border-border bg-surface p-4 shadow-sm", className)}>
      <p className="text-xs font-medium text-muted">{label}</p>
      <p className="mt-1 text-2xl font-bold tracking-tight text-fg tabular">{value}</p>
      <div className="mt-1">{children}</div>
    </div>
  );
}

function KpiRow({ r }: { r: CityHealthReport }) {
  const k = r.kpis;
  const L = LEVEL[k.level];
  const Icon = L.icon;
  return (
    <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6">
      <div className="kg-print-avoid col-span-2 rounded-2xl border border-border bg-surface p-4 shadow-sm md:col-span-1">
        <p className="flex items-center gap-1.5 text-xs font-medium text-muted">
          <HeartPulse className="size-3.5" /> Kent sağlık skoru
        </p>
        <div className="mt-1 flex items-baseline gap-2">
          <span className="text-4xl font-bold tracking-tight text-fg tabular">{k.healthScore}</span>
          <span className="text-sm text-muted">/ 100</span>
        </div>
        <p className="mt-1 inline-flex items-center gap-1 text-xs font-semibold" style={{ color: L.color }}>
          <Icon className="size-3.5" /> {L.label}
        </p>
      </div>
      <Tile label="Toplam bildirim" value={k.total.toLocaleString("tr-TR")}>
        <Delta now={k.total} prev={k.previous.total} goodWhenUp={false} format={(v) => v.toLocaleString("tr-TR")} />
      </Tile>
      <Tile label="SLA uyumu" value={pct(k.slaCompliance)}>
        <Delta now={k.slaCompliance} prev={k.previous.slaCompliance} goodWhenUp format={(v) => `${Math.round(v * 100)} puan`} />
      </Tile>
      <Tile label="Medyan çözüm süresi" value={hrs(k.medianResolutionHours)}>
        <Delta now={k.medianResolutionHours} prev={k.previous.medianResolutionHours} goodWhenUp={false} format={(v) => hrs(Math.round(v * 10) / 10)} />
      </Tile>
      <Tile label="Tekrarlayan sorun oranı" value={pct(k.recurrenceRate)}>
        <span className="text-[11px] text-muted">{k.recurringCount} kronik nokta kaydı</span>
      </Tile>
      <Tile label="Ortalama aciliyet" value={k.avgUrgency === null ? "—" : `${k.avgUrgency}/10`}>
        <span className="text-[11px] text-muted">
          {k.open} açık · {k.openOverdue} gecikmiş
        </span>
      </Tile>
    </div>
  );
}

function MaintenanceTable({ items }: { items: CityHealthReport["maintenance"] }) {
  const [group, setGroup] = useState<"ALL" | "INFRA">("INFRA");
  const infraGroups = new Set(["INFRASTRUCTURE", "ROAD", "WEATHER"]);
  const rows = group === "ALL" ? items : items.filter((i) => infraGroups.has(i.category.group));
  return (
    <section className="kg-print-avoid rounded-2xl border border-border bg-surface p-4 shadow-sm">
      <header className="mb-3 flex flex-wrap items-start justify-between gap-2">
        <div>
          <h2 className="flex items-center gap-1.5 text-sm font-semibold text-fg">
            <Wrench className="size-4 text-accent" /> Kestirimci bakım — tekrarlayan sorun noktaları
          </h2>
          <p className="mt-0.5 max-w-3xl text-xs text-muted">
            Aynı noktada (~65 m) aynı türde en az iki kez yaşanan sorunlar. Bir sonraki olası arıza, olaylar arası medyan süreden
            tahmin edilir. Risk puanı tekrar sayısı, yakın tarih, sıklık, hava bağımlılığı ve sorun önemiyle hesaplanır.
          </p>
        </div>
        <Segmented<"ALL" | "INFRA">
          ariaLabel="Kapsam"
          value={group}
          onChange={setGroup}
          className="print:hidden"
          options={[
            { value: "INFRA", label: "Altyapı · yol · hava" },
            { value: "ALL", label: `Tümü (${items.length})` },
          ]}
        />
      </header>
      {rows.length === 0 ? (
        <EmptyState title="Tekrarlayan sorun noktası yok" description="Aynı noktada tekrar eden arıza bulunmadı." />
      ) : (
        <div className="scrollbar-thin overflow-x-auto">
          <table className="w-full min-w-[860px] text-left text-xs">
            <thead>
              <tr className="border-b border-border text-muted">
                <th className="px-2 py-2 font-semibold">Risk</th>
                <th className="px-2 py-2 font-semibold">Nokta</th>
                <th className="px-2 py-2 text-right font-semibold">Tekrar</th>
                <th className="px-2 py-2 text-right font-semibold">Aralık</th>
                <th className="px-2 py-2 font-semibold">Sonraki olası arıza</th>
                <th className="px-2 py-2 font-semibold">Önerilen kalıcı çözüm</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((m) => (
                <tr key={m.key} className="border-b border-border/60 align-top last:border-0">
                  <td className="px-2 py-2.5">
                    <div className="flex flex-col gap-1">
                      <span className="text-base font-bold text-fg tabular">{m.riskScore}</span>
                      <Badge color={RISK[m.riskLevel].color}>{RISK[m.riskLevel].label}</Badge>
                    </div>
                  </td>
                  <td className="px-2 py-2.5">
                    <p className="font-semibold text-fg">{m.category.name}</p>
                    <p className="text-muted">
                      {m.neighbourhood ?? "—"} · {GROUP_LABEL[m.category.group]}
                    </p>
                    <a
                      href={googleMapsUrl(m)}
                      target="_blank"
                      rel="noreferrer"
                      className="mt-0.5 inline-flex items-center gap-1 text-[11px] font-medium text-accent hover:underline print:hidden"
                    >
                      <ExternalLink className="size-3" /> Haritada
                    </a>
                  </td>
                  <td className="px-2 py-2.5 text-right text-fg tabular">{m.occurrences}×</td>
                  <td className="px-2 py-2.5 text-right text-fg-2 tabular">{m.medianIntervalDays === null ? "—" : `${m.medianIntervalDays} gün`}</td>
                  <td className="px-2 py-2.5">
                    {m.isOpenNow ? (
                      <span className="font-semibold text-critical">Şu an yine açık</span>
                    ) : m.daysUntilNext === null ? (
                      "—"
                    ) : m.daysUntilNext <= 0 ? (
                      <span className="font-semibold text-critical">Beklenen tarih geçti</span>
                    ) : (
                      <span className="inline-flex items-center gap-1 text-fg">
                        <CalendarClock className="size-3.5 text-muted" /> {m.daysUntilNext} gün içinde
                      </span>
                    )}
                    {m.predictedNextAt && !m.isOpenNow && (
                      <p className="text-[11px] text-muted">{formatDateTime(m.predictedNextAt).split(" ").slice(0, 3).join(" ")}</p>
                    )}
                    {m.trigger && <p className="mt-0.5 text-[11px] text-fg-2">{m.trigger}</p>}
                  </td>
                  <td className="max-w-sm px-2 py-2.5 text-fg-2">{m.recommendation}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}

function NeighbourhoodTable({ rows }: { rows: CityHealthReport["neighbourhoods"] }) {
  const sorted = [...rows].sort((a, b) => a.healthScore - b.healthScore);
  return (
    <section className="kg-print-avoid rounded-2xl border border-border bg-surface p-4 shadow-sm">
      <h2 className="text-sm font-semibold text-fg">Mahalle sağlık karnesi</h2>
      <p className="mt-0.5 text-xs text-muted">
        Sağlık skoru = %35 SLA uyumu + %25 tekrarsızlık + %25 gecikmesiz açık iş + %15 çözüm hızı. En zayıf mahalleler üstte.
      </p>
      <div className="scrollbar-thin mt-3 overflow-x-auto">
        <table className="w-full min-w-[720px] text-left text-xs">
          <thead>
            <tr className="border-b border-border text-muted">
              <th className="px-2 py-2 font-semibold">Mahalle</th>
              <th className="px-2 py-2 text-right font-semibold">Skor</th>
              <th className="px-2 py-2 text-right font-semibold">Bildirim</th>
              <th className="px-2 py-2 text-right font-semibold">10 bin kişide</th>
              <th className="px-2 py-2 text-right font-semibold">Açık / gecikmiş</th>
              <th className="px-2 py-2 text-right font-semibold">SLA</th>
              <th className="px-2 py-2 text-right font-semibold">Medyan çözüm</th>
              <th className="px-2 py-2 font-semibold">En sık sorun</th>
            </tr>
          </thead>
          <tbody>
            {sorted.map((n) => (
              <tr key={n.id} className="border-b border-border/60 last:border-0">
                <td className="px-2 py-2">
                  <p className="font-medium text-fg">{n.name}</p>
                  <p className="text-[11px] text-muted">{n.district}</p>
                </td>
                <td className="px-2 py-2 text-right">
                  <div className="flex items-center justify-end gap-1.5">
                    <span className="font-bold text-fg tabular">{n.healthScore}</span>
                    <LevelBadge level={n.level} />
                  </div>
                </td>
                <td className="px-2 py-2 text-right tabular text-fg-2">{n.total}</td>
                <td className="px-2 py-2 text-right tabular text-fg-2">{n.per10k ?? "—"}</td>
                <td className="px-2 py-2 text-right tabular text-fg-2">
                  {n.open} / <span className={n.openOverdue > 0 ? "font-semibold text-critical" : undefined}>{n.openOverdue}</span>
                </td>
                <td className="px-2 py-2 text-right tabular text-fg-2">{pct(n.slaCompliance)}</td>
                <td className="px-2 py-2 text-right tabular text-fg-2">{hrs(n.medianResolutionHours)}</td>
                <td className="px-2 py-2 text-fg-2">{n.topCategory ? `${n.topCategory.name} (${n.topCategory.count})` : "—"}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}

function ReportSkeleton() {
  return (
    <div className="space-y-4" role="status" aria-label="Rapor hazırlanıyor">
      <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6">
        {Array.from({ length: 6 }, (_, i) => (
          <Skeleton key={i} className="h-28 rounded-2xl" />
        ))}
      </div>
      <div className="grid gap-4 xl:grid-cols-2">
        <Skeleton className="h-80 rounded-2xl" />
        <Skeleton className="h-80 rounded-2xl" />
      </div>
      <Skeleton className="h-96 rounded-2xl" />
    </div>
  );
}

function CityHealthInner() {
  const { session, logout } = useSession();
  const [period, setPeriod] = useState<Period>("90");
  const report = useCityHealth(Number(period));
  const r = report.data;

  return (
    <div className="min-h-dvh">
      <header className="sticky top-0 z-30 flex items-center gap-3 border-b border-border bg-surface/95 px-3 py-2 backdrop-blur sm:px-4 print:static">
        <Brand subtitle="Kent Sağlığı Raporu" />
        <OpsNav className="print:hidden" />
        <div className="ml-auto flex items-center gap-2 print:hidden">
          <ThemeToggle />
          <button
            type="button"
            onClick={logout}
            aria-label="Çıkış yap"
            className="inline-flex size-9 items-center justify-center rounded-lg text-muted hover:bg-surface-3 hover:text-fg"
          >
            <LogOut className="size-4" />
          </button>
        </div>
      </header>

      <main className="mx-auto max-w-[1440px] space-y-4 px-4 py-5">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <h1 className="text-xl font-bold tracking-tight text-fg">Kent Sağlığı Raporu</h1>
            <p className="text-sm text-muted">
              {r
                ? `${formatDateTime(r.window.from).split(" ").slice(0, 3).join(" ")} – ${formatDateTime(r.window.to).split(" ").slice(0, 3).join(" ")} · ${session?.user.role === "DEPT_MANAGER" ? (session.user.department?.name ?? "Biriminiz") : "Erzurum geneli"}`
                : "Mahalle yoğunlukları, ekip müdahale süreleri ve tekrarlayan altyapı sorunları"}
            </p>
          </div>
          <div className="flex items-center gap-2 print:hidden">
            <Segmented<Period>
              ariaLabel="Dönem"
              value={period}
              onChange={setPeriod}
              options={[
                { value: "30", label: "30 gün" },
                { value: "90", label: "90 gün" },
                { value: "180", label: "180 gün" },
              ]}
            />
            <Button variant="secondary" onClick={() => window.print()} disabled={!r}>
              <Printer className="size-4" /> Yazdır / PDF
            </Button>
          </div>
        </div>

        {report.isLoading && <ReportSkeleton />}
        {report.error && !r && <ErrorState message={errorMessage(report.error)} onRetry={() => void report.refetch()} />}
        {r && r.kpis.total === 0 && (
          <EmptyState title="Bu dönemde kayıt yok" description="Daha uzun bir dönem seçin." icon={<HeartPulse className="size-6" />} />
        )}
        {r && r.kpis.total > 0 && (
          <div className={cn("space-y-4 transition-opacity", report.isFetching && "opacity-60")}>
            <KpiRow r={r} />
            <div className="grid gap-4 xl:grid-cols-2">
              <WeeklyTrendChart data={r.weeklyTrend} />
              <WeatherCharts data={r.weather} />
            </div>
            <MaintenanceTable items={r.maintenance} />
            <div className="grid gap-4 xl:grid-cols-2">
              <NeighbourhoodDensityChart data={r.neighbourhoods} />
              <CategoryChart data={r.categoryGroups} />
            </div>
            <div className="grid gap-4 xl:grid-cols-2">
              <TeamResponseChart data={r.teams} />
              <TeamSlaChart data={r.teams} />
            </div>
            <NeighbourhoodTable rows={r.neighbourhoods} />
            <p className="text-center text-[11px] text-muted">Rapor oluşturulma: {formatDateTime(r.generatedAt)} · KentGöz</p>
          </div>
        )}
      </main>
    </div>
  );
}

export function CityHealthReportPage() {
  return (
    <AuthGate roles={["ANALYST", "ADMIN", "DEPT_MANAGER", "OPERATOR"]} next="/rapor">
      <CityHealthInner />
    </AuthGate>
  );
}
