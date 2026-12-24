import { router } from "expo-router";
import { useMemo, useState } from "react";
import { RefreshControl } from "react-native";
import { IssueCard } from "@/components/issue-card";
import { Empty, ErrorBox, Loading, Row, Screen, Segmented, Stat, Title } from "@/components/ui";
import { errorMessage } from "@/lib/api";
import { useIssues } from "@/lib/queries";
import { URGENCY } from "@/lib/style";
import { useTheme } from "@/lib/theme";

type Filter = "open" | "critical" | "unassigned" | "resolved";

export default function Issues() {
  const { c } = useTheme();
  const q = useIssues();
  const [filter, setFilter] = useState<Filter>("open");
  const items = useMemo(() => {
    const all = [...(q.data?.items ?? [])].sort((a, b) => URGENCY[a.urgency].rank - URGENCY[b.urgency].rank || b.priorityScore - a.priorityScore);
    if (filter === "resolved") return all.filter((i) => i.urgency === "RESOLVED");
    const open = all.filter((i) => i.urgency !== "RESOLVED");
    if (filter === "critical") return open.filter((i) => i.urgency === "CRITICAL" || i.urgency === "HIGH");
    if (filter === "unassigned") return open.filter((i) => !i.assignedTeam);
    return open;
  }, [q.data, filter]);
  const open = (q.data?.items ?? []).filter((i) => i.urgency !== "RESOLVED");
  return (
    <Screen onRefresh={<RefreshControl refreshing={q.isRefetching} onRefresh={() => void q.refetch()} />}>
      <Title eyebrow="Merkez" sub="Canlı bildirim akışı · Erzurum">Komuta merkezi</Title>
      <Row>
        <Stat label="Açık iş" value={open.length} />
        <Stat label="Kritik" value={open.filter((i) => i.urgency === "CRITICAL").length} color={c.critical} />
        <Stat label="SLA aşımı" value={q.data?.summary.slaBreached ?? 0} color={c.warning} />
      </Row>
      <Segmented value={filter} onChange={setFilter} options={[{ value: "open", label: "Açık" }, { value: "critical", label: "Acil" }, { value: "unassigned", label: "Atanmamış" }, { value: "resolved", label: "Çözülen" }]} />
      {q.isLoading ? <Loading /> : null}
      {q.error ? <ErrorBox message={errorMessage(q.error)} onRetry={() => void q.refetch()} /> : null}
      {q.data && items.length === 0 ? <Empty title="Bu filtrede kayıt yok" /> : null}
      {items.slice(0, 80).map((i) => (
        <IssueCard
          key={i.id} title={i.title} code={i.trackingCode} group={i.category.group} status={i.status} urgency={i.urgency} lifecycle={i.lifecycle}
          when={i.lastReportedAt} team={i.assignedTeam?.name} mobility={i.mobilityImpact} slaBreached={i.slaBreached} urgencyScore={i.urgencyScore}
          onPress={() => router.push(`/is/${i.id}`)}
        />
      ))}
    </Screen>
  );
}
