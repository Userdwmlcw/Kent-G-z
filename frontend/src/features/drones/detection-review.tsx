"use client";

import { Check, Plane, X } from "lucide-react";
import { useState } from "react";
import { AuthImage } from "@/components/auth-image";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { cn } from "@/components/ui/cn";
import { ListSkeleton } from "@/components/ui/skeleton";
import { Notice } from "@/components/ui/states";
import { useToast } from "@/components/ui/toast";
import { errorMessage } from "@/lib/api";
import { formatDateTime, formatKm } from "@/lib/format";
import { DUTY } from "@/lib/issue-style";
import { useCategories, useConfirmDetection, useDismissDetection, useDispatchRank } from "@/lib/queries";
import type { DroneDetectionItem } from "@/lib/types";

/** Tespit onayı: sistem kategoriye ve konuma göre ekipleri sıralar, önerilen ekip seçili gelir */
export function DetectionReview({ d, canAct, onDone }: { d: DroneDetectionItem; canAct: boolean; onDone: () => void }) {
  const categories = useCategories();
  const categoryId = categories.data?.find((c) => c.code === d.categoryCode)?.id ?? null;
  const rank = useDispatchRank(d.status === "PENDING_REVIEW" ? categoryId : null, { latitude: d.latitude, longitude: d.longitude });
  const [picked, setPicked] = useState<string | null>(null);
  const confirm = useConfirmDetection();
  const dismiss = useDismissDetection();
  const toast = useToast();

  const suggestions = rank.data ?? [];
  const teamId = picked ?? suggestions.find((s) => s.recommended)?.team.id ?? null;

  return (
    <div className="space-y-3">
      {d.imageUrl ? (
        <AuthImage src={d.imageUrl} alt={`${d.typeLabel} hava görüntüsü`} className="aspect-[4/3] w-full rounded-lg" />
      ) : (
        <div className="flex aspect-[4/3] items-center justify-center rounded-lg bg-surface-3 text-muted"><Plane className="size-6" /></div>
      )}
      <div className="flex flex-wrap items-center gap-1.5 text-xs">
        <Badge color="var(--high)" solid>{d.typeLabel}</Badge>
        <Badge>Model güveni %{Math.round(d.confidence * 100)}</Badge>
        {d.altitudeM !== null && <Badge>{d.altitudeM} m irtifa</Badge>}
      </div>
      <p className="text-xs text-muted">
        {d.drone.name} ({d.drone.code}) · {d.mission ?? "görev dışı"} · {formatDateTime(d.detectedAt)}
      </p>
      {d.note && <p className="text-sm text-fg-2">{d.note}</p>}

      {d.status === "CONFIRMED" && d.issue && (
        <Notice tone="success">
          {d.autoConfirmed ? "Yüksek güven nedeniyle otomatik onaylandı" : `${d.reviewedBy ?? "Operatör"} onayladı`} · İş{" "}
          <span className="font-mono">{d.issue.trackingCode}</span>
          {d.issue.assignedTeam && <> · {d.issue.assignedTeam.name}</>}
        </Notice>
      )}
      {d.status === "DISMISSED" && <Notice tone="info">Yanlış alarm olarak kapatıldı{d.reviewedBy ? ` (${d.reviewedBy})` : ""}.</Notice>}

      {d.status === "PENDING_REVIEW" && canAct && (
        <>
          <div>
            <p className="mb-1 text-xs font-semibold text-fg">Yönlendirilecek ekip <span className="font-normal text-muted">(önerilen seçili)</span></p>
            {rank.isLoading || categories.isLoading ? (
              <ListSkeleton rows={2} />
            ) : suggestions.length === 0 ? (
              <p className="text-xs text-muted">Uygun ekip bulunamadı; iş ekip atanmadan açılır.</p>
            ) : (
              <ul className="space-y-1">
                {suggestions.slice(0, 4).map((s) => (
                  <li key={s.team.id}>
                    <label
                      className={cn(
                        "flex cursor-pointer items-center gap-2 rounded-lg border px-2 py-1.5 text-xs",
                        teamId === s.team.id ? "border-accent bg-[color-mix(in_oklab,var(--accent)_8%,transparent)]" : "border-border",
                      )}
                    >
                      <input type="radio" name={`team-${d.id}`} checked={teamId === s.team.id} onChange={() => setPicked(s.team.id)} />
                      <span className="size-2 rounded-full" style={{ background: DUTY[s.dutyStatus].cssVar }} />
                      <span className="min-w-0 flex-1 truncate font-medium text-fg">{s.team.name}</span>
                      {s.recommended && <Badge color="var(--resolved)" solid>Önerilen</Badge>}
                      <span className="text-muted">{formatKm(s.distanceKm)}</span>
                    </label>
                  </li>
                ))}
              </ul>
            )}
          </div>
          <div className="flex gap-2">
            <Button
              variant="success"
              size="sm"
              className="flex-1"
              loading={confirm.isPending}
              onClick={() =>
                confirm.mutate(
                  { id: d.id, assignTeamId: teamId ?? undefined },
                  {
                    onSuccess: (r) => {
                      toast({ tone: "success", title: "Tespit işe dönüştürüldü", description: `${r.report.issue.trackingCode}${r.assignment?.issue.assignedTeam ? ` · ${r.assignment.issue.assignedTeam.name}` : ""}` });
                      onDone();
                    },
                    onError: (e) => toast({ tone: "error", title: "Onaylanamadı", description: errorMessage(e) }),
                  },
                )
              }
            >
              <Check className="size-3.5" /> Onayla ve gönder
            </Button>
            <Button
              variant="secondary"
              size="sm"
              loading={dismiss.isPending}
              onClick={() =>
                dismiss.mutate(
                  { id: d.id, reason: "Operatör incelemesi: yanlış alarm" },
                  {
                    onSuccess: () => {
                      toast({ tone: "info", title: "Tespit yanlış alarm olarak kapatıldı" });
                      onDone();
                    },
                    onError: (e) => toast({ tone: "error", title: "İşlem başarısız", description: errorMessage(e) }),
                  },
                )
              }
            >
              <X className="size-3.5" /> Yanlış alarm
            </Button>
          </div>
        </>
      )}
    </div>
  );
}
