import { Link } from "react-router";
import { cn } from "./ui/cn";

/** KentGöz logosu: şehir silüeti üzerinde konum gözü */
export function Brand({ subtitle, className }: { subtitle?: string; className?: string }) {
  return (
    <Link to="/" className={cn("flex items-center gap-2.5", className)}>
      <svg viewBox="0 0 32 32" className="size-8 shrink-0" aria-hidden>
        <rect width="32" height="32" rx="8" fill="var(--accent)" />
        <path d="M6 24V15h3v-3h3v12M14 24V9h4v15M20 24v-8h3v-2h3v10" fill="none" stroke="#fff" strokeWidth="1.6" strokeLinejoin="round" opacity=".55" />
        <circle cx="16" cy="14" r="5.2" fill="#fff" />
        <circle cx="16" cy="14" r="2.3" fill="var(--accent)" />
      </svg>
      <span className="leading-tight">
        <span className="block text-[15px] font-bold tracking-tight text-fg">KentGöz</span>
        {subtitle && <span className="block text-[11px] font-medium text-muted">{subtitle}</span>}
      </span>
    </Link>
  );
}
