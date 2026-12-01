"use client";

import { CheckCircle2, ChevronDown, Clock, MapPin, Navigation, Play, Users } from "lucide-react";
import { AuthImage } from "@/components/auth-image";
import { CategoryIcon } from "@/components/category-icon";
import { Coordinates } from "@/components/coordinates";
import { Button } from "@/components/ui/button";
import { cn } from "@/components/ui/cn";
import { useToast } from "@/components/ui/toast";
import { errorMessage } from "@/lib/api";
import { formatKm, slaText } from "@/lib/format";
import { URGENCY } from "@/lib/issue-style";
import { useStartTask } from "@/lib/queries";
import type { FieldTask } from "@/lib/types";
import { LifecycleBadge, MobilityBadge, OriginBadge, UrgencyBadge } from "../command/issue-badges";

export function TaskCard({
  task,
  distanceKm,
  selected,
  onResolve,
}: {
  task: FieldTask;
  distanceKm: number | null;
  selected?: boolean;
  onResolve: (task: FieldTask) => void;
}) {
  const toast = useToast();
  const start = useStartTask();
  const sla = slaText(task.slaResolveDue);
  const canStart = task.status === "ASSIGNED" || task.status === "ON_HOLD";

  return (
    <article
      className={cn("overflow-hidden rounded-2xl border bg-surface shadow-sm", selected ? "border-accent" : "border-border")}
      style={{ boxShadow: `inset 4px 0 0 ${URGENCY[task.urgency].color}` }}
    >
      <div className="p-4 pl-5">
        <div className="flex items-start gap-3">
          <span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-surface-3 text-fg-2">
            <CategoryIcon group={task.category.group} className="size-5" />
          </span>
          <div className="min-w-0 flex-1">
            <h3 className="font-semibold leading-snug text-fg">{task.category.nameTr}</h3>
            <p className="mt-0.5 text-xs text-muted">
              <span className="font-mono">{task.trackingCode}</span>
              {task.status === "IN_PROGRESS" && <span className="ml-1.5 font-semibold text-high">· Çalışılıyor</span>}
            </p>
          </div>
          {distanceKm !== null && (
            <span className="shrink-0 rounded-lg bg-surface-3 px-2 py-1 text-sm font-bold text-fg tabular">{formatKm(distanceKm)}</span>
          )}
        </div>

        <div className="mt-3 flex flex-wrap gap-1.5">
          <UrgencyBadge urgency={task.urgency} />
          <LifecycleBadge lifecycle={task.lifecycle} recurrenceIndex={task.recurrenceIndex} />
          {task.mobilityImpact && <MobilityBadge impact={task.mobilityImpact} />}
          <OriginBadge channel={task.originChannel} />
          {task.reportCount > 1 && (
            <span className="inline-flex items-center gap-1 text-xs text-fg-2">
              <Users className="size-3.5" /> {task.reportCount} bildirim
            </span>
          )}
        </div>

        <div className="mt-3 space-y-1 text-sm text-fg-2">
          <p className="flex items-center gap-1.5">
            <MapPin className="size-4 shrink-0 text-muted" />
            <span className="truncate">{task.addressText ?? task.neighbourhood?.name ?? "Adres bilgisi yok"}</span>
          </p>
          {sla && (
            <p className={cn("flex items-center gap-1.5", sla.overdue && "font-semibold text-critical")}>
              <Clock className="size-4 shrink-0" /> SLA: {sla.text}
            </p>
          )}
        </div>

        {task.description && <p className="mt-3 rounded-lg bg-surface-2 p-2.5 text-sm text-fg-2">“{task.description}”</p>}

        {task.photoUrls.length > 0 && (
          <div className="mt-3 flex gap-2">
            {task.photoUrls.map((url) => (
              <AuthImage key={url} src={url} alt="Vatandaş fotoğrafı" className="size-16 rounded-lg" />
            ))}
          </div>
        )}

        <details className="group mt-3">
          <summary className="flex cursor-pointer list-none items-center gap-1 text-xs font-medium text-accent">
            Koordinat ve konum paylaşımı <ChevronDown className="size-3.5 transition group-open:rotate-180" />
          </summary>
          <Coordinates point={task} dms={task.geo.dms} compact className="mt-2" />
        </details>
      </div>

      <div className="grid grid-cols-2 gap-2 border-t border-border bg-surface-2 p-3">
        <a
          href={task.geo.directionsUrl}
          target="_blank"
          rel="noreferrer"
          className="inline-flex h-12 items-center justify-center gap-2 rounded-xl border border-border bg-surface text-sm font-semibold text-fg"
        >
          <Navigation className="size-4 text-accent" /> Yol tarifi
        </a>
        {canStart ? (
          <Button
            size="lg"
            className="h-12 rounded-xl"
            loading={start.isPending}
            onClick={() =>
              start.mutate(task, {
                onSuccess: () => toast({ tone: "success", title: "İşe başlandı", description: "Vatandaşa 'ekip sahada' bildirimi gitti." }),
                onError: (e) => toast({ tone: "error", title: "Başlatılamadı", description: errorMessage(e) }),
              })
            }
          >
            <Play className="size-4" /> Başla
          </Button>
        ) : (
          <Button variant="success" size="lg" className="h-12 rounded-xl" onClick={() => onResolve(task)}>
            <CheckCircle2 className="size-5" /> Tamamlandı
          </Button>
        )}
      </div>
      {canStart && (
        <button
          type="button"
          onClick={() => onResolve(task)}
          className="w-full border-t border-border py-2.5 text-sm font-medium text-resolved hover:bg-surface-2"
        >
          Doğrudan “Onarım Tamamlandı” bildir
        </button>
      )}
    </article>
  );
}
