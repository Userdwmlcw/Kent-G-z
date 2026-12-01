import { CheckCircle2, RotateCcw } from "lucide-react";
import type { CategoryGroup, IssueLifecycle, IssueUrgency } from "@/lib/types";
import { LIFECYCLE, URGENCY } from "@/lib/issue-style";
import { GROUP_ICON } from "../category-icon";
import { cn } from "../ui/cn";

/**
 * Harita işaretçisi
 *  - Dolgu: yaşam döngüsü (ilk kez = mavi, tekrar eden = mor, çözüldü = yeşil)
 *  - Halka: aciliyet (kritik = kırmızı + nabız, yüksek = turuncu)
 *  - İkon: kategori grubu; tekrar edende ↻ rozeti, çözülende ✓ rozeti
 */
export function IssuePin({
  lifecycle,
  urgency,
  group,
  selected = false,
  size = 30,
}: {
  lifecycle: IssueLifecycle;
  urgency: IssueUrgency;
  group: CategoryGroup;
  selected?: boolean;
  size?: number;
}) {
  const Icon = GROUP_ICON[group];
  const fill = LIFECYCLE[lifecycle].color;
  const ring = urgency === "CRITICAL" || urgency === "HIGH" ? URGENCY[urgency].color : "#ffffff";
  const s = selected ? size * 1.3 : size;
  return (
    <div className="relative flex flex-col items-center" style={{ transform: "translateY(4px)" }}>
      <div
        className={cn("relative isolate flex items-center justify-center rounded-full", urgency === "CRITICAL" && "kg-pulse")}
        style={{
          width: s,
          height: s,
          background: fill,
          border: `3px solid ${ring}`,
          boxShadow: selected ? `0 0 0 4px color-mix(in oklab, ${fill} 35%, transparent), 0 4px 10px rgba(0,0,0,.35)` : "0 2px 6px rgba(0,0,0,.35)",
        }}
      >
        <Icon className="text-white" style={{ width: s * 0.5, height: s * 0.5 }} strokeWidth={2.4} />
        {lifecycle === "RECURRING" && (
          <span className="absolute -right-1.5 -top-1.5 flex size-4 items-center justify-center rounded-full bg-white shadow">
            <RotateCcw className="size-3" style={{ color: fill }} strokeWidth={3} />
          </span>
        )}
        {lifecycle === "RESOLVED" && (
          <span className="absolute -right-1.5 -top-1.5 flex size-4 items-center justify-center rounded-full bg-white shadow">
            <CheckCircle2 className="size-3.5" style={{ color: fill }} strokeWidth={3} />
          </span>
        )}
      </div>
      <div
        className="-mt-0.5 h-0 w-0"
        style={{ borderLeft: "5px solid transparent", borderRight: "5px solid transparent", borderTop: `7px solid ${ring === "#ffffff" ? fill : ring}` }}
      />
    </div>
  );
}
