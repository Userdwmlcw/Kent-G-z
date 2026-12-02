"use client";

import { BarChart3, Table2 } from "lucide-react";
import { useMemo, useState, type ReactNode } from "react";
import { useTheme } from "@/components/theme-toggle";
import { cn } from "@/components/ui/cn";

export interface ChartColors {
  series: [string, string, string];
  grid: string;
  axis: string;
  text: string;
  surface: string;
}

/** Grafik renkleri CSS değişkenlerinden okunur; tema değişince yeniden hesaplanır */
export function useChartColors(): ChartColors {
  const theme = useTheme();
  return useMemo(() => {
    const css = getComputedStyle(document.documentElement);
    const v = (name: string) => css.getPropertyValue(name).trim();
    return {
      series: [v("--series-1"), v("--series-2"), v("--series-3")],
      grid: v("--chart-grid"),
      axis: v("--muted"),
      text: v("--fg"),
      surface: v("--surface"),
    };
    // tema değişince CSS değişkenleri de değişir
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [theme]);
}

/** Recharts ortak eksen/ızgara ayarları */
export function axisProps(c: ChartColors) {
  return {
    tick: { fill: c.axis, fontSize: 11 },
    tickLine: false,
    axisLine: { stroke: c.grid },
  } as const;
}

/** Grafik kartı: başlık, açıklama, grafik ↔ tablo geçişi (renk görünmeyen okuyucular için) */
export function ChartCard({
  title,
  subtitle,
  children,
  table,
  className,
  actions,
}: {
  title: string;
  subtitle?: ReactNode;
  children: ReactNode;
  table: ReactNode;
  className?: string;
  actions?: ReactNode;
}) {
  const [view, setView] = useState<"chart" | "table">("chart");
  return (
    <section className={cn("kg-print-avoid rounded-2xl border border-border bg-surface p-4 shadow-sm", className)}>
      <header className="mb-3 flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <h2 className="text-sm font-semibold text-fg">{title}</h2>
          {subtitle && <p className="mt-0.5 text-xs text-muted">{subtitle}</p>}
        </div>
        <div className="flex items-center gap-2 print:hidden">
          {actions}
          <div className="flex rounded-lg bg-surface-3 p-0.5" role="tablist" aria-label={`${title} görünümü`}>
            {(["chart", "table"] as const).map((v) => (
              <button
                key={v}
                role="tab"
                aria-selected={view === v}
                onClick={() => setView(v)}
                className={cn(
                  "inline-flex items-center gap-1 rounded-md px-2 py-1 text-[11px] font-semibold",
                  view === v ? "bg-surface text-fg shadow-sm" : "text-muted hover:text-fg",
                )}
              >
                {v === "chart" ? <BarChart3 className="size-3.5" /> : <Table2 className="size-3.5" />}
                {v === "chart" ? "Grafik" : "Tablo"}
              </button>
            ))}
          </div>
        </div>
      </header>
      {view === "chart" ? children : <div className="scrollbar-thin max-h-80 overflow-auto">{table}</div>}
    </section>
  );
}

export function DataTable({ head, rows }: { head: string[]; rows: Array<Array<ReactNode>> }) {
  return (
    <table className="w-full text-left text-xs">
      <thead className="sticky top-0 bg-surface">
        <tr className="border-b border-border text-muted">
          {head.map((h, i) => (
            <th key={h} className={cn("px-2 py-1.5 font-semibold", i > 0 && "text-right")}>
              {h}
            </th>
          ))}
        </tr>
      </thead>
      <tbody>
        {rows.map((r, i) => (
          <tr key={i} className="border-b border-border/60 last:border-0">
            {r.map((cell, j) => (
              <td key={j} className={cn("px-2 py-1.5 text-fg-2 tabular", j > 0 && "text-right")}>
                {cell}
              </td>
            ))}
          </tr>
        ))}
      </tbody>
    </table>
  );
}

interface TooltipPayload {
  name?: string | number;
  value?: number | string | Array<number | string>;
  color?: string;
  dataKey?: string | number;
}

/** Tema uyumlu ipucu kutusu */
export function ChartTooltip({
  active,
  payload,
  label,
  unit = "",
  labelFormatter,
}: {
  active?: boolean;
  payload?: readonly TooltipPayload[];
  label?: string | number;
  unit?: string;
  labelFormatter?: (label: string) => string;
}) {
  if (!active || !payload || payload.length === 0) return null;
  return (
    <div className="rounded-lg border border-border bg-surface px-3 py-2 text-xs shadow-lg">
      {label !== undefined && <p className="mb-1 font-semibold text-fg">{labelFormatter ? labelFormatter(String(label)) : label}</p>}
      {payload.map((p) => (
        <p key={String(p.dataKey)} className="flex items-center gap-2 text-fg-2">
          <span className="size-2 rounded-sm" style={{ background: p.color }} />
          <span className="flex-1">{p.name}</span>
          <span className="font-semibold text-fg tabular">
            {typeof p.value === "number" ? p.value.toLocaleString("tr-TR", { maximumFractionDigits: 1 }) : String(p.value ?? "—")}
            {unit}
          </span>
        </p>
      ))}
    </div>
  );
}

export function Legend({ items }: { items: Array<{ label: string; color: string }> }) {
  return (
    <ul className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-xs text-fg-2" aria-label="Lejant">
      {items.map((i) => (
        <li key={i.label} className="flex items-center gap-1.5">
          <span className="size-2.5 rounded-sm" style={{ background: i.color }} />
          {i.label}
        </li>
      ))}
    </ul>
  );
}
