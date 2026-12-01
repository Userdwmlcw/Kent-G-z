"use client";

import { Building2, CheckCircle2, Circle, MapPin, Search, Users } from "lucide-react";
import { useState, type FormEvent } from "react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { cn } from "@/components/ui/cn";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { EmptyState, ErrorState } from "@/components/ui/states";
import { ApiError, errorMessage } from "@/lib/api";
import { formatDateTime } from "@/lib/format";
import { googleMapsUrl } from "@/lib/geo";
import { LIFECYCLE } from "@/lib/issue-style";
import { useTrack } from "@/lib/queries";
import type { IssueStatus, TrackResult } from "@/lib/types";

/** Vatandaşa gösterilen standart süreç adımları */
const STEPS: Array<{ label: string; statuses: IssueStatus[] }> = [
  { label: "Bildirim alındı", statuses: ["NEW"] },
  { label: "Belediye doğruladı", statuses: ["VERIFIED"] },
  { label: "Ekibe atandı", statuses: ["ASSIGNED"] },
  { label: "Ekip çalışıyor", statuses: ["IN_PROGRESS"] },
  { label: "Çözüldü", statuses: ["RESOLVED", "CLOSED"] },
];

const CODE_PATTERN = /^KG-\d{2}-[2-9A-Z]{8}$/;

function Timeline({ data }: { data: TrackResult }) {
  const reached = (s: IssueStatus[]) => data.timeline.find((t) => s.includes(t.status));
  return (
    <ol className="relative space-y-4 pl-1">
      {STEPS.map((step, i) => {
        const hit = reached(step.statuses);
        const last = i === STEPS.length - 1;
        return (
          <li key={step.label} className="relative flex gap-3">
            {!last && (
              <span
                className={cn("absolute left-[11px] top-6 h-[calc(100%-4px)] w-0.5", hit ? "bg-resolved" : "bg-border")}
                aria-hidden
              />
            )}
            {hit ? <CheckCircle2 className="relative size-6 shrink-0 text-resolved" /> : <Circle className="relative size-6 shrink-0 text-border-strong" />}
            <div>
              <p className={cn("text-sm font-medium", hit ? "text-fg" : "text-muted")}>{step.label}</p>
              {hit && <p className="text-xs text-muted">{formatDateTime(hit.at)}</p>}
            </div>
          </li>
        );
      })}
    </ol>
  );
}

export function TrackPanel({ initialCode }: { initialCode: string | null }) {
  const [input, setInput] = useState(initialCode ?? "");
  const [code, setCode] = useState<string | null>(initialCode);
  const [formatError, setFormatError] = useState<string | null>(null);
  const query = useTrack(code);

  const submit = (e: FormEvent) => {
    e.preventDefault();
    const normalized = input.trim().toUpperCase();
    if (!CODE_PATTERN.test(normalized)) {
      setFormatError("Takip kodu KG-26-XXXXXXXX biçiminde olmalı.");
      return;
    }
    setFormatError(null);
    setCode(normalized);
  };

  const notFound = query.error instanceof ApiError && query.error.status === 404;

  return (
    <div>
      <form onSubmit={submit} className="flex gap-2">
        <Input
          value={input}
          onChange={(e) => setInput(e.target.value.toUpperCase())}
          placeholder="KG-26-XXXXXXXX"
          aria-label="Takip kodu"
          className="h-12 font-mono text-base tracking-wider"
          autoCapitalize="characters"
          spellCheck={false}
        />
        <Button type="submit" size="lg" loading={query.isFetching}>
          <Search className="size-4" /> Sorgula
        </Button>
      </form>
      {formatError && <p className="mt-2 text-sm text-critical">{formatError}</p>}

      <div className="mt-6">
        {!code && (
          <EmptyState
            title="Bildiriminizi takip edin"
            description="Bildirim sonrası verilen takip kodunu girin. Kod, hesabınızdaki 'Bildirimlerim' sekmesinde de yer alır."
            icon={<Search className="size-6" />}
          />
        )}
        {code && query.isLoading && (
          <div className="space-y-3 rounded-xl border border-border bg-surface p-4">
            <Skeleton className="h-5 w-1/2" />
            <Skeleton className="h-4 w-1/3" />
            <Skeleton className="h-40 w-full" />
          </div>
        )}
        {notFound && (
          <EmptyState title="Bildirim bulunamadı" description={`${code} koduna ait bir kayıt yok. Kodu kontrol edin.`} />
        )}
        {query.error && !notFound && <ErrorState message={errorMessage(query.error)} onRetry={() => void query.refetch()} />}
        {query.data && (
          <article className="rounded-xl border border-border bg-surface p-4 shadow-sm">
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div>
                <p className="font-mono text-sm text-muted">{query.data.trackingCode}</p>
                <h3 className="text-lg font-semibold text-fg">{query.data.category.name}</h3>
              </div>
              <Badge color={LIFECYCLE[query.data.lifecycle].cssVar}>{query.data.statusLabel}</Badge>
            </div>
            <dl className="mt-3 grid grid-cols-1 gap-2 text-sm sm:grid-cols-3">
              <div className="flex items-center gap-1.5 text-fg-2">
                <MapPin className="size-4 text-muted" />
                <a href={googleMapsUrl(query.data.approximateLocation)} target="_blank" rel="noreferrer" className="underline-offset-2 hover:underline">
                  {query.data.neighbourhood ?? "Konum"}
                </a>
              </div>
              <div className="flex items-center gap-1.5 text-fg-2">
                <Building2 className="size-4 text-muted" />
                {query.data.responsibleUnit ?? "Birim ataması bekleniyor"}
              </div>
              <div className="flex items-center gap-1.5 text-fg-2">
                <Users className="size-4 text-muted" />
                {query.data.reportCount} vatandaş bildirdi
              </div>
            </dl>
            {query.data.lifecycle === "RECURRING" && (
              <p className="mt-3 rounded-lg bg-[color-mix(in_oklab,var(--recurring)_9%,transparent)] px-3 py-2 text-xs text-fg-2">
                Bu noktada aynı sorun daha önce de bildirilip çözülmüştü; kalıcı çözüm için kayıt öncelikli izleniyor.
              </p>
            )}
            <div className="mt-5 border-t border-border pt-4">
              <Timeline data={query.data} />
            </div>
          </article>
        )}
      </div>
    </div>
  );
}
