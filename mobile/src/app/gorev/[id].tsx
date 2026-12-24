import { Check, CircleCheck, Play } from "lucide-react-native";
import { router, useLocalSearchParams } from "expo-router";
import { useState } from "react";
import { Alert, Pressable } from "react-native";
import { Coordinates } from "@/components/coordinates";
import { appendPhoto, AuthImage, PhotoPicker, type Photo } from "@/components/photos";
import { Button, Card, Empty, ErrorBox, Field, Loading, Muted, Pill, Row, Screen, T } from "@/components/ui";
import { errorMessage } from "@/lib/api";
import { useMyTasks, useResolveTask, useStartTask } from "@/lib/queries";
import { ACTION_LABEL, actionsForCategory, CHANNEL_LABEL, MOBILITY_LABEL, STATUS_LABEL, URGENCY } from "@/lib/style";
import { useTheme } from "@/lib/theme";
import type { ResolutionAction } from "@/lib/types";

export default function TaskDetail() {
  const { c } = useTheme();
  const { id } = useLocalSearchParams<{ id: string }>();
  const tasks = useMyTasks();
  const start = useStartTask();
  const resolve = useResolveTask();
  const [note, setNote] = useState("");
  const [after, setAfter] = useState<Photo[]>([]);
  const [before, setBefore] = useState<Photo[]>([]);
  const [actions, setActions] = useState<ResolutionAction[]>([]);

  if (tasks.isLoading) return <Loading />;
  const t = tasks.data?.find((x) => x.id === id);
  if (!t) return <Screen><Empty title="Görev bulunamadı" text="Görev kapatılmış veya başka ekibe aktarılmış olabilir." /></Screen>;

  const winter = t.category.winterOps;
  const noteLen = note.trim().length;
  const missing = [
    noteLen < 10 ? `Çözüm notu en az 10 karakter olmalı (şu an ${noteLen}).` : null,
    after.length === 0 ? "Onarım sonrası fotoğraf ekleyin (Fotoğraf çek veya Galeri)." : null,
    winter && actions.length === 0 ? "Yapılan müdahaleyi seçin (ör. Tuzlama)." : null,
  ].filter((x): x is string => x !== null);

  const doResolve = () => {
    if (missing.length) {
      Alert.alert("İşi kapatmak için", missing.map((m) => `• ${m}`).join("\n"));
      return;
    }
    const form = new FormData();
    form.append("resolutionNote", note.trim());
    form.append("expectedVersion", String(t.version));
    if (actions.length) form.append("actions", actions.join(","));
    after.forEach((p) => appendPhoto(form, "afterPhotos", p));
    before.forEach((p) => appendPhoto(form, "beforePhotos", p));
    resolve.mutate(
      { id: t.id, form },
      {
        onSuccess: (r) => {
          Alert.alert("Onarım tamamlandı", `${r.issue.trackingCode} çözüldü. Bildirim yapan vatandaşlara haber verildi.`);
          router.back();
        },
      },
    );
  };

  return (
    <Screen>
      <Card style={{ borderLeftWidth: 5, borderLeftColor: URGENCY[t.urgency].color }}>
        <T size={18} weight="800">{t.title}</T>
        <Muted>{t.trackingCode} · {CHANNEL_LABEL[t.originChannel]} · {t.reportCount} bildirim</Muted>
        <Row gap={6}>
          <Pill label={URGENCY[t.urgency].label} color={URGENCY[t.urgency].color} solid />
          <Pill label={STATUS_LABEL[t.status]} color={c.accent} />
          {t.mobilityImpact ? <Pill label={MOBILITY_LABEL[t.mobilityImpact]} color={c.high} /> : null}
          {t.slaBreached ? <Pill label="SLA aşıldı" color={c.critical} /> : null}
        </Row>
        {t.description ? <T>{t.description}</T> : null}
        {t.addressText ? <Muted>{t.addressText}</Muted> : null}
      </Card>
      {t.photoUrls.map((u) => <AuthImage key={u} url={u} />)}
      <Coordinates geo={t.geo} />

      {t.status === "ASSIGNED" || t.status === "ON_HOLD" ? (
        <Button title="İşe başla" icon={Play} onPress={() => start.mutate({ id: t.id, version: t.version })} loading={start.isPending} />
      ) : null}
      {start.error ? <ErrorBox message={errorMessage(start.error)} /> : null}

      <Card>
        <T weight="800">Onarım tamamlandı</T>
        {winter ? (
          <>
            <Muted>Yapılan müdahale (zorunlu)</Muted>
            <Row gap={6}>
              {actionsForCategory(t.category.code).map((a) => {
                const on = actions.includes(a);
                return (
                  <Pressable key={a} onPress={() => setActions(on ? actions.filter((x) => x !== a) : [...actions, a])} style={{ paddingVertical: 8, paddingHorizontal: 10, borderRadius: 10, borderWidth: 1.5, borderColor: on ? c.resolved : c.border, backgroundColor: on ? `${c.resolved}22` : undefined }}>
                    <Row gap={4}>{on ? <Check size={14} color={c.resolved} strokeWidth={3} /> : null}<T size={13}>{ACTION_LABEL[a]}</T></Row>
                  </Pressable>
                );
              })}
            </Row>
          </>
        ) : null}
        <Field label={noteLen >= 10 ? "Çözüm notu (tamam)" : `Çözüm notu (en az 10 karakter · ${noteLen}/10)`} value={note} onChangeText={setNote} multiline style={{ minHeight: 80, textAlignVertical: "top" }} placeholder="Örn. Çukur kesilerek sıcak asfaltla yamandı." />
        <Muted>Onarım sonrası fotoğraf (zorunlu)</Muted>
        <PhotoPicker photos={after} onChange={setAfter} max={3} />
        <Muted>Öncesi fotoğraf (isteğe bağlı)</Muted>
        <PhotoPicker photos={before} onChange={setBefore} max={2} />
        {resolve.error ? <ErrorBox message={errorMessage(resolve.error)} /> : null}
        {missing.map((m) => <Muted key={m}>• {m}</Muted>)}
        <Button title="İşi kapat" icon={CircleCheck} variant={missing.length ? "secondary" : "success"} onPress={doResolve} loading={resolve.isPending} />
      </Card>
    </Screen>
  );
}
