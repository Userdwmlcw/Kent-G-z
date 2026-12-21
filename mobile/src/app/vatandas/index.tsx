import * as Location from "expo-location";
import { useEffect, useMemo, useRef, useState } from "react";
import { Alert, Pressable, View } from "react-native";
import { CityMap, pickMarker, type CityMapHandle } from "@/components/map";
import { appendPhoto, PhotoPicker, type Photo } from "@/components/photos";
import { Button, Card, ErrorBox, Field, Muted, Pill, Row, Screen, Segmented, T, Title } from "@/components/ui";
import { errorMessage } from "@/lib/api";
import { useCategories, useCreateReport, useTriage } from "@/lib/queries";
import { GROUP_EMOJI, GROUP_LABEL, MOBILITY_LABEL } from "@/lib/style";
import { useTheme } from "@/lib/theme";
import type { CategoryGroup, CreateReportResult, MobilityImpact } from "@/lib/types";

const LEVEL_COLOR = { LOW: "#64748b", MEDIUM: "#2563eb", HIGH: "#ea580c", CRITICAL: "#dc2626" } as const;
const LEVEL_LABEL = { LOW: "Düşük", MEDIUM: "Orta", HIGH: "Yüksek", CRITICAL: "Kritik" } as const;
// Sensör/otomasyon kategorisi vatandaşa gösterilmez
const HIDDEN = new Set(["WASTE.CONTAINER_FULL"]);

type Point = { latitude: number; longitude: number; accuracy?: number };

function useDebounced<T>(value: T, ms: number): T {
  const [v, setV] = useState(value);
  useEffect(() => {
    const t = setTimeout(() => setV(value), ms);
    return () => clearTimeout(t);
  }, [value, ms]);
  return v;
}

