"use client";

import { AlertTriangle, LogOut, Snowflake, Video } from "lucide-react";
import { useMemo, useState } from "react";
import { AuthGate } from "@/components/auth-gate";
import { Brand } from "@/components/brand";
import { CameraFeed } from "@/components/camera-feed";
import { OpsNav } from "@/components/ops-nav";
import { ThemeToggle } from "@/components/theme-toggle";
import { cn } from "@/components/ui/cn";
import { Segmented } from "@/components/ui/segmented";
import { Skeleton } from "@/components/ui/skeleton";
import { EmptyState, ErrorState } from "@/components/ui/states";
import { errorMessage } from "@/lib/api";
import { useSession } from "@/lib/auth";
import { relativeTime } from "@/lib/format";
import { CAMERA_CONDITION } from "@/lib/issue-style";
import { useCameras } from "@/lib/queries";
import type { CameraCondition, CameraSummary } from "@/lib/types";
import { CameraPanel } from "./camera-panel";

type WallFilter = "all" | "winter" | "issues";
const WINTER: CameraCondition[] = ["SNOW_LIGHT", "SNOW_HEAVY", "ICE", "ROOF_ICE"];

function CameraTile({ camera, selected, onSelect }: { camera: CameraSummary; selected: boolean; onSelect: () => void }) {
  const cond = CAMERA_CONDITION[camera.lastCondition];
  return (
    <button
      type="button"
      onClick={onSelect}
      aria-pressed={selected}
      className={cn(
        "group overflow-hidden rounded-xl border bg-surface text-left shadow-sm transition",
        selected ? "border-accent ring-2 ring-[color-mix(in_oklab,var(--accent)_35%,transparent)]" : "border-border hover:border-border-strong",
      )}
    >
      <CameraFeed camera={camera} />
      <div className="flex items-start gap-2 p-2.5">
        <div className="min-w-0 flex-1">
          <p className="truncate text-sm font-semibold text-fg">{camera.name}</p>
          <p className="truncate text-[11px] text-muted">
            <span className="font-mono">{camera.code}</span> · {camera.neighbourhood ?? "—"}
            {camera.lastConditionAt && ` · ${relativeTime(camera.lastConditionAt)}`}
          </p>
        </div>
        <div className="flex shrink-0 flex-col items-end gap-1">
          <span className="rounded-full px-2 py-0.5 text-[10px] font-bold text-white" style={{ background: cond.color }}>
            {cond.label}
          </span>
          {camera.nearbyOpenIssues > 0 && (
            <span className="inline-flex items-center gap-0.5 text-[10px] font-semibold text-high">
              <AlertTriangle className="size-3" /> {camera.nearbyOpenIssues} açık iş
            </span>
          )}
        </div>
      </div>
    </button>
  );
}

