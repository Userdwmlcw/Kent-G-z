"use client";

import { Camera as CameraIcon, MapPin, Send, Truck } from "lucide-react";
import { useMemo, useState, type RefObject } from "react";
import type { CameraFeedHandle } from "@/components/camera-feed";
import { LocationPickerMap } from "@/components/map/lazy";
import { PhotoPicker } from "@/components/photo-picker";
import { Button } from "@/components/ui/button";
import { cn } from "@/components/ui/cn";
import { Label, Textarea } from "@/components/ui/input";
import { Segmented } from "@/components/ui/segmented";
import { Skeleton } from "@/components/ui/skeleton";
import { EmptyState, ErrorState, Notice } from "@/components/ui/states";
import { useToast } from "@/components/ui/toast";
import { errorMessage } from "@/lib/api";
import { decimalText, type LatLng } from "@/lib/geo";
import { CONDITION_CATEGORY, MOBILITY, MOBILITY_ORDER } from "@/lib/issue-style";
import { useCategories, useDispatchRank, useStaffReport } from "@/lib/queries";
import type { CameraCondition, CameraDetail, MobilityImpact } from "@/lib/types";
import { SuggestionCard } from "../command/team-suggestion-card";

const NO_TEAM = "__none__";

/**
 * Kamera izleme merkezinden "Sorun raporla ve ekibe gönder".
 * Kayıt vatandaş bildirimiyle aynı algoritmadan geçer (aynı noktada açık kayıt varsa birleşir),
 * kamera görüntüsü kanıt olarak eklenir ve seçilen saha ekibine anında iş emri gider.
 */
