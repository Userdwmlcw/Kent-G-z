"use client";

import { useQueryClient } from "@tanstack/react-query";
import {
  ArrowLeft,
  ArrowRight,
  CheckCircle2,
  Construction,
  Copy,
  Crosshair,
  Droplets,
  Lamp,
  Layers,
  MapPin,
  Snowflake,
  Trash2,
  type LucideIcon,
} from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { LocationPickerMap } from "@/components/map/lazy";
import { PhotoPicker } from "@/components/photo-picker";
import { Button } from "@/components/ui/button";
import { cn } from "@/components/ui/cn";
import { Label, Textarea } from "@/components/ui/input";
import { Segmented } from "@/components/ui/segmented";
import { Skeleton } from "@/components/ui/skeleton";
import { ErrorState, Notice } from "@/components/ui/states";
import { api, errorMessage } from "@/lib/api";
import { useSession } from "@/lib/auth";
import { decimalText, isInServiceArea, type LatLng } from "@/lib/geo";
import { CITIZEN_TILES, MOBILITY, MOBILITY_ORDER, type CitizenCategoryTile } from "@/lib/issue-style";
import { queryKeys, useCategories } from "@/lib/queries";
import type { CreateReportResult, DuplicateCandidate, MobilityImpact } from "@/lib/types";
import { InlineAuth } from "./inline-auth";

const TILE_ICON: Record<CitizenCategoryTile["icon"], LucideIcon> = {
  road: Construction,
  trash: Trash2,
  droplets: Droplets,
  lamp: Lamp,
  snow: Snowflake,
};

type Step = 1 | 2 | 3;
type Urgency = "1" | "2" | "3";

function StepHeader({ step }: { step: Step }) {
  const steps = ["Konum", "Kategori", "Ayrıntılar"];
  return (
    <ol className="mb-5 flex items-center gap-2" aria-label="Bildirim adımları">
      {steps.map((label, i) => {
        const n = (i + 1) as Step;
        const done = n < step;
        const active = n === step;
        return (
          <li key={label} className="flex flex-1 items-center gap-2">
            <span
              className={cn(
                "flex size-7 shrink-0 items-center justify-center rounded-full text-xs font-bold",
                done ? "bg-resolved text-white" : active ? "bg-accent text-accent-fg" : "bg-surface-3 text-muted",
              )}
              aria-current={active ? "step" : undefined}
            >
              {done ? <CheckCircle2 className="size-4" /> : n}
            </span>
            <span className={cn("text-xs font-medium", active ? "text-fg" : "text-muted")}>{label}</span>
            {i < steps.length - 1 && <span className="h-px flex-1 bg-border" />}
          </li>
        );
      })}
    </ol>
  );
}

function newDraftKey(): string {
  return `web-${crypto.randomUUID()}`;
}

