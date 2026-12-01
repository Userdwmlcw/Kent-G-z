"use client";

import { ChevronRight, FileText } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { ListSkeleton } from "@/components/ui/skeleton";
import { EmptyState, ErrorState } from "@/components/ui/states";
import { errorMessage } from "@/lib/api";
import { useSession } from "@/lib/auth";
import { relativeTime } from "@/lib/format";
import { useMyReports } from "@/lib/queries";
import type { IssueStatus } from "@/lib/types";
import { InlineAuth } from "./inline-auth";

const STATUS_COLOR: Partial<Record<IssueStatus, string>> = {
  RESOLVED: "var(--resolved)",
  CLOSED: "var(--resolved)",
  REJECTED: "var(--muted)",
  IN_PROGRESS: "var(--high)",
  ASSIGNED: "var(--accent)",
};
const STATUS_LABEL: Record<IssueStatus, string> = {
  NEW: "Alındı",
  VERIFIED: "Doğrulandı",
  ASSIGNED: "Ekibe atandı",
  IN_PROGRESS: "Çalışılıyor",
  ON_HOLD: "Beklemede",
  RESOLVED: "Çözüldü",
  CLOSED: "Kapatıldı",
  REJECTED: "Reddedildi",
  DUPLICATE: "Mükerrer",
  REOPENED: "Yeniden açıldı",
};

export function MyReports({ onOpen, onNew }: { onOpen: (code: string) => void; onNew: () => void }) {
  const { session } = useSession();
  const query = useMyReports(session !== null);

  if (!session) return <InlineAuth />;
  if (query.isLoading) return <ListSkeleton rows={4} />;
  if (query.error) return <ErrorState message={errorMessage(query.error)} onRetry={() => void query.refetch()} />;
  if (!query.data || query.data.length === 0) {
    return (
      <EmptyState
        title="Henüz bildiriminiz yok"
        description="Gördüğünüz bir sorunu bildirerek kentinizin bakımına katkı sağlayın."
        icon={<FileText className="size-6" />}
        action={<Button onClick={onNew}>Sorun bildir</Button>}
      />
    );
  }
  return (
    <ul className="space-y-2">
      {query.data.map((r) => (
        <li key={r.id}>
          <button
            type="button"
            onClick={() => onOpen(r.issue.trackingCode)}
            className="flex w-full items-center gap-3 rounded-xl border border-border bg-surface p-3 text-left hover:border-accent"
          >
            <div className="min-w-0 flex-1">
              <p className="truncate text-sm font-semibold text-fg">{r.issue.category.nameTr}</p>
              <p className="mt-0.5 text-xs text-muted">
                <span className="font-mono">{r.issue.trackingCode}</span> · {relativeTime(r.createdAt)}
                {r.wasMerged && " · mevcut kayda eklendi"}
              </p>
            </div>
            <Badge color={STATUS_COLOR[r.issue.status] ?? "var(--muted)"}>{STATUS_LABEL[r.issue.status]}</Badge>
            <ChevronRight className="size-4 text-muted" />
          </button>
        </li>
      ))}
    </ul>
  );
}
