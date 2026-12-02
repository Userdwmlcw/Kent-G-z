"use client";

import { Check, Copy, Merge, Sparkles } from "lucide-react";
import { useState } from "react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { ErrorState } from "@/components/ui/states";
import { useToast } from "@/components/ui/toast";
import { UrgencyMeter } from "@/components/urgency-meter";
import { errorMessage } from "@/lib/api";
import { useDuplicateSuspects, useMergeIssue } from "@/lib/queries";
import type { IssueDetail } from "@/lib/types";

/**
 * Akıllı değerlendirme: bildirim metinlerinden hesaplanan 1–10 aciliyet ve gerekçeleri,
 * mükerrer şüphelileri ve operatör onaylı birleştirme.
 */
export function SmartAssessment({ issue, canMerge, onMerged }: { issue: IssueDetail; canMerge: boolean; onMerged: (targetId: string) => void }) {
  const toast = useToast();
  const open = issue.urgency !== "RESOLVED";
  const duplicates = useDuplicateSuspects(issue.id, open);
  const merge = useMergeIssue();
  const [confirming, setConfirming] = useState<string | null>(null);

  // Tüm bildirimlerdeki gerekçeler: aynı etiket bir kez, en yüksek puanla
  const signals = new Map<string, number>();
  for (const r of issue.reports) {
    for (const s of r.aiSignals ?? []) signals.set(s.label, Math.max(signals.get(s.label) ?? -10, s.points));
  }
  const suspects = (duplicates.data ?? []).filter((d) => d.score >= 0.45);

  const doMerge = (targetId: string, targetCode: string) =>
    merge.mutate(
      { sourceId: issue.id, targetId },
      {
        onSuccess: (r) => {
          toast({
            tone: "success",
            title: `${r.source.trackingCode} → ${targetCode} birleştirildi`,
            description: `${r.movedReports} bildirim taşındı · ${r.notifiedCitizenCount} vatandaşa yeni takip kodu bildirildi.`,
          });
          onMerged(targetId);
        },
        onError: (e) => toast({ tone: "error", title: "Birleştirilemedi", description: errorMessage(e) }),
      },
    );

  return (
    <section className="space-y-3 rounded-xl border border-border p-3">
      <h3 className="flex items-center gap-1.5 text-sm font-semibold text-fg">
        <Sparkles className="size-4 text-accent" /> Akıllı değerlendirme
      </h3>
      {issue.urgencyScore !== null ? (
        <UrgencyMeter score={issue.urgencyScore} />
      ) : (
        <p className="text-xs text-muted">Bu kayıt için metin analizi yok.</p>
      )}
      {signals.size > 0 && (
        <div className="flex flex-wrap gap-1">
          {[...signals.entries()]
            .sort((a, b) => b[1] - a[1])
            .map(([label, points]) => (
              <Badge key={label} color={points < 0 ? "var(--muted)" : "var(--high)"}>
                {points > 0 ? "+" : ""}
                {points} {label}
              </Badge>
            ))}
        </div>
      )}

      {open && (
        <div>
          <p className="mb-1.5 flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-muted">
            <Copy className="size-3.5" /> Mükerrer şüphesi
          </p>
          {duplicates.isLoading && <Skeleton className="h-12" />}
          {duplicates.error && <ErrorState message={errorMessage(duplicates.error)} onRetry={() => void duplicates.refetch()} />}
          {duplicates.data && suspects.length === 0 && <p className="text-xs text-muted">Yakında benzer açık kayıt bulunmadı.</p>}
          <ul className="space-y-1.5">
            {suspects.map((d) => (
              <li key={d.issueId} className="rounded-lg bg-surface-2 p-2.5">
                <div className="flex items-start gap-2">
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-medium text-fg">{d.title}</p>
                    <p className="text-[11px] text-muted">
                      <span className="font-mono">{d.trackingCode}</span> · {d.reasons.join(" · ")}
                    </p>
                  </div>
                  <Badge color={d.likely ? "var(--warning)" : "var(--muted)"}>%{Math.round(d.score * 100)}</Badge>
                </div>
                {canMerge &&
                  (confirming === d.issueId ? (
                    <div className="mt-2 flex items-center gap-2">
                      <p className="flex-1 text-[11px] text-fg-2">
                        Bu kayıt <strong>{d.trackingCode}</strong> içine taşınacak ve “Mükerrer” olarak kapanacak.
                      </p>
                      <Button size="sm" variant="secondary" onClick={() => setConfirming(null)}>
                        Vazgeç
                      </Button>
                      <Button size="sm" loading={merge.isPending} onClick={() => doMerge(d.issueId, d.trackingCode)}>
                        <Check className="size-3.5" /> Onayla
                      </Button>
                    </div>
                  ) : (
                    <Button size="sm" variant="ghost" className="mt-1 px-0 text-accent" onClick={() => setConfirming(d.issueId)}>
                      <Merge className="size-3.5" /> Bu kayıtla birleştir
                    </Button>
                  ))}
              </li>
            ))}
          </ul>
        </div>
      )}
    </section>
  );
}
