import { CircleCheck, CircleX, Plane } from "lucide-react-native";
import { useState } from "react";
import { Alert, RefreshControl, View } from "react-native";
import { AuthImage } from "@/components/photos";
import { Button, Card, Empty, ErrorBox, Loading, Muted, Pill, Row, Screen, Segmented, T, Title } from "@/components/ui";
import { errorMessage } from "@/lib/api";
import { rankTeams, useCategories, useDetections, useDrones, useReviewDetection } from "@/lib/queries";
import { useSession } from "@/lib/session";
import { formatDate, relativeTime } from "@/lib/style";
import { useTheme } from "@/lib/theme";
import type { DetectionStatus, DroneDetectionItem } from "@/lib/types";

const DRONE_STATUS = { IN_FLIGHT: "Uçuşta", IDLE: "Hazır", CHARGING: "Şarjda", MAINTENANCE: "Bakımda", OFFLINE: "Bağlantı yok" } as const;

export default function Drones() {
  const { c } = useTheme();
  const session = useSession();
  const drones = useDrones();
  const [status, setStatus] = useState<DetectionStatus>("PENDING_REVIEW");
  const detections = useDetections(status);
  const categories = useCategories();
  const review = useReviewDetection();
  const canAct = session?.user.role !== "ANALYST";

  /** Onay: tespitin kategorisine ve konumuna göre önerilen ekip bulunur ve iş ona gönderilir */
  const confirm = async (d: DroneDetectionItem) => {
    const cat = categories.data?.find((x) => x.code === d.categoryCode);
    let teamId: string | undefined;
    let teamName = "atamasız";
    if (cat) {
      const ranked = await rankTeams(cat.id, d.latitude, d.longitude).catch(() => []);
      const best = ranked.find((r) => r.recommended);
      teamId = best?.team.id;
      teamName = best?.team.name ?? teamName;
    }
    review.mutate({ id: d.id, action: "confirm", teamId }, { onSuccess: () => Alert.alert("Tespit işe dönüştürüldü", `Önerilen ekip: ${teamName}`) });
  };

  return (
    <Screen onRefresh={<RefreshControl refreshing={detections.isRefetching} onRefresh={() => { void detections.refetch(); void drones.refetch(); }} />}>
      <Title eyebrow="Merkez" sub="Kuşbakışı tespitler operatör onayıyla işe dönüşür">Drone gözetimi</Title>
      <Row>
        {(drones.data ?? []).map((d) => (
          <Card key={d.id} style={{ flex: 1, minWidth: 100 }}>
            <Row gap={6}><Plane size={16} color={c.accent} /><T weight="700">{d.name}</T></Row>
            <Muted>{DRONE_STATUS[d.status]} · %{d.batteryPercent ?? "?"}</Muted>
          </Card>
        ))}
      </Row>
      <Segmented value={status} onChange={setStatus} options={[{ value: "PENDING_REVIEW", label: "İnceleme" }, { value: "CONFIRMED", label: "Onaylanan" }, { value: "DISMISSED", label: "Elenen" }]} />
      {detections.isLoading ? <Loading /> : null}
      {detections.error ? <ErrorBox message={errorMessage(detections.error)} onRetry={() => void detections.refetch()} /> : null}
      {detections.data && detections.data.length === 0 ? <Empty title="Kayıt yok" text={status === "PENDING_REVIEW" ? "Yeni hava görüntüleri geldiğinde burada listelenir." : undefined} icon={Plane} /> : null}
      {review.error ? <ErrorBox message={errorMessage(review.error)} /> : null}
      {detections.data?.map((d) => (
        <Card key={d.id}>
          <Row>
            <T weight="800" style={{ flex: 1 }}>{d.typeLabel}</T>
            <Pill label={`Güven %${Math.round(d.confidence * 100)}`} color={c.high} solid />
          </Row>
          <Muted>{d.drone.name} · {d.mission ?? "görev dışı"} · {relativeTime(d.detectedAt)}</Muted>
          {d.imageUrl ? <AuthImage url={d.imageUrl} height={180} /> : null}
          {d.issue ? <Muted>İş: {d.issue.trackingCode}{d.issue.assignedTeam ? ` · ${d.issue.assignedTeam.name}` : ""}{d.autoConfirmed ? " · otomatik onay" : ""}</Muted> : null}
          {d.status === "PENDING_REVIEW" && canAct ? (
            <View style={{ flexDirection: "row", gap: 8 }}>
              <Button title="Onayla ve gönder" icon={CircleCheck} variant="success" style={{ flex: 1 }} loading={review.isPending && review.variables?.id === d.id && review.variables.action === "confirm"} onPress={() => void confirm(d)} />
              <Button title="Yanlış alarm" icon={CircleX} variant="secondary" loading={review.isPending && review.variables?.id === d.id && review.variables.action === "dismiss"} onPress={() => review.mutate({ id: d.id, action: "dismiss" })} />
            </View>
          ) : null}
          <Muted>{formatDate(d.detectedAt)}</Muted>
        </Card>
      ))}
    </Screen>
  );
}
