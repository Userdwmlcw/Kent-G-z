import type { ReactNode } from "react";
import { cn } from "./cn";

/** Renkli rozet — `color` bir CSS rengi veya değişkeni (ör. var(--critical)) */
export function Badge({
  color = "var(--muted)",
  solid = false,
  children,
  className,
  title,
}: {
  color?: string;
  solid?: boolean;
  children: ReactNode;
  className?: string;
  title?: string;
}) {
  return (
    <span
      title={title}
      className={cn(
        "inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-semibold leading-4 whitespace-nowrap",
        className,
      )}
      style={
        solid
          ? { background: color, color: "#fff" }
          : {
              background: `color-mix(in oklab, ${color} 14%, transparent)`,
              color,
              boxShadow: `inset 0 0 0 1px color-mix(in oklab, ${color} 30%, transparent)`,
            }
      }
    >
      {children}
    </span>
  );
}

export function Dot({ color, className }: { color: string; className?: string }) {
  return <span className={cn("inline-block size-2 shrink-0 rounded-full", className)} style={{ background: color }} />;
}
