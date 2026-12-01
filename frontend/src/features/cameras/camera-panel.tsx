"use client";

import { ClipboardPlus, Eye, History, MapPinned, X } from "lucide-react";
import { useRef, useState } from "react";
import { CameraFeed, type CameraFeedHandle } from "@/components/camera-feed";
import { Coordinates } from "@/components/coordinates";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { cn } from "@/components/ui/cn";
import { Skeleton } from "@/components/ui/skeleton";
import { EmptyState, ErrorState } from "@/components/ui/states";
import { useToast } from "@/components/ui/toast";
import { errorMessage } from "@/lib/api";
import { formatTime, relativeTime } from "@/lib/format";
import { CAMERA_CONDITION, CAMERA_CONDITION_ORDER } from "@/lib/issue-style";
import { useAddObservation, useCamera } from "@/lib/queries";
import type { CameraCondition } from "@/lib/types";
import { LifecycleBadge, UrgencyBadge } from "../command/issue-badges";
import { CameraReportForm } from "./camera-report-form";

export function CameraPanel({ cameraId, canAct, onClose }: { cameraId: string; canAct: boolean; onClose: () => void }) {
  const toast = useToast();
  const { data: camera, isLoading, error, refetch } = useCamera(cameraId);
  const observe = useAddObservation();
  const feedRef = useRef<CameraFeedHandle>(null);
  const [condition, setCondition] = useState<CameraCondition | null>(null);
  const [reporting, setReporting] = useState(false);

  const current = condition ?? camera?.lastCondition ?? "CLEAR";

  const saveObservation = (c: CameraCondition) => {
    setCondition(c);
    observe.mutate(
      { cameraId, condition: c },
      {
        onSuccess: () => toast({ tone: "info", title: "Gözlem kaydedildi", description: `${camera?.code}: ${CAMERA_CONDITION[c].label}` }),
        onError: (e) => toast({ tone: "error", title: "Gözlem kaydedilemedi", description: errorMessage(e) }),
      },
    );
  };

  return (
    <div className="flex h-full flex-col">
      <div className="flex items-center justify-between border-b border-border px-4 py-3">
        <p className="text-sm font-semibold text-fg">Kamera ayrıntısı</p>
        <button onClick={onClose} aria-label="Paneli kapat" className="rounded-md p-1 text-muted hover:bg-surface-3 hover:text-fg">
          <X className="size-4" />
        </button>
      </div>
      <div className="scrollbar-thin flex-1 overflow-y-auto">
        {isLoading && (
          <div className="space-y-3 p-4">
            <Skeleton className="aspect-video w-full" />
            <Skeleton className="h-5 w-2/3" />
            <Skeleton className="h-24 w-full" />
          </div>
        )}
        {error && <ErrorState message={errorMessage(error)} onRetry={() => void refetch()} className="m-4" />}
        {camera && (
          <div className="space-y-5 p-4">
            <CameraFeed ref={feedRef} camera={camera} className="rounded-xl" />
            <header>
              <p className="font-mono text-xs text-muted">{camera.code}</p>
              <h2 className="text-base font-semibold text-fg">{camera.name}</h2>
              <p className="text-xs text-muted">
                {camera.neighbourhood ?? "—"} · {camera.department?.name ?? "—"}
              </p>
            </header>

            {/* Gözlem: personel kameraya bakıp durumu tek dokunuşla kaydeder */}
            <section>
              <h3 className="mb-2 flex items-center gap-1.5 text-sm font-semibold text-fg">
                <Eye className="size-4 text-accent" /> Anlık gözlem
              </h3>
              <div className="flex flex-wrap gap-1.5">
                {CAMERA_CONDITION_ORDER.map((c) => (
                  <button
                    key={c}
                    type="button"
                    disabled={!canAct || observe.isPending}
                    aria-pressed={current === c}
                    onClick={() => saveObservation(c)}
                    className={cn(
                      "inline-flex h-7 items-center gap-1.5 rounded-full border px-2.5 text-xs font-medium transition disabled:cursor-not-allowed",
                      current === c ? "border-transparent text-white" : "border-border bg-surface text-fg-2 hover:bg-surface-3",
                    )}
                    style={current === c ? { background: CAMERA_CONDITION[c].color } : undefined}
                  >
                    {current !== c && <span className="size-2 rounded-full" style={{ background: CAMERA_CONDITION[c].color }} />}
                    {CAMERA_CONDITION[c].label}
                  </button>
                ))}
              </div>
              {!canAct && <p className="mt-1.5 text-[11px] text-muted">Analist rolü yalnızca izleyebilir.</p>}
            </section>

            {canAct && !reporting && (
              <Button className="w-full" size="lg" onClick={() => setReporting(true)}>
                <ClipboardPlus className="size-4" /> Sorun raporla ve ekibe gönder
              </Button>
            )}
            {canAct && reporting && (
              <section className="rounded-xl border border-accent bg-accent-soft/40 p-3">
                <div className="mb-3 flex items-center justify-between">
                  <h3 className="text-sm font-semibold text-fg">Merkez raporu</h3>
                  <button type="button" className="text-xs font-medium text-muted hover:text-fg" onClick={() => setReporting(false)}>
                    Vazgeç
                  </button>
                </div>
                <CameraReportForm
                  camera={camera}
                  feedRef={feedRef}
                  condition={current}
                  onDone={() => {
                    setReporting(false);
                    void refetch();
                  }}
                />
              </section>
            )}

            <Coordinates point={camera} dms={camera.geo.dms} />

            <section>
              <h3 className="mb-2 flex items-center gap-1.5 text-sm font-semibold text-fg">
                <MapPinned className="size-4 text-muted" /> Görüş alanındaki açık işler ({camera.nearbyIssues.length})
              </h3>
              {camera.nearbyIssues.length === 0 ? (
                <p className="text-sm text-muted">Kameranın yakınında (300 m) açık iş yok.</p>
              ) : (
                <ul className="space-y-1.5">
                  {camera.nearbyIssues.map((i) => (
                    <li key={i.id} className="rounded-lg bg-surface-2 px-3 py-2">
                      <div className="flex items-center justify-between gap-2">
                        <span className="truncate text-sm font-medium text-fg">{i.title}</span>
                        <span className="shrink-0 text-[11px] text-muted tabular">{i.distanceM} m</span>
                      </div>
                      <div className="mt-1 flex items-center gap-1.5">
                        <span className="font-mono text-[11px] text-muted">{i.trackingCode}</span>
                        <UrgencyBadge urgency={i.urgency} />
                        <LifecycleBadge lifecycle={i.lifecycle} />
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </section>

            <section>
              <h3 className="mb-2 flex items-center gap-1.5 text-sm font-semibold text-fg">
                <History className="size-4 text-muted" /> Durum değişimi
              </h3>
              {camera.observations.length === 0 ? (
                <EmptyState title="Henüz gözlem yok" className="py-4" />
              ) : (
                <ol className="space-y-2">
                  {camera.observations.map((o) => (
                    <li key={o.id} className="flex gap-2 text-xs">
                      <span className="mt-1 size-2.5 shrink-0 rounded-full" style={{ background: CAMERA_CONDITION[o.condition].color }} />
                      <div className="min-w-0">
                        <p className="font-medium text-fg">
                          {CAMERA_CONDITION[o.condition].label}
                          {o.issueId && <Badge className="ml-1.5">raporlandı</Badge>}
                        </p>
                        <p className="text-muted">
                          {formatTime(o.at)} · {relativeTime(o.at)} · {o.observer}
                        </p>
                        {o.note && <p className="mt-0.5 text-fg-2">{o.note}</p>}
                      </div>
                    </li>
                  ))}
                </ol>
              )}
            </section>
          </div>
        )}
      </div>
    </div>
  );
}
