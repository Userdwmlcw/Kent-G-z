import { CircleDot, CirclePause, ClipboardList, Radio } from "lucide-react-native";
import { router } from "expo-router";
import { RefreshControl } from "react-native";
import { IssueCard } from "@/components/issue-card";
import { Card, Empty, ErrorBox, Loading, Muted, Pill, Row, Screen, Segmented, T, Title } from "@/components/ui";
import { errorMessage } from "@/lib/api";
import { useFieldStatus, useMyTasks, useSetDuty } from "@/lib/queries";
import { useTheme } from "@/lib/theme";

export default function Tasks() {
  const { c } = useTheme();
  const status = useFieldStatus();
  const tasks = useMyTasks();
  const duty = useSetDuty();
  const team = status.data?.teams[0];
  const onDuty = team ? team.dutyStatus !== "OFF_DUTY" : false;
  return (
    <Screen onRefresh={<RefreshControl refreshing={tasks.isRefetching} onRefresh={() => { void tasks.refetch(); void status.refetch(); }} />}>
      <Title eyebrow="Saha ekibi" sub={team ? `${team.name} · ${team.department}` : "Saha ekibi"}>Görevlerim</Title>
      {team ? (
        <Card>
          <Row>
            <T weight="700" style={{ flex: 1 }}>Vardiya durumu</T>
            {team.isInField ? <Pill label="Konum paylaşılıyor" icon={Radio} color={c.resolved} /> : <Pill label="Merkezde" color={c.muted} />}
          </Row>
          <Segmented
            value={onDuty ? "on" : "off"}
            onChange={(v) => duty.mutate(v === "on" ? "AVAILABLE" : "OFF_DUTY")}
            options={[{ value: "on", label: "Sahadayım", icon: CircleDot }, { value: "off", label: "Vardiya dışı", icon: CirclePause }]}
          />
          <Muted>Sahadayken yakınınızdaki yeni işler önce size yönlendirilir.</Muted>
        </Card>
      ) : null}
      {status.error ? <ErrorBox message={errorMessage(status.error)} /> : null}
      {tasks.isLoading ? <Loading /> : null}
      {tasks.error ? <ErrorBox message={errorMessage(tasks.error)} onRetry={() => void tasks.refetch()} /> : null}
      {tasks.data && tasks.data.length === 0 ? <Empty title="Atanmış işiniz yok" text="Yeni iş atandığında burada ve bildirimlerde görünecek." icon={ClipboardList} /> : null}
      {tasks.data?.map((t) => (
        <IssueCard
          key={t.id} title={t.title} code={t.trackingCode} group={t.category.group} status={t.status} urgency={t.urgency} lifecycle={t.lifecycle}
          when={t.assignedAt} mobility={t.mobilityImpact} slaBreached={t.slaBreached} onPress={() => router.push(`/gorev/${t.id}`)}
        />
      ))}
    </Screen>
  );
}
