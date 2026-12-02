import { URGENCY_LEVEL, urgencyLevelOf } from "@/lib/issue-style";
import { cn } from "./ui/cn";

/** 1–10 aciliyet göstergesi: 10 dilimlik çubuk + sayı + seviye etiketi (renk tek başına anlam taşımaz) */
export function UrgencyMeter({ score, compact = false, className }: { score: number; compact?: boolean; className?: string }) {
  const level = urgencyLevelOf(score);
  const color = URGENCY_LEVEL[level].cssVar;
  return (
    <div className={cn("flex items-center gap-2", className)} role="meter" aria-valuemin={1} aria-valuemax={10} aria-valuenow={score} aria-label={`Aciliyet ${score}/10, ${URGENCY_LEVEL[level].label}`}>
      <div className={cn("flex gap-0.5", compact ? "w-20" : "w-32")} aria-hidden>
        {Array.from({ length: 10 }, (_, i) => (
          <span key={i} className={cn("flex-1 rounded-sm", compact ? "h-1.5" : "h-2.5")} style={{ background: i < score ? color : "var(--surface-3)" }} />
        ))}
      </div>
      <span className={cn("font-bold tabular text-fg", compact ? "text-xs" : "text-sm")}>{score}/10</span>
      <span className={cn("font-semibold", compact ? "text-[11px]" : "text-xs")} style={{ color }}>
        {URGENCY_LEVEL[level].label}
      </span>
    </div>
  );
}
