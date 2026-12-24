import { Lightbulb, Send, Truck } from "lucide-react-native";
import { useMemo, useState } from "react";
import { Alert, RefreshControl, View } from "react-native";
import { CityMap, containerMarker } from "@/components/map";
import { Button, Card, ErrorBox, Loading, Muted, Pill, Row, Screen, Segmented, Stat, T, Title } from "@/components/ui";
import { errorMessage } from "@/lib/api";
import { useContainers, useDispatchContainer, useWasteOverview } from "@/lib/queries";
import { useSession } from "@/lib/session";
import { CONTAINER_COLOR, CONTAINER_LABEL, relativeTime } from "@/lib/style";
import { useTheme } from "@/lib/theme";

export default function Waste() {
  const { c } = useTheme();
  const session = useSession();
  const overview = useWasteOverview();
  const containers = useContainers();
  const dispatch = useDispatchContainer();
  const [tab, setTab] = useState<"list" | "litter">("list");
  const [selected, setSelected] = useState<string | null>(null);
  const canAct = session?.user.role !== "ANALYST";
  const k = overview.data?.kpis;
  const list = useMemo(() => [...(containers.data ?? [])].sort((a, b) => b.fillPercent - a.fillPercent), [containers.data]);
  const markers = useMemo(() => list.map((x) => containerMarker(x, x.id === selected)), [list, selected]);
  const sel = list.find((x) => x.id === selected);

  return (
    <Screen onRefresh={<RefreshControl refreshing={containers.isRefetching} onRefresh={() => { void containers.refetch(); void overview.refetch(); }} />}>
      <Title eyebrow="Merkez" sub="Sensörler doluluğu anlık bildirir; dolunca veya taşmadan önce ekip otomatik gider">Akıllı atık</Title>
      {k ? (
        <Row>
          <Stat label="Dolu" value={k.full} color={c.critical} />
          <Stat label="Dolmak üzere" value={k.nearFull} color={c.high} />
          <Stat label="Açık görev" value={k.openTasks} />
        </Row>
      ) : null}
      {overview.error ? <ErrorBox message={errorMessage(overview.error)} /> : null}
      <View style={{ height: 260, borderRadius: 16, overflow: "hidden" }}>
        <CityMap markers={markers} onMarkerPress={setSelected} />
      </View>
      {sel ? (
        <Card style={{ borderColor: CONTAINER_COLOR[sel.state], borderWidth: 2 }}>
          <Row>
            <T weight="800" style={{ flex: 1 }}>{sel.code} · {sel.neighbourhood ?? ""}</T>
            <Pill label={CONTAINER_LABEL[sel.state]} color={CONTAINER_COLOR[sel.state]} solid />
          </Row>
          <View style={{ height: 10, borderRadius: 5, backgroundColor: c.surface3, overflow: "hidden" }}>
            <View style={{ width: `${sel.fillPercent}%`, height: 10, backgroundColor: CONTAINER_COLOR[sel.state] }} />
          </View>
          <Muted>
            %{sel.fillPercent} dolu{sel.fillRatePerHour ? ` · saatte %${sel.fillRatePerHour.toFixed(1)}` : ""}
            {sel.predictedFullAt && sel.state !== "FULL" ? ` · dolması ${relativeTime(sel.predictedFullAt)}` : ""}
            {sel.batteryPercent !== null ? ` · pil %${sel.batteryPercent}` : ""}
          </Muted>
          {sel.activeIssue ? (
            <Row gap={6}><Truck size={16} color={c.accent} /><Muted>Görevde: {sel.activeIssue.assignedTeam?.name ?? "atama bekliyor"} ({sel.activeIssue.trackingCode})</Muted></Row>
          ) : canAct ? (
            <Button
              title="Şimdi ekip gönder"
              icon={Send}
              loading={dispatch.isPending}
              onPress={() => dispatch.mutate(sel.id, { onSuccess: (r) => Alert.alert("Toplama görevi açıldı", `${r.report.issue.trackingCode} · ${r.assignment?.issue.assignedTeam?.name ?? "ekip ataması bekleniyor"}`) })}
            />
          ) : null}
          {dispatch.error ? <ErrorBox message={errorMessage(dispatch.error)} /> : null}
        </Card>
      ) : (
        <Muted>Ayrıntı için haritada bir konteynere dokunun.</Muted>
      )}
      <Segmented value={tab} onChange={setTab} options={[{ value: "list", label: "Konteynerler" }, { value: "litter", label: "Kirlilik noktaları" }]} />
      {containers.isLoading ? <Loading /> : null}
      {tab === "list"
        ? list.slice(0, 25).map((x) => (
            <Card key={x.id} onPress={() => setSelected(x.id)}>
              <Row>
                <T weight="700" style={{ flex: 1 }}>{x.code} · {x.neighbourhood ?? ""}</T>
                <T weight="800" color={CONTAINER_COLOR[x.state]}>%{x.fillPercent}</T>
              </Row>
              <Muted>{x.activeIssue ? `Görevde: ${x.activeIssue.assignedTeam?.name ?? "atama bekliyor"}` : CONTAINER_LABEL[x.state]}</Muted>
            </Card>
          ))
        : (overview.data?.hotspots ?? []).map((h) => (
            <Card key={`${h.latitude}-${h.longitude}`}>
              <Row>
                <Pill label={h.kind === "NO_CONTAINER" ? "Konteyner yok" : "Konteyner çevresi"} color={h.kind === "NO_CONTAINER" ? c.recurring : c.high} solid />
                <T weight="700" style={{ flex: 1 }}>{h.label}</T>
              </Row>
              <Muted>{h.neighbourhood ?? "—"} · {h.litterReports} kirlilik bildirimi</Muted>
              <Row gap={6} style={{ flexWrap: "nowrap", alignItems: "flex-start" }}><Lightbulb size={15} color={c.warning} /><T size={13} style={{ flex: 1 }}>{h.recommendation}</T></Row>
            </Card>
          ))}
    </Screen>
  );
}
