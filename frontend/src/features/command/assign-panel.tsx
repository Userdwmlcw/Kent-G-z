"use client";

import {
  CheckCircle2,
  CloudLightning,
  Hospital,
  History,
  Leaf,
  MapPinned,
  RotateCcw,
  Truck,
  Users,
  Warehouse,
  X,
} from "lucide-react";
import { useState } from "react";
import { AuthImage } from "@/components/auth-image";
import { CategoryIcon } from "@/components/category-icon";
import { Coordinates } from "@/components/coordinates";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { cn } from "@/components/ui/cn";
import { Textarea } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { EmptyState, ErrorState, Notice } from "@/components/ui/states";
import { useToast } from "@/components/ui/toast";
import { errorMessage } from "@/lib/api";
import { formatDateTime, formatKm, formatTry, relativeTime, slaText } from "@/lib/format";
import { DUTY } from "@/lib/issue-style";
import { useAssignTeam, useIssue, useTeamSuggestions } from "@/lib/queries";
import type { IssueDetail, TeamSuggestion } from "@/lib/types";
import { LifecycleBadge, UrgencyBadge } from "./issue-badges";

function PanelSkeleton() {
  return (
    <div className="space-y-4 p-4" role="status" aria-label="Yükleniyor">
      <Skeleton className="h-5 w-2/3" />
      <Skeleton className="h-4 w-1/3" />
      <Skeleton className="h-24 w-full" />
      <div className="grid grid-cols-3 gap-2">
        <Skeleton className="aspect-square" />
        <Skeleton className="aspect-square" />
        <Skeleton className="aspect-square" />
      </div>
      <Skeleton className="h-36 w-full" />
    </div>
  );
}

function Meta({ label, value, tone }: { label: string; value: React.ReactNode; tone?: "danger" }) {
  return (
    <div className="rounded-lg bg-surface-2 px-2.5 py-2">
      <p className="text-[11px] text-muted">{label}</p>
      <p className={cn("mt-0.5 text-sm font-semibold text-fg tabular", tone === "danger" && "text-critical")}>{value}</p>
    </div>
  );
}

function SuggestionCard({ s, checked, onPick }: { s: TeamSuggestion; checked: boolean; onPick: () => void }) {
  return (
    <label
      className={cn(
        "block cursor-pointer rounded-xl border p-3 transition",
        checked ? "border-accent bg-accent-soft" : "border-border bg-surface hover:border-border-strong",
      )}
    >
      <div className="flex items-start gap-3">
        <input type="radio" name="team" className="mt-1 size-4 accent-[var(--accent)]" checked={checked} onChange={onPick} />
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="font-semibold text-fg">{s.team.name}</span>
            {s.recommended && <Badge color="var(--resolved)" solid>Önerilen</Badge>}
          </div>
          <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-muted">
            <span className="inline-flex items-center gap-1" style={{ color: DUTY[s.dutyStatus].cssVar }}>
              {s.source === "FIELD" ? <Truck className="size-3.5" /> : <Warehouse className="size-3.5" />}
              {s.source === "FIELD" ? DUTY[s.dutyStatus].label : "Merkezden çıkış"}
            </span>
            {s.distanceKm !== null && (
              <span className="font-medium text-fg-2 tabular">
                {formatKm(s.distanceKm)} · ~{s.etaMinutes} dk
              </span>
            )}
            <span>· {s.openTaskCount} açık iş</span>
          </div>
          {s.savings && (
            <p className="mt-1.5 inline-flex items-center gap-1 rounded-md bg-[color-mix(in_oklab,var(--resolved)_12%,transparent)] px-2 py-1 text-xs font-medium text-resolved">
              <Leaf className="size-3.5" />
              Merkeze göre {formatKm(s.savings.km)} · {s.savings.minutes} dk · {formatTry(s.savings.costTry)} tasarruf
            </p>
          )}
          {s.location?.ageMinutes !== null && s.location?.ageMinutes !== undefined && s.isInField && (
            <p className="mt-1 text-[11px] text-muted">Konum {s.location.ageMinutes} dk önce güncellendi</p>
          )}
        </div>
      </div>
    </label>
  );
}