export function ReportWizard({ onTrack }: { onTrack: (code: string) => void }) {
  const { session } = useSession();
  const qc = useQueryClient();
  const categories = useCategories();

  const [step, setStep] = useState<Step>(1);
  const [point, setPoint] = useState<LatLng | null>(null);
  const [source, setSource] = useState<"GPS" | "MAP_PICK">("MAP_PICK");
  const [accuracy, setAccuracy] = useState<number | null>(null);
  const [gpsState, setGpsState] = useState<{ loading: boolean; error: string | null }>({ loading: false, error: null });
  const [tileKey, setTileKey] = useState<string | null>(null);
  const [categoryId, setCategoryId] = useState<string | null>(null);
  const [description, setDescription] = useState("");
  const [urgency, setUrgency] = useState<Urgency>("2");
  const [photos, setPhotos] = useState<File[]>([]);
  const [anonymous, setAnonymous] = useState(false);
  const [mobility, setMobility] = useState<MobilityImpact | null>(null);
  /** Aynı taslağın tekrar gönderiminde aynı anahtar kullanılır (çift kayıt önlenir); ilk gönderimde üretilir */
  const draftKey = useRef<string | null>(null);
  const [duplicates, setDuplicates] = useState<DuplicateCandidate[]>([]);
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [result, setResult] = useState<CreateReportResult | null>(null);
  const [copied, setCopied] = useState(false);

  const tile = CITIZEN_TILES.find((t) => t.key === tileKey) ?? null;
  const subcategories = useMemo(
    () =>
      (categories.data ?? [])
        .filter((c) => tile && tile.groups.includes(c.group))
        .sort((a, b) => Number(b.winterOps) - Number(a.winterOps) || a.nameTr.localeCompare(b.nameTr, "tr")),
    [categories.data, tile],
  );
  const selectedCategory = categories.data?.find((c) => c.id === categoryId) ?? null;
  const outside = point !== null && !isInServiceArea(point);

  // Ayrıntılar adımına gelince yakındaki açık kayıtları kontrol et (giriş yapılmışsa)
  useEffect(() => {
    if (step !== 3 || !session || !point || !categoryId) return;
    const controller = new AbortController();
    api<{ candidates: DuplicateCandidate[] }>("/reports/check-duplicates", {
      body: { categoryId, latitude: point.latitude, longitude: point.longitude },
      signal: controller.signal,
    })
      .then((r) => setDuplicates(r.candidates))
      .catch(() => setDuplicates([]));
    return () => controller.abort();
  }, [step, session, point, categoryId]);

  const locate = () => {
    if (!("geolocation" in navigator)) {
      setGpsState({ loading: false, error: "Tarayıcınız konum özelliğini desteklemiyor. Haritadan seçin." });
      return;
    }
    setGpsState({ loading: true, error: null });
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setPoint({ latitude: pos.coords.latitude, longitude: pos.coords.longitude });
        setAccuracy(Math.round(pos.coords.accuracy));
        setSource("GPS");
        setGpsState({ loading: false, error: null });
      },
      (err) =>
        setGpsState({
          loading: false,
          error:
            err.code === err.PERMISSION_DENIED
              ? "Konum izni verilmedi. Haritaya dokunarak konumu seçebilirsiniz."
              : "Konum alınamadı. Haritadan seçmeyi deneyin.",
        }),
      { enableHighAccuracy: true, timeout: 15_000, maximumAge: 30_000 },
    );
  };

  const submit = async () => {
    if (!point || !categoryId) return;
    setSubmitting(true);
    setSubmitError(null);
    const form = new FormData();
    form.set("categoryId", categoryId);
    form.set("latitude", String(point.latitude));
    form.set("longitude", String(point.longitude));
    form.set("locationSource", source);
    if (accuracy !== null && source === "GPS") form.set("locationAccuracyM", String(accuracy));
    form.set("citizenUrgency", urgency);
    form.set("isAnonymous", String(anonymous));
    if (mobility && selectedCategory?.winterOps) form.set("mobilityImpact", mobility);
    form.set("channel", window.matchMedia("(max-width: 640px)").matches ? "PWA" : "WEB");
    if (description.trim().length >= 3) form.set("description", description.trim());
    photos.forEach((f) => form.append("photos", f, f.name));
    draftKey.current ??= newDraftKey();
    try {
      const r = await api<CreateReportResult>("/reports", { method: "POST", form, headers: { "Idempotency-Key": draftKey.current } });
      setResult(r);
      void qc.invalidateQueries({ queryKey: queryKeys.myReports });
    } catch (e) {
      setSubmitError(errorMessage(e));
    } finally {
      setSubmitting(false);
    }
  };

  const reset = () => {
    setStep(1);
    setPoint(null);
    setAccuracy(null);
    setTileKey(null);
    setCategoryId(null);
    setDescription("");
    setUrgency("2");
    setPhotos([]);
    setAnonymous(false);
    setMobility(null);
    setDuplicates([]);
    setResult(null);
    setSubmitError(null);
    draftKey.current = null;
  };

  // ── Başarılı gönderim ekranı ─────────────────────────────────────
  if (result) {
    const title =
      result.outcome === "CREATED"
        ? "Bildiriminiz alındı"
        : result.outcome === "MERGED"
          ? "Bildiriminiz mevcut kayda eklendi"
          : "Bu sorunu zaten bildirmiştiniz";
    const text =
      result.outcome === "CREATED"
        ? result.recurrence
          ? `Bu noktada daha önce çözülen bir sorun (${result.recurrence.previousTrackingCode}) tekrar ettiği için kaydınız öncelikli incelenecek.`
          : "İlgili birime iletildi. Durum değiştikçe bildirim alacaksınız."
        : result.outcome === "MERGED"
          ? `Aynı sorun ${result.merge?.distanceM ?? ""} m yakında daha önce bildirilmiş. Bildiriminiz bu kayda eklendi; toplam ${result.issue.reportCount} bildirimle önceliği yükseldi.`
          : "Aynı kayıtta zaten bildiriminiz var; tekrar sayılmadı.";
    return (
      <div className="py-6 text-center">
        <div className="mx-auto flex size-16 items-center justify-center rounded-full bg-[color-mix(in_oklab,var(--resolved)_15%,transparent)]">
          <CheckCircle2 className="size-9 text-resolved" />
        </div>
        <h2 className="mt-4 text-xl font-bold text-fg">{title}</h2>
        <p className="mx-auto mt-2 max-w-sm text-sm text-muted">{text}</p>
        <div className="mx-auto mt-5 max-w-xs rounded-xl border border-border bg-surface-2 p-4">
          <p className="text-xs font-medium uppercase tracking-wide text-muted">Takip kodunuz</p>
          <p className="mt-1 font-mono text-2xl font-bold tracking-wider text-fg">{result.issue.trackingCode}</p>
          <button
            type="button"
            className="mt-2 inline-flex items-center gap-1 text-xs font-medium text-accent"
            onClick={async () => {
              await navigator.clipboard.writeText(result.issue.trackingCode).catch(() => undefined);
              setCopied(true);
            }}
          >
            <Copy className="size-3.5" /> {copied ? "Kopyalandı" : "Kodu kopyala"}
          </button>
        </div>
        {result.nearbyFieldStaffNotified > 0 && (
          <Notice tone="success" className="mx-auto mt-4 max-w-sm text-left">
            Yakında sahada bir ekip var; bildiriminiz bu ekibe anında iletildi.
          </Notice>
        )}
        <div className="mx-auto mt-6 flex max-w-xs flex-col gap-2">
          <Button onClick={() => onTrack(result.issue.trackingCode)}>Durumu takip et</Button>
          <Button variant="secondary" onClick={reset}>
            Yeni bildirim
          </Button>
        </div>
      </div>
    );
  }

  return (
    <div>
      <StepHeader step={step} />

      {/* ── 1. Konum ───────────────────────────────────────────── */}
      {step === 1 && (
        <section aria-labelledby="loc-title">
          <h2 id="loc-title" className="text-lg font-semibold text-fg">
            Sorun nerede?
          </h2>
          <p className="mt-1 text-sm text-muted">Haritaya dokunarak işaretleyin veya konumunuzu kullanın. Pini sürükleyerek düzeltebilirsiniz.</p>
          <div className="relative mt-3 h-72 overflow-hidden rounded-xl border border-border sm:h-96">
            <LocationPickerMap
              value={point}
              accuracyM={source === "GPS" ? accuracy : null}
              onChange={(p) => {
                setPoint(p);
                setSource("MAP_PICK");
                setAccuracy(null);
              }}
            />
            <button
              type="button"
              onClick={locate}
              disabled={gpsState.loading}
              className="absolute right-3 top-3 inline-flex items-center gap-1.5 rounded-lg bg-surface px-3 py-2 text-sm font-semibold text-fg shadow-md hover:bg-surface-2"
            >
              {gpsState.loading ? (
                <span className="size-4 animate-spin rounded-full border-2 border-accent border-t-transparent" />
              ) : (
                <Crosshair className="size-4 text-accent" />
              )}
              Konumumu kullan
            </button>
          </div>
          {gpsState.error && (
            <Notice tone="warning" className="mt-3">
              {gpsState.error}
            </Notice>
          )}
          <div className="mt-3 flex items-center gap-2 rounded-lg bg-surface-2 px-3 py-2 text-sm">
            <MapPin className={cn("size-4 shrink-0", point ? "text-critical" : "text-muted")} />
            {point ? (
              <span className="min-w-0 flex-1">
                <span className="font-mono text-fg tabular">{decimalText(point)}</span>
                <span className="ml-2 text-xs text-muted">
                  {source === "GPS" ? `GPS · ±${accuracy ?? "?"} m` : "Haritadan seçildi"}
                </span>
              </span>
            ) : (
              <span className="text-muted">Henüz konum seçilmedi</span>
            )}
          </div>
          {outside && (
            <Notice tone="danger" className="mt-3">
              Seçilen nokta belediye hizmet alanı dışında. Lütfen Erzurum merkez ilçeleri içinde bir nokta seçin.
            </Notice>
          )}
          {accuracy !== null && accuracy > 100 && source === "GPS" && (
            <Notice tone="warning" className="mt-3">
              GPS doğruluğu düşük (±{accuracy} m). Lütfen pini sürükleyerek tam noktayı işaretleyin.
            </Notice>
          )}
          <Button
            className="mt-5 w-full"
            size="lg"
            disabled={!point || outside || (source === "GPS" && accuracy !== null && accuracy > 100)}
            onClick={() => setStep(2)}
          >
            Devam <ArrowRight className="size-4" />
          </Button>
        </section>
      )}

      {/* ── 2. Kategori ────────────────────────────────────────── */}
      {step === 2 && (
        <section aria-labelledby="cat-title">
          <h2 id="cat-title" className="text-lg font-semibold text-fg">
            Ne tür bir sorun?
          </h2>
          <div className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-3">
            {CITIZEN_TILES.map((t) => {
              const Icon = TILE_ICON[t.icon];
              const active = t.key === tileKey;
              return (
                <button
                  key={t.key}
                  type="button"
                  aria-pressed={active}
                  onClick={() => {
                    setTileKey(t.key);
                    setCategoryId(null);
                  }}
                  className={cn(
                    "flex flex-col items-start rounded-xl border p-3 text-left transition",
                    active ? "border-accent bg-accent-soft ring-2 ring-[color-mix(in_oklab,var(--accent)_30%,transparent)]" : "border-border bg-surface hover:border-border-strong",
                  )}
                >
                  <span className={cn("flex size-9 items-center justify-center rounded-lg", active ? "bg-accent text-accent-fg" : "bg-surface-3 text-fg-2")}>
                    <Icon className="size-5" />
                  </span>
                  <span className="mt-2 text-sm font-semibold text-fg">{t.label}</span>
                  <span className="mt-0.5 text-xs text-muted">{t.hint}</span>
                </button>
              );
            })}
          </div>

          {tile && (
            <div className="mt-5">
              <p className="mb-2 flex items-center gap-1.5 text-sm font-medium text-fg-2">
                <Layers className="size-4" /> Alt kategori
              </p>
              {categories.isLoading && (
                <div className="space-y-2">
                  <Skeleton className="h-11" />
                  <Skeleton className="h-11" />
                </div>
              )}
              {categories.error && <ErrorState message={errorMessage(categories.error)} onRetry={() => void categories.refetch()} />}
              {categories.data && subcategories.length === 0 && (
                <Notice tone="info">Bu başlıkta şu an aktif kategori yok.</Notice>
              )}
              <div className="space-y-2" role="radiogroup" aria-label="Alt kategori">
                {subcategories.map((c) => (
                  <label
                    key={c.id}
                    className={cn(
                      "flex cursor-pointer items-center gap-3 rounded-lg border px-3 py-2.5 text-sm transition",
                      c.id === categoryId ? "border-accent bg-accent-soft" : "border-border bg-surface hover:border-border-strong",
                    )}
                  >
                    <input
                      type="radio"
                      name="category"
                      className="size-4 accent-[var(--accent)]"
                      checked={c.id === categoryId}
                      onChange={() => setCategoryId(c.id)}
                    />
                    <span className="flex-1 font-medium text-fg">{c.nameTr}</span>
                  </label>
                ))}
              </div>
            </div>
          )}

          <div className="mt-6 flex gap-2">
            <Button variant="secondary" size="lg" onClick={() => setStep(1)}>
              <ArrowLeft className="size-4" /> Geri
            </Button>
            <Button className="flex-1" size="lg" disabled={!categoryId} onClick={() => setStep(3)}>
              Devam <ArrowRight className="size-4" />
            </Button>
          </div>
        </section>
      )}

      {/* ── 3. Ayrıntılar ve gönderim ──────────────────────────── */}
      {step === 3 && (
        <section aria-labelledby="det-title" className="space-y-5">
          <div>
            <h2 id="det-title" className="text-lg font-semibold text-fg">
              Ayrıntılar
            </h2>
            <p className="mt-1 text-sm text-muted">
              {selectedCategory?.nameTr} · <span className="font-mono">{point && decimalText(point)}</span>
            </p>
          </div>

          {duplicates.length > 0 && (
            <Notice tone="info">
              <strong>Yakında aynı sorun bildirilmiş olabilir.</strong> {Math.round(duplicates[0]?.distanceM ?? 0)} m uzaklıkta açık bir kayıt
              ({duplicates[0]?.trackingCode}, {duplicates[0]?.reportCount} bildirim) var. Gönderirseniz bildiriminiz bu kayda eklenir ve
              önceliğini yükseltir.
            </Notice>
          )}

          <div>
            <Label>Fotoğraflar</Label>
            <PhotoPicker files={photos} onChange={setPhotos} />
          </div>

          <div>
            <Label htmlFor="desc" hint={`${description.length}/2000`}>
              Açıklama (isteğe bağlı)
            </Label>
            <Textarea
              id="desc"
              value={description}
              maxLength={2000}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Örn. Okul girişindeki çukur derinleşti, araçlar zarar görüyor."
            />
          </div>

          {selectedCategory?.winterOps && (
            <div>
              <Label hint="kar ve buz işlerinde öncelik belirler">Ulaşıma etkisi</Label>
              <div className="grid grid-cols-2 gap-2" role="radiogroup" aria-label="Ulaşıma etkisi">
                {MOBILITY_ORDER.map((m) => (
                  <button
                    key={m}
                    type="button"
                    role="radio"
                    aria-checked={mobility === m}
                    onClick={() => setMobility(mobility === m ? null : m)}
                    className={cn(
                      "rounded-lg border px-3 py-2 text-left text-sm font-medium transition",
                      mobility === m ? "border-accent bg-accent-soft text-fg" : "border-border bg-surface text-fg-2 hover:border-border-strong",
                    )}
                  >
                    {MOBILITY[m].label}
                  </button>
                ))}
              </div>
            </div>
          )}

          <div>
            <Label>Ne kadar acil?</Label>
            <Segmented<Urgency>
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

          <label className="flex items-start gap-2 text-sm text-fg-2">
            <input type="checkbox" className="mt-0.5 size-4 accent-[var(--accent)]" checked={anonymous} onChange={(e) => setAnonymous(e.target.checked)} />
            <span>
              Kimliğim belediye personeline gösterilmesin <span className="text-muted">(takip ve bildirimler yine size gelir)</span>
            </span>
          </label>

          {!session ? (
            <InlineAuth />
          ) : (
            <>
              {submitError && <Notice tone="danger">{submitError}</Notice>}
              <div className="flex gap-2">
                <Button variant="secondary" size="lg" onClick={() => setStep(2)} disabled={submitting}>
                  <ArrowLeft className="size-4" /> Geri
                </Button>
                <Button className="flex-1" size="lg" onClick={() => void submit()} loading={submitting}>
                  Bildirimi gönder
                </Button>
              </div>
            </>
          )}
        </section>
      )}
    </div>
  );
}