function CameraCenterInner() {
  const { session, logout } = useSession();
  const cameras = useCameras();
  const [filter, setFilter] = useState<WallFilter>("all");
  // Komuta haritasından ?kamera=KAM-04 ile gelinirse o kamera seçili açılır
  const [selectedCode, setSelectedCode] = useState<string | null>(() =>
    typeof window === "undefined" ? null : new URLSearchParams(window.location.search).get("kamera"),
  );
  const canAct = session?.user.role !== "ANALYST";

  const items = useMemo(() => {
    const all = cameras.data ?? [];
    if (filter === "winter") return all.filter((c) => WINTER.includes(c.lastCondition));
    if (filter === "issues") return all.filter((c) => c.nearbyOpenIssues > 0);
    return all;
  }, [cameras.data, filter]);
  const selected = (cameras.data ?? []).find((c) => c.code === selectedCode) ?? null;
  const winterCount = (cameras.data ?? []).filter((c) => WINTER.includes(c.lastCondition)).length;

  return (
    <div className="flex h-dvh flex-col">
      <header className="flex items-center gap-3 border-b border-border bg-surface px-3 py-2 sm:px-4">
        <Brand subtitle="Kamera İzleme Merkezi" />
        <OpsNav />
        <div className="ml-auto flex items-center gap-2">
          <ThemeToggle />
          <div className="hidden text-right leading-tight sm:block">
            <p className="text-xs font-semibold text-fg">{session?.user.fullName}</p>
            <p className="text-[10px] text-muted">{session?.user.department?.name ?? "Koordinasyon Merkezi"}</p>
          </div>
          <button
            type="button"
            onClick={logout}
            aria-label="Çıkış yap"
            className="inline-flex size-9 items-center justify-center rounded-lg text-muted hover:bg-surface-3 hover:text-fg"
          >
            <LogOut className="size-4" />
          </button>
        </div>
      </header>

      <div className="relative flex min-h-0 flex-1">
        <main className="scrollbar-thin min-w-0 flex-1 overflow-y-auto p-4">
          <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
            <div>
              <h1 className="flex items-center gap-2 text-lg font-bold text-fg">
                <Video className="size-5 text-accent" /> Kent kameraları
              </h1>
              <p className="text-sm text-muted">
                Kameraları izleyin, değişen durumu kaydedin; tespit ettiğiniz sorunu doğrudan saha ekibine gönderin.
              </p>
            </div>
            <Segmented<WallFilter>
              ariaLabel="Kamera filtresi"
              value={filter}
              onChange={setFilter}
              options={[
                { value: "all", label: `Tümü (${cameras.data?.length ?? 0})` },
                { value: "winter", label: <><Snowflake className="size-3.5" /> Kar / buz ({winterCount})</> },
                { value: "issues", label: "Yakında iş var" },
              ]}
            />
          </div>

          {cameras.isLoading && (
            <div className="grid gap-3 sm:grid-cols-2 2xl:grid-cols-3" role="status" aria-label="Yükleniyor">
              {Array.from({ length: 6 }, (_, i) => (
                <div key={i} className="overflow-hidden rounded-xl border border-border bg-surface">
                  <Skeleton className="aspect-video rounded-none" />
                  <div className="space-y-2 p-2.5">
                    <Skeleton className="h-4 w-2/3" />
                    <Skeleton className="h-3 w-1/3" />
                  </div>
                </div>
              ))}
            </div>
          )}
          {cameras.error && <ErrorState message={errorMessage(cameras.error)} onRetry={() => void cameras.refetch()} />}
          {cameras.data && items.length === 0 && (
            <EmptyState
              title={filter === "all" ? "Tanımlı kamera yok" : "Bu filtreye uyan kamera yok"}
              description={filter === "all" ? "Yönetim panelinden kamera ekleyin." : "Farklı bir filtre seçin."}
              icon={<Video className="size-6" />}
            />
          )}
          <div className="grid gap-3 sm:grid-cols-2 2xl:grid-cols-3">
            {items.map((c) => (
              <CameraTile key={c.id} camera={c} selected={c.code === selectedCode} onSelect={() => setSelectedCode(c.code)} />
            ))}
          </div>
        </main>

        <aside
          className={cn(
            "z-20 w-[440px] max-w-[96vw] shrink-0 border-l border-border bg-surface",
            "absolute inset-y-0 right-0 shadow-xl transition-transform xl:static xl:translate-x-0 xl:shadow-none",
            selected ? "translate-x-0" : "translate-x-full",
          )}
          aria-label="Kamera ayrıntısı"
        >
          {selected ? (
            <CameraPanel key={selected.id} cameraId={selected.id} canAct={canAct} onClose={() => setSelectedCode(null)} />
          ) : (
            <EmptyState
              className="h-full"
              title="Bir kamera seçin"
              description="Görüntüyü büyütmek, gözlem kaydetmek ve sorun raporlamak için duvardaki bir kameraya tıklayın."
              icon={<Video className="size-6" />}
            />
          )}
        </aside>
      </div>
    </div>
  );
}

export function CameraCenter() {
  return (
    <AuthGate roles={["OPERATOR", "DEPT_MANAGER", "ANALYST", "ADMIN"]} next="/kameralar">
      <CameraCenterInner />
    </AuthGate>
  );
}
