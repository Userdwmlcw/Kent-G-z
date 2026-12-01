"use client";

import { CheckCircle2, Layers, RotateCcw, Truck, Video } from "lucide-react";
import { useState } from "react";
import type { CommandMapLayers } from "@/components/map/command-map";
import { cn } from "@/components/ui/cn";
import { LIFECYCLE, URGENCY } from "@/lib/issue-style";

const LAYER_LABELS: Record<keyof CommandMapLayers, string> = {
  pins: "Arıza pinleri (kümeli)",
  heat: "Kör nokta ısı haritası",
  blindSpots: "Kör nokta altıgenleri",
  teams: "Sahadaki ekipler",
  cameras: "Kent kameraları",
};

export function LayerToggle({ layers, onChange }: { layers: CommandMapLayers; onChange: (l: CommandMapLayers) => void }) {
  return (
    <div className="rounded-xl border border-border bg-surface/95 p-2 shadow-lg backdrop-blur">
      <p className="flex items-center gap-1.5 px-1 pb-1.5 text-[11px] font-semibold uppercase tracking-wide text-muted">
        <Layers className="size-3.5" /> Katmanlar
      </p>
      {(Object.keys(LAYER_LABELS) as Array<keyof CommandMapLayers>).map((key) => (
        <label key={key} className="flex cursor-pointer items-center gap-2 rounded-md px-1 py-1 text-sm text-fg-2 hover:bg-surface-3">
          <input
            type="checkbox"
            className="size-4 accent-[var(--accent)]"
            checked={layers[key]}
            onChange={(e) => onChange({ ...layers, [key]: e.target.checked })}
          />
          {LAYER_LABELS[key]}
        </label>
      ))}
    </div>
  );
}

function Swatch({ fill, ring, children }: { fill: string; ring?: string; children: React.ReactNode }) {
  return (
    <span className="flex items-center gap-2">
      <span className="size-3.5 rounded-full" style={{ background: fill, border: `2.5px solid ${ring ?? "#fff"}` }} />
      {children}
    </span>
  );
}

export function MapLegend({ showHeat }: { showHeat: boolean }) {
  // Geniş ekranlarda açık, dar ekranlarda haritayı kapatmasın diye kapalı başlar
  const [open, setOpen] = useState(() => typeof window !== "undefined" && window.matchMedia("(min-width: 1536px)").matches);
  return (
    <div className="rounded-xl border border-border bg-surface/95 text-xs text-fg-2 shadow-lg backdrop-blur">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        className="flex w-full items-center justify-between gap-6 px-3 py-2 text-[11px] font-semibold uppercase tracking-wide text-muted"
        aria-expanded={open}
      >
        Lejant <span>{open ? "−" : "+"}</span>
      </button>
      <div className={cn("space-y-2 px-3 pb-3", !open && "hidden")}>
        <div className="space-y-1.5">
          <Swatch fill={LIFECYCLE.FIRST_TIME.color}>İlk kez bildirilen</Swatch>
          <Swatch fill={LIFECYCLE.RECURRING.color}>
            <span className="inline-flex items-center gap-1">
              Tekrar eden <RotateCcw className="size-3" />
            </span>
          </Swatch>
          <Swatch fill={LIFECYCLE.RESOLVED.color}>
            <span className="inline-flex items-center gap-1">
              Çözüldü <CheckCircle2 className="size-3" />
            </span>
          </Swatch>
        </div>
        <div className="space-y-1.5 border-t border-border pt-2">
          <Swatch fill="#94a3b8" ring={URGENCY.CRITICAL.color}>Kritik (kırmızı halka)</Swatch>
          <Swatch fill="#94a3b8" ring={URGENCY.HIGH.color}>Yüksek (turuncu halka)</Swatch>
          <span className="flex items-center gap-2">
            <span className="flex size-4 items-center justify-center rounded bg-slate-900 text-white">
              <Truck className="size-2.5" />
            </span>
            Sahadaki ekip
          </span>
          <span className="flex items-center gap-2">
            <span className="flex size-4 items-center justify-center rounded-full bg-[#2563eb] text-white">
              <Video className="size-2.5" />
            </span>
            Kamera (renk: son gözlem)
          </span>
        </div>
        {showHeat && (
          <div className="border-t border-border pt-2">
            <p className="mb-1">Isı yoğunluğu</p>
            <div className="h-2 w-40 rounded-full" style={{ background: "linear-gradient(90deg,#ffeda0,#fecc5c,#fd8d3c,#f03b20,#bd0026)" }} />
            <div className="mt-0.5 flex justify-between text-[10px] text-muted">
              <span>düşük</span>
              <span>yüksek</span>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
