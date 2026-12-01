import { AlertTriangle, Inbox, RefreshCw } from "lucide-react";
import type { ReactNode } from "react";
import { Button } from "./button";
import { cn } from "./cn";

export function EmptyState({
  title,
  description,
  icon,
  action,
  className,
}: {
  title: string;
  description?: string;
  icon?: ReactNode;
  action?: ReactNode;
  className?: string;
}) {
  return (
    <div className={cn("flex flex-col items-center justify-center px-6 py-10 text-center", className)}>
      <div className="mb-3 flex size-12 items-center justify-center rounded-full bg-surface-3 text-muted">
        {icon ?? <Inbox className="size-6" />}
      </div>
      <p className="font-semibold text-fg">{title}</p>
      {description && <p className="mt-1 max-w-xs text-sm text-muted">{description}</p>}
      {action && <div className="mt-4">{action}</div>}
    </div>
  );
}

export function ErrorState({
  title = "Veriler yüklenemedi",
  message,
  onRetry,
  className,
}: {
  title?: string;
  message: string;
  onRetry?: () => void;
  className?: string;
}) {
  return (
    <div
      role="alert"
      className={cn(
        "flex flex-col items-center justify-center rounded-xl px-6 py-8 text-center",
        "border border-[color-mix(in_oklab,var(--critical)_30%,transparent)] bg-[color-mix(in_oklab,var(--critical)_6%,transparent)]",
        className,
      )}
    >
      <AlertTriangle className="mb-2 size-6 text-critical" />
      <p className="font-semibold text-fg">{title}</p>
      <p className="mt-1 max-w-sm text-sm text-muted">{message}</p>
      {onRetry && (
        <Button variant="secondary" size="sm" className="mt-4" onClick={onRetry}>
          <RefreshCw className="size-3.5" /> Tekrar dene
        </Button>
      )}
    </div>
  );
}

/** Satır içi uyarı kutusu */
export function Notice({
  tone = "info",
  children,
  className,
}: {
  tone?: "info" | "warning" | "danger" | "success";
  children: ReactNode;
  className?: string;
}) {
  const color = { info: "var(--accent)", warning: "var(--warning)", danger: "var(--critical)", success: "var(--resolved)" }[tone];
  return (
    <div
      className={cn("rounded-lg px-3 py-2.5 text-sm text-fg-2", className)}
      style={{
        background: `color-mix(in oklab, ${color} 9%, transparent)`,
        boxShadow: `inset 3px 0 0 ${color}`,
      }}
    >
      {children}
    </div>
  );
}