function AssignSection({ issue }: { issue: IssueDetail }) {
  const toast = useToast();
  const suggestions = useTeamSuggestions(issue.id, true);
  const assign = useAssignTeam();
  const [teamId, setTeamId] = useState<string | null>(null);
  const [note, setNote] = useState("");

  const recommended = suggestions.data?.suggestions.find((s) => s.recommended)?.team.id ?? null;
  const picked = teamId ?? recommended;

  const submit = () => {
    if (!picked) return;
    assign.mutate(
      { issueId: issue.id, teamId: picked, note, expectedVersion: issue.version },
      {
        onSuccess: (r) => {
          setNote("");
          setTeamId(null);
          toast({
            tone: "success",
            title: `${r.issue.trackingCode} → ${r.issue.assignedTeam?.name ?? "ekip"}`,
            description: `Ekibe koordinatlı iş emri gönderildi · ${r.notifiedCitizenCount} vatandaş bilgilendirildi.`,
          });
        },
        onError: (e) => toast({ tone: "error", title: "Atama yapılamadı", description: errorMessage(e) }),
      },
    );
  };

  return (
    <section className="space-y-3">
      <div className="flex items-center justify-between">
        <h3 className="flex items-center gap-1.5 text-sm font-semibold text-fg">
          <Truck className="size-4 text-accent" /> Ekip Ata
        </h3>
        {suggestions.data && (
          <span className="text-[11px] text-muted">Sahadaki ekipler önce · {suggestions.data.assumptions.avgSpeedKmh} km/sa varsayımı</span>
        )}
      </div>
      {issue.assignedTeam && (
        <Notice tone="info">
          Şu an <strong>{issue.assignedTeam.name}</strong> ekibinde. Başka ekip seçerek yeniden atayabilirsiniz.
        </Notice>
      )}
      {suggestions.isLoading && (
        <div className="space-y-2">
          <Skeleton className="h-20" />
          <Skeleton className="h-20" />
        </div>
      )}
      {suggestions.error && <ErrorState message={errorMessage(suggestions.error)} onRetry={() => void suggestions.refetch()} />}
      {suggestions.data && suggestions.data.suggestions.length === 0 && (
        <EmptyState title="Bu birimde aktif ekip yok" description="Yönetim panelinden ekip tanımlayın." icon={<Users className="size-6" />} />
      )}
      {suggestions.data && suggestions.data.suggestions.length > 0 && (
        <div className="space-y-2" role="radiogroup" aria-label="Ekip seçimi">
          {suggestions.data.suggestions.map((s) => (
            <SuggestionCard key={s.team.id} s={s} checked={picked === s.team.id} onPick={() => setTeamId(s.team.id)} />
          ))}
        </div>
      )}
      <Textarea
        value={note}
        onChange={(e) => setNote(e.target.value)}
        maxLength={500}
        placeholder="Ekibe not (isteğe bağlı) — ör. giriş kapısı arka sokakta"
        className="min-h-16"
        aria-label="Ekibe not"
      />
      <Button className="w-full" size="lg" onClick={submit} loading={assign.isPending} disabled={!picked || issue.assignedTeam?.id === picked}>
        <Truck className="size-4" /> {issue.assignedTeam ? "Yeniden ata" : "Ekip Ata"}
      </Button>
    </section>
  );
}

