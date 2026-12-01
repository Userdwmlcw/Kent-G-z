import { Truck } from "lucide-react";
import type { TeamDutyStatus } from "@/lib/types";
import { DUTY } from "@/lib/issue-style";

/** Sahadaki ekip aracı işaretçisi (kare: sorun pinlerinden ayırt edilsin) */
export function TeamMarker({ name, dutyStatus, highlighted = false }: { name: string; dutyStatus: TeamDutyStatus; highlighted?: boolean }) {
  return (
    <div className="flex flex-col items-center gap-0.5">
      <div
        className="flex size-7 items-center justify-center rounded-md bg-slate-900 text-white"
        style={{
          border: `2.5px solid ${DUTY[dutyStatus].cssVar}`,
          boxShadow: highlighted ? "0 0 0 4px rgba(34,197,94,.45), 0 3px 8px rgba(0,0,0,.4)" : "0 2px 6px rgba(0,0,0,.35)",
        }}
      >
        <Truck className="size-4" strokeWidth={2.4} />
      </div>
      <span className="max-w-28 truncate rounded bg-slate-900/85 px-1.5 py-px text-[10px] font-semibold text-white">{name}</span>
    </div>
  );
}
