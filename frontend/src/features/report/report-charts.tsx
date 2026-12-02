"use client";

import {
  Bar,
  BarChart,
  CartesianGrid,
  LabelList,
  Line,
  LineChart,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { EmptyState } from "@/components/ui/states";
import { GROUP_LABEL } from "@/lib/issue-style";
import type { CityHealthReport } from "@/lib/types";
import { axisProps, ChartCard, ChartTooltip, DataTable, Legend, useChartColors } from "./chart-kit";

const shortDate = new Intl.DateTimeFormat("tr-TR", { day: "numeric", month: "short", timeZone: "UTC" });
const fmtDay = (iso: string) => shortDate.format(new Date(`${iso}T00:00:00Z`));
const pct = (v: number | null) => (v === null ? "—" : `%${Math.round(v * 100)}`);
const hours = (v: number | null) => (v === null ? "—" : v < 48 ? `${v.toLocaleString("tr-TR")} sa` : `${(v / 24).toLocaleString("tr-TR", { maximumFractionDigits: 1 })} gün`);

/** 1) Haftalık açılan / çözülen / geç çözülen — zaman serisi, 3 seri, lejant + seri sonunda doğrudan etiket */
export function WeeklyTrendChart({ data }: { data: CityHealthReport["weeklyTrend"] }) {
  const c = useChartColors();
  const series = [
    { key: "opened", label: "Açılan", color: c.series[0] },
    { key: "resolved", label: "Çözülen", color: c.series[1] },
    { key: "resolvedLate", label: "SLA aşımıyla çözülen", color: c.series[2] },
  ] as const;
  const last = data.length - 1;
  return (
    <ChartCard
      title="Haftalık bildirim ve çözüm"
      subtitle="Açılan işlerin çözülenlerden fazla olduğu haftalar birikme (backlog) demektir. Son hafta henüz tamamlanmadı."
      table={
        <DataTable
          head={["Hafta", "Açılan", "Çözülen", "SLA aşımıyla çözülen"]}
          rows={data.map((w) => [fmtDay(w.week), w.opened, w.resolved, w.resolvedLate])}
        />
      }
    >
      <div className="h-80">
        <ResponsiveContainer width="100%" height="100%">
          <LineChart data={data} margin={{ top: 8, right: 96, bottom: 0, left: -12 }}>
            <CartesianGrid stroke={c.grid} vertical={false} />
            <XAxis dataKey="week" tickFormatter={fmtDay} {...axisProps(c)} minTickGap={16} />
            <YAxis allowDecimals={false} {...axisProps(c)} axisLine={false} />
            <Tooltip content={<ChartTooltip labelFormatter={(l) => `${fmtDay(l)} haftası`} />} cursor={{ stroke: c.axis, strokeDasharray: "3 3" }} />
            {series.map((s) => (
              <Line
                key={s.key}
                type="monotone"
                dataKey={s.key}
                name={s.label}
                stroke={s.color}
                strokeWidth={2}
                dot={false}
                activeDot={{ r: 4, stroke: c.surface, strokeWidth: 2 }}
                isAnimationActive={false}
              >
                <LabelList
                  dataKey={s.key}
                  content={(p) =>
                    p.index === last ? (
                      <text x={Number(p.x) + 8} y={Number(p.y) + 4} fontSize={11} fill={c.text}>
                        {s.label.split(" ")[0]}
                      </text>
                    ) : null
                  }
                />
              </Line>
            ))}
          </LineChart>
        </ResponsiveContainer>
      </div>
      <Legend items={series.map((s) => ({ label: s.label, color: s.color }))} />
    </ChartCard>
  );
}

/** 2) Mahalle yoğunluğu — 10 bin kişi başına bildirim, sıralı yatay çubuk (tek seri) */
export function NeighbourhoodDensityChart({ data }: { data: CityHealthReport["neighbourhoods"] }) {
  const c = useChartColors();
  const rows = data.filter((n) => n.per10k !== null && n.total > 0).slice(0, 12);
  return (
    <ChartCard
      title="Mahalle bazlı arıza yoğunluğu"
      subtitle="10 bin kişi başına bildirim — kalabalık mahallelerin doğal olarak çok bildirmesi dengelenir."
      table={
        <DataTable
          head={["Mahalle", "Bildirim", "10 bin kişide", "Açık", "SLA uyumu"]}
          rows={data.map((n) => [n.name, n.total, n.per10k ?? "—", n.open, pct(n.slaCompliance)])}
        />
      }
    >
      {rows.length === 0 ? (
        <EmptyState title="Bu dönemde veri yok" />
      ) : (
        <div style={{ height: Math.max(180, rows.length * 28) }}>
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={rows} layout="vertical" margin={{ top: 0, right: 40, bottom: 0, left: 8 }} barCategoryGap={4}>
              <CartesianGrid stroke={c.grid} horizontal={false} />
              <XAxis type="number" {...axisProps(c)} />
              <YAxis type="category" dataKey="name" width={130} {...axisProps(c)} axisLine={false} />
              <Tooltip content={<ChartTooltip unit=" / 10 bin kişi" />} cursor={{ fill: c.grid }} />
              <Bar dataKey="per10k" name="Bildirim yoğunluğu" fill={c.series[0]} radius={[0, 4, 4, 0]} isAnimationActive={false}>
                <LabelList dataKey="per10k" position="right" fontSize={11} fill={c.text} />
              </Bar>
            </BarChart>
          </ResponsiveContainer>
        </div>
      )}
    </ChartCard>
  );
}

/** 3) Ekip müdahale süreleri — bekleme (bildirim→atama) + saha (atama→çözüm), yığılmış yatay çubuk */
export function TeamResponseChart({ data }: { data: CityHealthReport["teams"] }) {
  const c = useChartColors();
  const rows = data.filter((t) => t.avgFieldHours !== null || t.avgWaitHours !== null).slice(0, 12);
  return (
    <ChartCard
      title="Ekiplerin ortalama müdahale süreleri"
      subtitle="Bekleme: bildirimden ekibe atamaya · Saha: atamadan çözüme (saat)."
      table={
        <DataTable
          head={["Ekip", "Atanan", "Çözülen", "Bekleme", "Saha", "Medyan çözüm", "SLA uyumu", "Açık iş"]}
          rows={data.map((t) => [
            t.name,
            t.assigned,
            t.resolved,
            hours(t.avgWaitHours),
            hours(t.avgFieldHours),
            hours(t.medianResolutionHours),
            pct(t.slaCompliance),
            t.openBacklog,
          ])}
        />
      }
    >
      {rows.length === 0 ? (
        <EmptyState title="Bu dönemde atanmış iş yok" />
      ) : (
        <>
          <div style={{ height: Math.max(180, rows.length * 30) }}>
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={rows} layout="vertical" margin={{ top: 0, right: 16, bottom: 0, left: 8 }} barCategoryGap={5}>
                <CartesianGrid stroke={c.grid} horizontal={false} />
                <XAxis type="number" unit=" sa" {...axisProps(c)} />
                <YAxis type="category" dataKey="name" width={150} {...axisProps(c)} axisLine={false} />
                <Tooltip content={<ChartTooltip unit=" sa" />} cursor={{ fill: c.grid }} />
                <Bar dataKey="avgWaitHours" name="Bekleme" stackId="t" fill={c.series[0]} stroke={c.surface} strokeWidth={2} isAnimationActive={false} />
                <Bar
                  dataKey="avgFieldHours"
                  name="Saha"
                  stackId="t"
                  fill={c.series[1]}
                  stroke={c.surface}
                  strokeWidth={2}
                  radius={[0, 4, 4, 0]}
                  isAnimationActive={false}
                />
              </BarChart>
            </ResponsiveContainer>
          </div>
          <Legend
            items={[
              { label: "Bekleme (bildirim → atama)", color: c.series[0] },
              { label: "Saha (atama → çözüm)", color: c.series[1] },
            ]}
          />
        </>
      )}
    </ChartCard>
  );
}

/** 4) Ekip SLA uyumu — % (ayrı grafik: süre ile yüzde tek eksende karıştırılmaz) */
export function TeamSlaChart({ data }: { data: CityHealthReport["teams"] }) {
  const c = useChartColors();
  const rows = data
    .filter((t) => t.slaCompliance !== null)
    .map((t) => ({ name: t.name, sla: Math.round((t.slaCompliance ?? 0) * 100) }))
    .sort((a, b) => a.sla - b.sla)
    .slice(0, 12);
  return (
    <ChartCard
      title="Ekip SLA uyumu"
      subtitle="Zamanında çözülen işlerin oranı · kesikli çizgi: %85 hedef."
      table={<DataTable head={["Ekip", "SLA uyumu"]} rows={rows.map((r) => [r.name, `%${r.sla}`])} />}
    >
      {rows.length === 0 ? (
        <EmptyState title="Çözülmüş iş yok" />
      ) : (
        <div style={{ height: Math.max(180, rows.length * 28) }}>
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={rows} layout="vertical" margin={{ top: 0, right: 40, bottom: 0, left: 8 }} barCategoryGap={4}>
              <CartesianGrid stroke={c.grid} horizontal={false} />
              <XAxis type="number" domain={[0, 100]} unit="%" {...axisProps(c)} />
              <YAxis type="category" dataKey="name" width={150} {...axisProps(c)} axisLine={false} />
              <Tooltip content={<ChartTooltip unit="%" />} cursor={{ fill: c.grid }} />
              <ReferenceLine x={85} stroke={c.axis} strokeDasharray="4 4" />
              <Bar dataKey="sla" name="SLA uyumu" fill={c.series[0]} radius={[0, 4, 4, 0]} isAnimationActive={false}>
                <LabelList dataKey="sla" position="right" fontSize={11} fill={c.text} formatter={(v) => `%${String(v)}`} />
              </Bar>
            </BarChart>
          </ResponsiveContainer>
        </div>
      )}
    </ChartCard>
  );
}

/** 5) Kategori grupları — bildirim sayısı */
export function CategoryChart({ data }: { data: CityHealthReport["categoryGroups"] }) {
  const c = useChartColors();
  const rows = data.map((g) => ({ name: GROUP_LABEL[g.group], total: g.total, open: g.open, recurring: g.recurringCount }));
  return (
    <ChartCard
      title="Sorun türleri"
      subtitle="Dönem içinde açılan kayıtların kategori grubuna göre dağılımı."
      table={
        <DataTable
          head={["Grup", "Bildirim", "Açık", "Tekrarlayan", "SLA uyumu", "Medyan çözüm"]}
          rows={data.map((g) => [GROUP_LABEL[g.group], g.total, g.open, g.recurringCount, pct(g.slaCompliance), hours(g.medianResolutionHours)])}
        />
      }
    >
      <div style={{ height: Math.max(160, rows.length * 30) }}>
        <ResponsiveContainer width="100%" height="100%">
          <BarChart data={rows} layout="vertical" margin={{ top: 0, right: 40, bottom: 0, left: 8 }} barCategoryGap={5}>
            <CartesianGrid stroke={c.grid} horizontal={false} />
            <XAxis type="number" allowDecimals={false} {...axisProps(c)} />
            <YAxis type="category" dataKey="name" width={110} {...axisProps(c)} axisLine={false} />
            <Tooltip content={<ChartTooltip />} cursor={{ fill: c.grid }} />
            <Bar dataKey="total" name="Bildirim" fill={c.series[0]} radius={[0, 4, 4, 0]} isAnimationActive={false}>
              <LabelList dataKey="total" position="right" fontSize={11} fill={c.text} />
            </Bar>
          </BarChart>
        </ResponsiveContainer>
      </div>
    </ChartCard>
  );
}

/** 6) Yağış ve hava kaynaklı arızalar — aynı zaman ekseninde iki ayrı grafik (çift eksen yok) */
export function WeatherCharts({ data }: { data: CityHealthReport["weather"] }) {
  const c = useChartColors();
  const rho = data.correlation.sameDay;
  const rhoNext = data.correlation.nextDay;
  const strength = (v: number | null) =>
    v === null ? "hesaplanamadı" : Math.abs(v) >= 0.5 ? "güçlü" : Math.abs(v) >= 0.3 ? "orta" : "zayıf";
  return (
    <ChartCard
      title="Yağış ve su kaynaklı arızalar"
      subtitle={
        <>
          Spearman sıra korelasyonu: aynı gün ρ = {rho ?? "—"} ({strength(rho)}), ertesi gün ρ = {rhoNext ?? "—"} ({strength(rhoNext)}) ·{" "}
          {data.correlation.days} gün. Korelasyon nedensellik göstermez.
        </>
      }
      table={
        <DataTable
          head={["Gün", "Yağış (mm)", "Kar (cm)", "Su kaynaklı arıza", "Kar / buz işi"]}
          rows={data.series.map((d) => [fmtDay(d.date), d.precipitationMm, d.snowfallCm, d.waterIssues, d.winterIssues])}
        />
      }
    >
      <p className="mb-1 text-[11px] font-medium text-muted">Günlük yağış (mm)</p>
      <div className="h-28">
        <ResponsiveContainer width="100%" height="100%">
          <BarChart data={data.series} margin={{ top: 4, right: 8, bottom: 0, left: -12 }} syncId="weather">
            <CartesianGrid stroke={c.grid} vertical={false} />
            <XAxis dataKey="date" tickFormatter={fmtDay} {...axisProps(c)} hide />
            <YAxis {...axisProps(c)} axisLine={false} />
            <Tooltip content={<ChartTooltip unit=" mm" labelFormatter={fmtDay} />} cursor={{ fill: c.grid }} />
            <Bar dataKey="precipitationMm" name="Yağış" fill={c.series[0]} radius={[4, 4, 0, 0]} isAnimationActive={false} />
          </BarChart>
        </ResponsiveContainer>
      </div>
      <p className="mb-1 mt-3 text-[11px] font-medium text-muted">Günlük arıza bildirimi</p>
      <div className="h-36">
        <ResponsiveContainer width="100%" height="100%">
          <BarChart data={data.series} margin={{ top: 4, right: 8, bottom: 0, left: -12 }} syncId="weather" barGap={2}>
            <CartesianGrid stroke={c.grid} vertical={false} />
            <XAxis dataKey="date" tickFormatter={fmtDay} {...axisProps(c)} minTickGap={24} />
            <YAxis allowDecimals={false} {...axisProps(c)} axisLine={false} />
            <Tooltip content={<ChartTooltip labelFormatter={fmtDay} />} cursor={{ fill: c.grid }} />
            <Bar dataKey="waterIssues" name="Su kaynaklı (baskın, kanal, ızgara, şebeke)" fill={c.series[1]} radius={[4, 4, 0, 0]} isAnimationActive={false} />
            <Bar dataKey="winterIssues" name="Kar / buz" fill={c.series[2]} radius={[4, 4, 0, 0]} isAnimationActive={false} />
          </BarChart>
        </ResponsiveContainer>
      </div>
      <Legend
        items={[
          { label: "Yağış (mm)", color: c.series[0] },
          { label: "Su kaynaklı arıza", color: c.series[1] },
          { label: "Kar / buz işi", color: c.series[2] },
        ]}
      />
    </ChartCard>
  );
}
