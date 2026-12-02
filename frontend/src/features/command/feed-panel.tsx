"use client";

import { AlertOctagon, Clock, Search, Snowflake, Sparkles, Users, Video, X } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { memo } from "react";
import { CategoryIcon } from "@/components/category-icon";
import { cn } from "@/components/ui/cn";
import { ListSkeleton } from "@/components/ui/skeleton";
import { EmptyState, ErrorState } from "@/components/ui/states";
import { relativeTime } from "@/lib/format";
import { GROUP_LABEL, LIFECYCLE, URGENCY, URGENCY_LEVEL, urgencyLevelOf } from "@/lib/issue-style";
import type { CategoryGroup, IssueLifecycle, IssueListItem, IssueUrgency } from "@/lib/types";
import { activeFilterCount, DEFAULT_FILTERS, toggle, type FeedFilters } from "./filters";
import { LifecycleBadge, MobilityBadge, UrgencyBadge } from "./issue-badges";

const URGENCY_ORDER: IssueUrgency[] = ["CRITICAL", "HIGH", "NORMAL", "RESOLVED"];
const LIFECYCLE_ORDER: IssueLifecycle[] = ["FIRST_TIME", "RECURRING", "RESOLVED"];
const GROUPS: CategoryGroup[] = ["ROAD", "WASTE", "INFRASTRUCTURE", "LIGHTING", "PARKS", "WEATHER"];

function Chip({
  active,
  color,
  count,
  onClick,
  children,
}: {
  active: boolean;
  color?: string;
  count?: number;
  onClick: () => void;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      aria-pressed={active}
      onClick={onClick}
      className={cn(
        "inline-flex h-7 items-center gap-1.5 rounded-full border px-2.5 text-xs font-medium transition",
        active ? "border-transparent text-white" : "border-border bg-surface text-fg-2 hover:bg-surface-3",
      )}
      style={active ? { background: color ?? "var(--accent)" } : undefined}
    >
      {color && !active && <span className="size-2 rounded-full" style={{ background: color }} />}
      {children}
      {count !== undefined && <span className={cn("tabular", active ? "opacity-90" : "text-muted")}>{count}</span>}
    </button>
  );
}

export function FeedFiltersBar({
  filters,
  onChange,
  counts,
}: {
  filters: FeedFilters;
  onChange: (f: FeedFilters) => void;
  counts: {
    urgency: Partial<Record<IssueUrgency, number>>;
    lifecycle: Partial<Record<IssueLifecycle, number>>;
    slaBreached: number;
    winter: number;
    staff: number;
  };
}) {
  const active = activeFilterCount(filters);
  return (
    <div className="space-y-3 border-b border-border p-3">
      <div className="relative">
        <Search className="pointer-events-none absolute left-2.5 top-1/2 size-4 -translate-y-1/2 text-muted" />
        <input
          value={filters.query}
          onChange={(e) => onChange({ ...filters, query: e.target.value })}
          placeholder="Takip kodu, başlık veya mahalle ara"
          aria-label="Bildirimlerde ara"
          className="h-9 w-full rounded-lg border border-border bg-surface-2 pl-8 pr-3 text-sm text-fg placeholder:text-muted focus:border-accent focus:outline-none"
        />
      </div>
      <div>
        <p className="mb-1.5 text-[11px] font-semibold uppercase tracking-wide text-muted">Aciliyet</p>
        <div className="flex flex-wrap gap-1.5">
          {URGENCY_ORDER.map((u) => (
            <Chip
              key={u}
              active={filters.urgencies.includes(u)}
              color={URGENCY[u].cssVar}
              count={counts.urgency[u] ?? 0}
              onClick={() => onChange({ ...filters, urgencies: toggle(filters.urgencies, u) })}
            >
              {URGENCY[u].label}
            </Chip>
          ))}
        </div>
      </div>
      <div>
        <p className="mb-1.5 text-[11px] font-semibold uppercase tracking-wide text-muted">Durum</p>
        <div className="flex flex-wrap gap-1.5">
          {LIFECYCLE_ORDER.map((l) => (
            <Chip
              key={l}
              active={filters.lifecycles.includes(l)}
              color={LIFECYCLE[l].cssVar}
              count={counts.lifecycle[l] ?? 0}
              onClick={() => onChange({ ...filters, lifecycles: toggle(filters.lifecycles, l) })}
            >
              {LIFECYCLE[l].short}
            </Chip>
          ))}
          <Chip
            active={filters.onlySlaBreached}
            color="var(--warning)"
            count={counts.slaBreached}
            onClick={() => onChange({ ...filters, onlySlaBreached: !filters.onlySlaBreached })}
          >
            SLA aşımı
          </Chip>
        </div>
      </div>
      <div>
        <p className="mb-1.5 text-[11px] font-semibold uppercase tracking-wide text-muted">Kategori</p>
        <div className="flex flex-wrap gap-1.5">
          <Chip
            active={filters.winterOnly}
            color="#2563eb"
            count={counts.winter}
            onClick={() => onChange({ ...filters, winterOnly: !filters.winterOnly })}
          >
            <Snowflake className="size-3.5" /> Kış operasyonu
          </Chip>
          <Chip
            active={filters.staffOnly}
            color="var(--accent)"
            count={counts.staff}
            onClick={() => onChange({ ...filters, staffOnly: !filters.staffOnly })}
          >
            <Video className="size-3.5" /> Kamera / merkez
          </Chip>
          {GROUPS.map((g) => (
            <Chip key={g} active={filters.groups.includes(g)} onClick={() => onChange({ ...filters, groups: toggle(filters.groups, g) })}>
              <CategoryIcon group={g} className="size-3.5" />
              {GROUP_LABEL[g]}
            </Chip>
          ))}
        </div>
      </div>
      {active > 0 && (
        <button
          type="button"
          onClick={() => onChange(DEFAULT_FILTERS)}
          className="inline-flex items-center gap-1 text-xs font-medium text-accent hover:underline"
        >
          <X className="size-3.5" /> Filtreleri temizle ({active})
        </button>
      )}
    </div>
  );
}

