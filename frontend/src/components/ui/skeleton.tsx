import { cn } from "./cn";

export function Skeleton({ className }: { className?: string }) {
  return <div className={cn("animate-pulse rounded-md bg-surface-3", className)} aria-hidden />;
}

/** Liste yükleniyor iskeleti */
export function ListSkeleton({ rows = 6, className }: { rows?: number; className?: string }) {
  return (
    <div className={cn("space-y-2", className)} role="status" aria-label="Yükleniyor">
      {Array.from({ length: rows }, (_, i) => (
        <div key={i} className="rounded-xl border border-border bg-surface p-3">
          <div className="flex items-center gap-3">
            <Skeleton className="size-9 rounded-full" />
            <div className="flex-1 space-y-2">
              <Skeleton className="h-3.5 w-3/5" />
              <Skeleton className="h-3 w-2/5" />
            </div>
            <Skeleton className="h-5 w-14 rounded-full" />
          </div>
        </div>
      ))}
    </div>
  );
}

/** Harita yükleniyor iskeleti */
export function MapSkeleton({ className, label = "Harita yükleniyor…" }: { className?: string; label?: string }) {
  return (
    <div
      className={cn("relative flex h-full w-full items-center justify-center overflow-hidden bg-surface-3", className)}
      role="status"
    >
      <div
        className="absolute inset-0 opacity-60"
        style={{
          backgroundImage:
            "linear-gradient(var(--border) 1px, transparent 1px), linear-gradient(90deg, var(--border) 1px, transparent 1px)",
          backgroundSize: "48px 48px",
        }}
      />
      <div className="relative flex items-center gap-2 rounded-full bg-surface px-4 py-2 text-sm text-muted shadow">
        <span className="size-4 animate-spin rounded-full border-2 border-accent border-t-transparent" />
        {label}
      </div>
    </div>
  );
}