export function CameraReportForm({
  camera,
  feedRef,
  condition,
  onDone,
}: {
  camera: CameraDetail;
  feedRef: RefObject<CameraFeedHandle | null>;
  condition: CameraCondition;
  onDone: () => void;
}) {
  const toast = useToast();
  const categories = useCategories();
  const report = useStaffReport();

  const sorted = useMemo(
    () => [...(categories.data ?? [])].sort((a, b) => Number(b.winterOps) - Number(a.winterOps) || a.nameTr.localeCompare(b.nameTr, "tr")),
    [categories.data],
  );
  const suggestedCode = CONDITION_CATEGORY[condition];
  const defaultCategory = sorted.find((c) => c.code === suggestedCode)?.id ?? null;

  const [categoryId, setCategoryId] = useState<string | null>(null);
  const effectiveCategoryId = categoryId ?? defaultCategory;
  const category = sorted.find((c) => c.id === effectiveCategoryId) ?? null;

  const [point, setPoint] = useState<LatLng>({ latitude: camera.latitude, longitude: camera.longitude });
  const [editPoint, setEditPoint] = useState(false);
  const [mobility, setMobility] = useState<MobilityImpact | null>(null);
  const [urgency, setUrgency] = useState<"1" | "2" | "3">("2");
  const [description, setDescription] = useState("");
  const [attachFrame, setAttachFrame] = useState(true);
  const [photos, setPhotos] = useState<File[]>([]);
  const [teamId, setTeamId] = useState<string | null>(null);

  const rank = useDispatchRank(effectiveCategoryId, point);
  const recommended = rank.data?.find((s) => s.recommended)?.team.id ?? null;
  const pickedTeam = teamId ?? recommended;

  const submit = async () => {
    if (!effectiveCategoryId) return;
    const form = new FormData();
    form.set("categoryId", effectiveCategoryId);
    form.set("latitude", String(point.latitude));
    form.set("longitude", String(point.longitude));
    form.set("cameraId", camera.id);
    form.set("observedCondition", condition);
    form.set("citizenUrgency", urgency);
    if (description.trim().length >= 3) form.set("description", description.trim());
    if (mobility && category?.winterOps) form.set("mobilityImpact", mobility);
    if (pickedTeam && pickedTeam !== NO_TEAM) form.set("assignTeamId", pickedTeam);
    if (attachFrame) {
      const frame = await feedRef.current?.capture();
      if (frame) form.append("photos", frame, `${camera.code}-${Date.now()}.jpg`);
    }
    photos.forEach((p) => form.append("photos", p, p.name));

    report.mutate(form, {
      onSuccess: (r) => {
        const merged = r.report.outcome !== "CREATED";
        toast({
          tone: "success",
          title: `${r.report.issue.trackingCode} ${merged ? "mevcut kayda eklendi" : "oluşturuldu"}`,
          description: r.assignment
            ? `${r.assignment.issue.assignedTeam?.name ?? "Ekip"} ekibine koordinatlı iş emri gönderildi.`
            : (r.assignmentSkipped ?? "Kayıt operatör kuyruğuna alındı."),
        });
        onDone();
      },
    });
  };

  if (categories.isLoading) return <Skeleton className="h-60" />;
  if (categories.error) return <ErrorState message={errorMessage(categories.error)} onRetry={() => void categories.refetch()} />;

  return (
    <div className="space-y-4">
      <div>
        <Label htmlFor="cr-category">Sorun türü</Label>
        <select
          id="cr-category"
          value={effectiveCategoryId ?? ""}
          onChange={(e) => {
            setCategoryId(e.target.value || null);
            setTeamId(null);
          }}
          className="h-10 w-full rounded-lg border border-border bg-surface px-3 text-sm text-fg focus:border-accent focus:outline-none"
        >
          <option value="">Seçin…</option>
          <optgroup label="Kış operasyonu">
            {sorted.filter((c) => c.winterOps).map((c) => (
              <option key={c.id} value={c.id}>
                {c.nameTr}
              </option>
            ))}
          </optgroup>
          <optgroup label="Diğer">
            {sorted.filter((c) => !c.winterOps).map((c) => (
              <option key={c.id} value={c.id}>
                {c.nameTr}
              </option>
            ))}
          </optgroup>
        </select>
      </div>

      <div>
        <Label>Konum</Label>
        <div className="flex items-center gap-2 rounded-lg bg-surface-2 px-3 py-2 text-sm">
          <MapPin className="size-4 shrink-0 text-critical" />
          <span className="min-w-0 flex-1 truncate font-mono text-fg tabular">{decimalText(point)}</span>
          <button type="button" className="text-xs font-semibold text-accent" onClick={() => setEditPoint((v) => !v)}>
            {editPoint ? "Tamam" : "Haritada düzelt"}
          </button>
        </div>
        <p className="mt-1 text-[11px] text-muted">Varsayılan: kamera konumu. Sorun kameradan uzaktaysa haritada işaretleyin.</p>
        {editPoint && (
          <div className="mt-2 h-48 overflow-hidden rounded-lg border border-border">
            <LocationPickerMap value={point} onChange={setPoint} />
          </div>
        )}
      </div>

      {category?.winterOps && (
        <div>
          <Label hint="önceliği artırır">Ulaşıma etkisi</Label>
          <div className="grid grid-cols-2 gap-1.5">
            {MOBILITY_ORDER.map((m) => (
              <button
                key={m}
                type="button"
                aria-pressed={mobility === m}
                onClick={() => setMobility(mobility === m ? null : m)}
                className={cn(
                  "rounded-lg border px-2.5 py-1.5 text-left text-xs font-medium",
                  mobility === m ? "border-accent bg-accent-soft text-fg" : "border-border bg-surface text-fg-2",
                )}
              >
                {MOBILITY[m].label}
              </button>
            ))}
          </div>
        </div>
      )}

      <div>
        <Label>Aciliyet</Label>
        <Segmented
          ariaLabel="Aciliyet"
          value={urgency}
          onChange={setUrgency}
          options={[
            { value: "1", label: "Düşük" },
            { value: "2", label: "Normal" },
            { value: "3", label: "Acil" },
          ]}
        />
      </div>

      <div>
        <Label htmlFor="cr-desc">Gözlem notu</Label>
        <Textarea
          id="cr-desc"
          value={description}
          onChange={(e) => setDescription(e.target.value)}
          maxLength={2000}
          className="min-h-16"
          placeholder="Örn. Kavşakta kar birikti, araçlar patinaj yapıyor; yaya geçidi buzlu."
        />
      </div>

      <label className="flex items-center gap-2 text-sm text-fg-2">
        <input type="checkbox" className="size-4 accent-[var(--accent)]" checked={attachFrame} onChange={(e) => setAttachFrame(e.target.checked)} />
        <CameraIcon className="size-4 text-muted" /> Kameranın o anki görüntüsünü kanıt olarak ekle
      </label>
      <PhotoPicker files={photos} onChange={setPhotos} max={2} label="Ek fotoğraf" />

      <section>
        <p className="mb-2 flex items-center gap-1.5 text-sm font-semibold text-fg">
          <Truck className="size-4 text-accent" /> Saha ekibine gönder
        </p>
        {!effectiveCategoryId && <Notice tone="info">Ekip önerileri için sorun türünü seçin.</Notice>}
        {rank.isLoading && effectiveCategoryId && <Skeleton className="h-20" />}
        {rank.error && <ErrorState message={errorMessage(rank.error)} onRetry={() => void rank.refetch()} />}
        {rank.data && rank.data.length === 0 && (
          <EmptyState title="Bu birimde aktif ekip yok" description="Kayıt operatör kuyruğuna düşecek." />
        )}
        {rank.data && rank.data.length > 0 && (
          <div className="space-y-2" role="radiogroup" aria-label="Ekip">
            {rank.data.slice(0, 4).map((s) => (
              <SuggestionCard key={s.team.id} s={s} checked={pickedTeam === s.team.id} onPick={() => setTeamId(s.team.id)} />
            ))}
            <label className="flex cursor-pointer items-center gap-2 rounded-lg px-1 py-1 text-sm text-fg-2">
              <input
                type="radio"
                name="team"
                className="size-4 accent-[var(--accent)]"
                checked={pickedTeam === NO_TEAM}
                onChange={() => setTeamId(NO_TEAM)}
              />
              Şimdilik ekip atama, yalnızca kaydet
            </label>
          </div>
        )}
      </section>

      {report.error && <Notice tone="danger">{errorMessage(report.error)}</Notice>}
      <Button className="w-full" size="lg" disabled={!effectiveCategoryId} loading={report.isPending} onClick={() => void submit()}>
        <Send className="size-4" /> {pickedTeam && pickedTeam !== NO_TEAM ? "Raporla ve ekibe gönder" : "Raporla"}
      </Button>
    </div>
  );
}