export default function ReportScreen() {
  const { c } = useTheme();
  const categories = useCategories();
  const create = useCreateReport();
  const [point, setPoint] = useState<Point | null>(null);
  const [locating, setLocating] = useState(false);
  const [group, setGroup] = useState<CategoryGroup | null>(null);
  const [categoryId, setCategoryId] = useState<string | null>(null);
  const [description, setDescription] = useState("");
  const [urgency, setUrgency] = useState<"1" | "2" | "3">("2");
  const [mobility, setMobility] = useState<MobilityImpact | null>(null);
  const [photos, setPhotos] = useState<Photo[]>([]);
  const [result, setResult] = useState<CreateReportResult | null>(null);
  const mapRef = useRef<CityMapHandle>(null);
  const pickMarkers = useMemo(() => (point ? [pickMarker(point.latitude, point.longitude)] : []), [point]);

  const visible = useMemo(() => (categories.data ?? []).filter((x) => !HIDDEN.has(x.code)), [categories.data]);
  const groups = useMemo(() => [...new Set(visible.map((x) => x.group))], [visible]);
  const category = visible.find((x) => x.id === categoryId) ?? null;
  const debounced = useDebounced(description, 600);
  const triage = useTriage(categoryId ? { categoryId, text: debounced, latitude: point?.latitude, longitude: point?.longitude } : null);

  const locate = async () => {
    setLocating(true);
    try {
      const perm = await Location.requestForegroundPermissionsAsync();
      if (!perm.granted) {
        Alert.alert("Konum izni", "Haritaya dokunarak da konum seçebilirsiniz.");
        return;
      }
      const apply = (pos: Location.LocationObject) => {
        setPoint({ latitude: pos.coords.latitude, longitude: pos.coords.longitude, accuracy: pos.coords.accuracy ?? undefined });
        mapRef.current?.flyTo(pos.coords.latitude, pos.coords.longitude, 17);
      };
      // Önce telefonun bildiği son konum (anında), sonra taze GPS ölçümü; kapalı alanda GPS takılırsa 12 sn'de vazgeçilir
      const last = await Location.getLastKnownPositionAsync({ maxAge: 5 * 60_000 }).catch(() => null);
      if (last) apply(last);
      const fresh = await Promise.race([
        Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced }),
        new Promise<null>((resolve) => setTimeout(() => resolve(null), 12_000)),
      ]);
      if (fresh) apply(fresh);
      else if (!last) Alert.alert("Konum bulunamadı", "GPS sinyali alınamadı. Haritada sorunun olduğu yere dokunarak konum seçin.");
    } catch (e) {
      Alert.alert("Konum alınamadı", errorMessage(e));
    } finally {
      setLocating(false);
    }
  };

  const missing = [!point ? "Haritaya dokunarak veya “Konumumu kullan” ile konum seçin." : null, !categoryId ? (group ? "Listeden sorunun alt başlığını seçin (ör. “Su borusu patlağı”)." : "Sorun türünü ve alt başlığını seçin.") : null].filter(
    (x): x is string => x !== null,
  );

  const submit = () => {
    if (!point || !categoryId) {
      Alert.alert("Eksik bilgi", missing.map((m) => `• ${m}`).join("\n"));
      return;
    }
    const form = new FormData();
    form.append("categoryId", categoryId);
    form.append("latitude", String(point.latitude));
    form.append("longitude", String(point.longitude));
    form.append("channel", "PWA");
    form.append("citizenUrgency", urgency);
    form.append("locationSource", point.accuracy !== undefined ? "GPS" : "MAP_PICK");
    if (point.accuracy !== undefined) form.append("locationAccuracyM", String(Math.round(point.accuracy)));
    if (description.trim()) form.append("description", description.trim());
    if (mobility && category?.winterOps) form.append("mobilityImpact", mobility);
    photos.forEach((p) => appendPhoto(form, "photos", p));
    const key = `m-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
    create.mutate({ form, key }, { onSuccess: setResult });
  };

  const reset = () => {
    setResult(null);
    setPoint(null);
    setGroup(null);
    setCategoryId(null);
    setDescription("");
    setPhotos([]);
    setMobility(null);
    create.reset();
  };

  if (result) {
    const merged = result.outcome !== "CREATED";
    return (
      <Screen>
        <Card style={{ alignItems: "center", gap: 10, paddingVertical: 24 }}>
          <T size={44}>{merged ? "🤝" : "✅"}</T>
          <T size={18} weight="800">{merged ? "Bildiriminiz mevcut kayda eklendi" : "Bildiriminiz alındı"}</T>
          <Muted size={13}>Takip kodu</Muted>
          <T size={24} weight="800" color={c.accent}>{result.issue.trackingCode}</T>
          {merged && result.merge ? <Muted>Aynı sorun {Math.round(result.merge.distanceM)} m yakında zaten bildirilmiş; toplam {result.issue.reportCount} bildirim.</Muted> : null}
          {result.recurrence ? <Pill label={`Tekrarlayan sorun · önceki ${result.recurrence.previousTrackingCode}`} color={c.recurring} /> : null}
          {result.nearbyFieldStaffNotified > 0 ? <Muted>Yakındaki {result.nearbyFieldStaffNotified} saha personeline anında iletildi.</Muted> : null}
        </Card>
        <Button title="Yeni bildirim" onPress={reset} />
      </Screen>
    );
  }

  return (
    <Screen>
      <Title sub="Konum, kategori ve fotoğrafla birkaç saniyede bildirin">Sorun bildir</Title>

      <Card>
        <T weight="700" color={point ? c.resolved : undefined}>1 · Konum{point ? " ✓" : ""}</T>
        <View style={{ height: 220, borderRadius: 12, overflow: "hidden" }}>
          <CityMap
            ref={mapRef}
            showUser
            markers={pickMarkers}
            onMapPress={(latitude, longitude) => setPoint({ latitude, longitude })}
            onMarkerDrag={(_id, latitude, longitude) => setPoint({ latitude, longitude })}
          />
        </View>
        <Button title="📍 Konumumu kullan" variant="secondary" loading={locating} onPress={() => void locate()} />
        <Muted>{point ? `${point.latitude.toFixed(5)}, ${point.longitude.toFixed(5)}${point.accuracy ? ` · ±${Math.round(point.accuracy)} m` : " · haritadan seçildi"}` : "Haritaya dokunun veya GPS kullanın. İşareti sürükleyerek düzeltebilirsiniz."}</Muted>
      </Card>

      <Card>
        <T weight="700" color={categoryId ? c.resolved : undefined}>2 · Ne tür bir sorun?{categoryId ? " ✓" : ""}</T>
        <Row>
          {groups.map((g) => (
            <Pressable key={g} onPress={() => { setGroup(g); setCategoryId(null); }} style={{ paddingVertical: 10, paddingHorizontal: 12, borderRadius: 12, borderWidth: 1.5, borderColor: group === g ? c.accent : c.border, backgroundColor: group === g ? c.accentSoft : c.surface2 }}>
              <T weight="600">{GROUP_EMOJI[g]} {GROUP_LABEL[g]}</T>
            </Pressable>
          ))}
        </Row>
        {group ? (
          <View style={{ gap: 6 }}>
            {!categoryId ? <T size={13} weight="600" color={c.high}>↓ Şimdi aşağıdan sorunu seçin</T> : null}
            {visible.filter((x) => x.group === group).map((x) => (
              <Pressable key={x.id} onPress={() => setCategoryId(x.id)} style={{ padding: 12, borderRadius: 10, borderWidth: 1.5, borderColor: categoryId === x.id ? c.accent : c.border }}>
                <T weight={categoryId === x.id ? "700" : "500"}>{x.nameTr}</T>
              </Pressable>
            ))}
          </View>
        ) : null}
      </Card>

      {category ? (
        <Card>
          <T weight="700">3 · Ayrıntılar</T>
          <Field label="Açıklama" value={description} onChangeText={setDescription} multiline numberOfLines={4} style={{ minHeight: 96, textAlignVertical: "top" }} placeholder="Örn. Okul önündeki çukur derin, dün bir çocuk düştü" maxLength={2000} />
          {triage.data ? (
            <View style={{ gap: 6, padding: 10, borderRadius: 12, backgroundColor: c.surface2 }}>
              <Row>
                <T weight="700">✦ Akıllı ön değerlendirme</T>
                <Pill label={`${triage.data.urgency.score}/10 · ${LEVEL_LABEL[triage.data.urgency.level]}`} color={LEVEL_COLOR[triage.data.urgency.level]} solid />
              </Row>
              <Row gap={6}>
                {triage.data.urgency.signals.map((s) => <Pill key={s.label} label={`${s.points > 0 ? "+" : ""}${s.points} ${s.label}`} color={c.high} />)}
              </Row>
              {triage.data.suggestedCategory ? (
                <Pressable onPress={() => { const s = triage.data?.suggestedCategory; if (s) { setCategoryId(s.id); setGroup(visible.find((x) => x.id === s.id)?.group ?? group); } }}>
                  <T color={c.accent} weight="600">Önerilen kategori: {triage.data.suggestedCategory.nameTr} → değiştir</T>
                </Pressable>
              ) : null}
              {triage.data.duplicates.filter((d) => d.likely).slice(0, 2).map((d) => (
                <Muted key={d.issueId}>Yakında benzer kayıt: {d.trackingCode} · {d.distanceM} m</Muted>
              ))}
            </View>
          ) : null}
          <Muted>Aciliyet</Muted>
          <Segmented value={urgency} onChange={setUrgency} options={[{ value: "1", label: "Düşük" }, { value: "2", label: "Normal" }, { value: "3", label: "Acil" }]} />
          {category.winterOps ? (
            <>
              <Muted>Ulaşıma etkisi</Muted>
              <Row gap={6}>
                {(Object.keys(MOBILITY_LABEL) as MobilityImpact[]).map((m) => (
                  <Pressable key={m} onPress={() => setMobility(mobility === m ? null : m)} style={{ paddingVertical: 8, paddingHorizontal: 10, borderRadius: 10, borderWidth: 1.5, borderColor: mobility === m ? c.high : c.border }}>
                    <T size={13}>{MOBILITY_LABEL[m]}</T>
                  </Pressable>
                ))}
              </Row>
            </>
          ) : null}
          <Muted>Fotoğraf (en fazla 3)</Muted>
          <PhotoPicker photos={photos} onChange={setPhotos} />
        </Card>
      ) : null}

      {create.error ? <ErrorBox message={errorMessage(create.error)} /> : null}
      {missing.length ? (
        <View style={{ gap: 2 }}>
          {missing.map((m) => <Muted key={m}>• {m}</Muted>)}
        </View>
      ) : null}
      <Button title="Bildirimi gönder" onPress={submit} loading={create.isPending} variant={missing.length ? "secondary" : "primary"} />
      <Muted>Acil durumlarda (yangın, yaralanmalı kaza) lütfen 112’yi arayın.</Muted>
    </Screen>
  );
}