export function AssignPanel({ issueId, onClose }: { issueId: string; onClose: () => void }) {
  const { data: issue, isLoading, error, refetch } = useIssue(issueId);

  return (
    <div className="flex h-full flex-col">
      <div className="flex items-center justify-between border-b border-border px-4 py-3">
        <p className="text-sm font-semibold text-fg">Arıza ayrıntısı</p>
        <button onClick={onClose} aria-label="Paneli kapat" className="rounded-md p-1 text-muted hover:bg-surface-3 hover:text-fg">
          <X className="size-4" />
        </button>
      </div>
      <div className="scrollbar-thin flex-1 overflow-y-auto">
        {isLoading && <PanelSkeleton />}
        {error && <ErrorState message={errorMessage(error)} onRetry={() => void refetch()} className="m-4" />}
        {issue && (
          <div className="space-y-5 p-4">
            <header>
              <div className="flex items-start gap-3">
                <span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-surface-3 text-fg-2">
                  <CategoryIcon group={issue.category.group} className="size-5" />
                </span>
                <div className="min-w-0">
                  <h2 className="text-base font-semibold leading-snug text-fg">{issue.category.name}</h2>
                  <p className="text-xs text-muted">
                    <span className="font-mono">{issue.trackingCode}</span> · {issue.neighbourhood ?? "—"} · {issue.department.name}
                  </p>
                </div>
              </div>
              <div className="mt-3 flex flex-wrap gap-1.5">
                <UrgencyBadge urgency={issue.urgency} />
                <LifecycleBadge lifecycle={issue.lifecycle} recurrenceIndex={issue.recurrenceIndex} />
                <Badge>{issue.statusLabel}</Badge>
                {issue.nearCriticalFacility && (
                  <Badge color="var(--critical)">
                    <Hospital className="size-3" /> Kritik tesis yakını
                  </Badge>
                )}
                {issue.weatherAlert && (
                  <Badge color="var(--warning)">
                    <CloudLightning className="size-3" /> {issue.weatherAlert.title}
                  </Badge>
                )}
              </div>
            </header>

            <Coordinates point={issue} dms={issue.geo.dms} />

            <div className="grid grid-cols-3 gap-2">
              <Meta label="Bildirim" value={issue.reportCount} />
              <Meta label="Öncelik puanı" value={issue.priorityScore.toFixed(0)} />
              {(() => {
                const sla = issue.urgency === "RESOLVED" ? null : slaText(issue.slaResolveDue);
                return <Meta label="SLA" value={sla?.text ?? "—"} tone={sla?.overdue ? "danger" : undefined} />;
              })()}
            </div>
            <p className="text-xs text-muted">
              İlk bildirim {formatDateTime(issue.firstReportedAt)} · son {relativeTime(issue.lastReportedAt)}
            </p>

            {issue.attachments.length > 0 && (
              <section>
                <h3 className="mb-2 text-sm font-semibold text-fg">Fotoğraflar</h3>
                <div className="grid grid-cols-3 gap-2">
                  {issue.attachments.slice(0, 6).map((a) => (
                    <figure key={a.id} className="relative overflow-hidden rounded-lg">
                      <AuthImage src={a.url} alt={`${a.kind} fotoğrafı`} className="aspect-square w-full" />
                      <figcaption className="absolute bottom-1 left-1 rounded bg-black/60 px-1 text-[10px] font-semibold text-white">
                        {a.kind === "AFTER" ? "Sonrası" : a.kind === "BEFORE" ? "Öncesi" : "Vatandaş"}
                      </figcaption>
                    </figure>
                  ))}
                </div>
              </section>
            )}

            {issue.reports.some((r) => r.description) && (
              <section>
                <h3 className="mb-2 text-sm font-semibold text-fg">Vatandaş açıklamaları</h3>
                <ul className="space-y-2">
                  {issue.reports
                    .filter((r) => r.description)
                    .slice(0, 3)
                    .map((r) => (
                      <li key={r.id} className="rounded-lg bg-surface-2 p-2.5 text-sm text-fg-2">
                        “{r.description}”
                        <span className="mt-1 block text-[11px] text-muted">{relativeTime(r.createdAt)}</span>
                      </li>
                    ))}
                </ul>
              </section>
            )}

            {issue.recurrenceChain.length > 0 && (
              <section className="rounded-xl border border-[color-mix(in_oklab,var(--recurring)_35%,transparent)] bg-[color-mix(in_oklab,var(--recurring)_7%,transparent)] p-3">
                <h3 className="flex items-center gap-1.5 text-sm font-semibold text-recurring">
                  <RotateCcw className="size-4" /> Kronik nokta · {issue.recurrenceChain.length + 1}. kez
                </h3>
                <p className="mt-1 text-xs text-fg-2">
                  Bu noktada aynı sorun daha önce {issue.recurrenceChain.length} kez çözüldü ve tekrar etti. Geçici onarım yerine kalıcı çözüm
                  değerlendirilmeli.
                </p>
                <ol className="mt-2 space-y-1 text-xs">
                  {issue.recurrenceChain.map((c) => (
                    <li key={c.id} className="flex justify-between gap-2 text-fg-2">
                      <span className="font-mono">{c.trackingCode}</span>
                      <span className="text-muted">{c.resolvedAt ? `çözüldü ${formatDateTime(c.resolvedAt)}` : "—"}</span>
                    </li>
                  ))}
                </ol>
              </section>
            )}

            {issue.urgency === "RESOLVED" ? (
              <section className="rounded-xl border border-[color-mix(in_oklab,var(--resolved)_35%,transparent)] bg-[color-mix(in_oklab,var(--resolved)_7%,transparent)] p-3">
                <h3 className="flex items-center gap-1.5 text-sm font-semibold text-resolved">
                  <CheckCircle2 className="size-4" /> Çözüldü {issue.resolvedAt && `· ${formatDateTime(issue.resolvedAt)}`}
                </h3>
                {issue.resolutionNote && <p className="mt-1 text-sm text-fg-2">{issue.resolutionNote}</p>}
                {issue.assignedTeam && <p className="mt-1 text-xs text-muted">Ekip: {issue.assignedTeam.name}</p>}
              </section>
            ) : (
              <AssignSection key={issue.id} issue={issue} />
            )}

            <details className="group rounded-xl border border-border">
              <summary className="flex cursor-pointer list-none items-center gap-1.5 px-3 py-2.5 text-sm font-semibold text-fg">
                <History className="size-4 text-muted" /> İşlem geçmişi ({issue.history.length})
              </summary>
              <ol className="space-y-2 border-t border-border px-3 py-3">
                {issue.history.map((h, i) => (
                  <li key={i} className="flex gap-2 text-xs">
                    <MapPinned className="mt-0.5 size-3.5 shrink-0 text-muted" />
                    <div>
                      <p className="font-medium text-fg">{h.label}</p>
                      <p className="text-muted">
                        {formatDateTime(h.at)}
                        {h.note ? ` · ${h.note}` : ""}
                      </p>
                    </div>
                  </li>
                ))}
              </ol>
            </details>
          </div>
        )}
      </div>
    </div>
  );
}