const FeedRow = memo(function FeedRow({
  issue,
  selected,
  isNew,
  onSelect,
}: {
  issue: IssueListItem;
  selected: boolean;
  isNew: boolean;
  onSelect: (id: string) => void;
}) {
  return (
    <li>
      <button
        type="button"
        onClick={() => onSelect(issue.id)}
        aria-current={selected || undefined}
        className={cn(
          "flex w-full gap-3 border-b border-border px-3 py-2.5 text-left transition hover:bg-surface-2",
          selected && "bg-accent-soft hover:bg-accent-soft",
          isNew && "kg-flash",
        )}
        style={selected ? { boxShadow: "inset 3px 0 0 var(--accent)" } : undefined}
      >
        <span
          className="relative mt-0.5 flex size-9 shrink-0 items-center justify-center rounded-full text-white"
          style={{
            background: LIFECYCLE[issue.lifecycle].color,
            boxShadow:
              issue.urgency === "CRITICAL" || issue.urgency === "HIGH" ? `0 0 0 2.5px ${URGENCY[issue.urgency].color}` : undefined,
          }}
        >
          <CategoryIcon group={issue.category.group} className="size-4" />
        </span>
        <span className="min-w-0 flex-1">
          <span className="flex items-center gap-2">
            <span className="truncate text-sm font-semibold text-fg">{issue.category.name}</span>
            {isNew && <span className="rounded bg-accent px-1 text-[10px] font-bold text-accent-fg">YENİ</span>}
          </span>
          <span className="mt-0.5 flex items-center gap-1.5 text-xs text-muted">
            <span className="shrink-0 whitespace-nowrap font-mono">{issue.trackingCode}</span>
            <span>·</span>
            <span className="min-w-0 truncate">{issue.neighbourhood ?? "Mahalle yok"}</span>
          </span>
          <span className="mt-1.5 flex flex-wrap items-center gap-1.5">
            <UrgencyBadge urgency={issue.urgency} />
            {issue.lifecycle !== "RESOLVED" && <LifecycleBadge lifecycle={issue.lifecycle} />}
            {issue.mobilityImpact && issue.urgency !== "RESOLVED" && <MobilityBadge impact={issue.mobilityImpact} short />}
            {issue.urgencyScore !== null && issue.urgency !== "RESOLVED" && issue.urgencyScore >= 7 && (
              <Badge color={URGENCY_LEVEL[urgencyLevelOf(issue.urgencyScore)].cssVar} title="Akıllı sınıflandırma aciliyeti">
                <Sparkles className="size-3" /> {issue.urgencyScore}/10
              </Badge>
            )}
            {issue.originChannel === "CAMERA" && (
              <span className="inline-flex items-center text-accent" title="Kamera izleme merkezinden raporlandı">
                <Video className="size-3.5" />
              </span>
            )}
            {issue.reportCount > 1 && (
              <span className="inline-flex items-center gap-0.5 text-[11px] font-medium text-fg-2" title="Birleştirilen bildirim sayısı">
                <Users className="size-3" /> {issue.reportCount}
              </span>
            )}
            {issue.slaBreached && issue.urgency !== "RESOLVED" && (
              <span className="inline-flex items-center gap-0.5 text-[11px] font-semibold text-warning">
                <AlertOctagon className="size-3" /> SLA
              </span>
            )}
          </span>
        </span>
        <span className="flex shrink-0 flex-col items-end gap-1 text-[11px] text-muted">
          <span className="inline-flex items-center gap-1">
            <Clock className="size-3" />
            {relativeTime(issue.lastReportedAt)}
          </span>
          {issue.assignedTeam && <span className="max-w-24 truncate">{issue.assignedTeam.name}</span>}
        </span>
      </button>
    </li>
  );
});

export function LiveFeed({
  items,
  isLoading,
  error,
  onRetry,
  selectedId,
  newIds,
  onSelect,
  hasFilters,
}: {
  items: IssueListItem[];
  isLoading: boolean;
  error: string | null;
  onRetry: () => void;
  selectedId: string | null;
  newIds: Set<string>;
  onSelect: (id: string) => void;
  hasFilters: boolean;
}) {
  if (isLoading) return <ListSkeleton rows={7} className="p-3" />;
  if (error) return <ErrorState message={error} onRetry={onRetry} className="m-3" />;
  if (items.length === 0) {
    return (
      <EmptyState
        title={hasFilters ? "Filtreye uyan kayıt yok" : "Açık bildirim yok"}
        description={hasFilters ? "Filtreleri gevşetmeyi deneyin." : "Yeni bildirimler geldiğinde burada görünecek."}
      />
    );
  }
  return (
    <ul aria-label="Canlı bildirim akışı">
      {items.map((issue) => (
        <FeedRow key={issue.id} issue={issue} selected={issue.id === selectedId} isNew={newIds.has(issue.id)} onSelect={onSelect} />
      ))}
    </ul>
  );
}

/** Aciliyete göre sıralama: kritik → yüksek → normal → çözüldü; eşitlikte en yeni üstte */
export function sortForFeed(items: IssueListItem[]): IssueListItem[] {
  return [...items].sort(
    (a, b) =>
      URGENCY[a.urgency].rank - URGENCY[b.urgency].rank ||
      (b.urgencyScore ?? 0) - (a.urgencyScore ?? 0) ||
      new Date(b.lastReportedAt).getTime() - new Date(a.lastReportedAt).getTime(),
  );
}
