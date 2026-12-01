"use client";

import { Truck, Warehouse } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { cn } from "@/components/ui/cn";
import { formatKm } from "@/lib/format";
import { DUTY } from "@/lib/issue-style";
import type { TeamSuggestion } from "@/lib/types";

/** Ekip seçimi kartı — sahadaki ekip konumundan, diğerleri şantiyeden mesafe */
export function SuggestionCard({ s, checked, onPick }: { s: TeamSuggestion; checked: boolean; onPick: () => void }) {
  return (
    <label
      className={cn(
        "block cursor-pointer rounded-xl border p-3 transition",
        checked ? "border-accent bg-accent-soft" : "border-border bg-surface hover:border-border-strong",
      )}
    >
      <div className="flex items-start gap-3">
        <input type="radio" name="team" className="mt-1 size-4 accent-[var(--accent)]" checked={checked} onChange={onPick} />
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="font-semibold text-fg">{s.team.name}</span>
            {s.recommended && <Badge color="var(--resolved)" solid>Önerilen</Badge>}
          </div>
          <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-muted">
            <span className="inline-flex items-center gap-1" style={{ color: DUTY[s.dutyStatus].cssVar }}>
              {s.source === "FIELD" ? <Truck className="size-3.5" /> : <Warehouse className="size-3.5" />}
              {s.source === "FIELD" ? DUTY[s.dutyStatus].label : "Merkezden çıkış"}
            </span>
            {s.distanceKm !== null && (
              <span className="font-medium text-fg-2 tabular">
                {formatKm(s.distanceKm)} · ~{s.etaMinutes} dk
              </span>
            )}
            <span>· {s.openTaskCount} açık iş</span>
          </div>
          {s.location?.ageMinutes !== null && s.location?.ageMinutes !== undefined && s.isInField && (
            <p className="mt-1 text-[11px] text-muted">Konum {s.location.ageMinutes} dk önce güncellendi</p>
          )}
        </div>
      </div>
    </label>
  );
}

