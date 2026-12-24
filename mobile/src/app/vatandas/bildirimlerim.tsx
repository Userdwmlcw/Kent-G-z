import { RefreshControl } from "react-native";
import { Card, Empty, ErrorBox, Loading, Muted, Pill, Row, Screen, T, Title } from "@/components/ui";
import { errorMessage } from "@/lib/api";
import { useMyReports } from "@/lib/queries";
import { relativeTime, STATUS_LABEL } from "@/lib/style";
import { useTheme } from "@/lib/theme";

export default function MyReports() {
  const { c } = useTheme();
  const q = useMyReports();
  return (
    <Screen onRefresh={<RefreshControl refreshing={q.isRefetching} onRefresh={() => void q.refetch()} />}>
      <Title eyebrow="Vatandaş" sub="Gönderdiğiniz bildirimler ve son durumları">Bildirimlerim</Title>
      {q.isLoading ? <Loading /> : null}
      {q.error ? <ErrorBox message={errorMessage(q.error)} onRetry={() => void q.refetch()} /> : null}
      {q.data && q.data.length === 0 ? <Empty title="Henüz bildiriminiz yok" text="Bildir sekmesinden ilk bildiriminizi yapın." /> : null}
      {q.data?.map((r) => {
        const done = r.issue.status === "RESOLVED" || r.issue.status === "CLOSED";
        return (
          <Card key={r.id}>
            <Row>
              <T weight="700" style={{ flex: 1 }} numberOfLines={1}>{r.issue.category.nameTr}</T>
              <Pill label={STATUS_LABEL[r.issue.status]} color={done ? c.resolved : c.accent} solid={done} />
            </Row>
            <Muted>{r.issue.trackingCode} · {relativeTime(r.createdAt)}{r.wasMerged ? " · mevcut kayda eklendi" : ""}</Muted>
            <Muted>{r.issue.reportCount} kişi bildirdi</Muted>
          </Card>
        );
      })}
    </Screen>
  );
}
