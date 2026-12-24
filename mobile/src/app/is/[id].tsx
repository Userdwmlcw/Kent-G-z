import { Sparkles } from "lucide-react-native";
import { useLocalSearchParams } from "expo-router";
import { Alert, View } from "react-native";
import { Coordinates } from "@/components/coordinates";
import { AuthImage } from "@/components/photos";
import { Button, Card, ErrorBox, Loading, Muted, Pill, Row, Screen, T } from "@/components/ui";
import { errorMessage } from "@/lib/api";
import { useAssign, useIssue, useSuggestions } from "@/lib/queries";
import { useSession } from "@/lib/session";
import { CHANNEL_LABEL, formatDate, LIFECYCLE, MOBILITY_LABEL, URGENCY } from "@/lib/style";
import { useTheme } from "@/lib/theme";

const DISPATCHERS = ["OPERATOR", "DEPT_MANAGER", "ADMIN"];
const DUTY = { AVAILABLE: "Sahada · müsait", ON_TASK: "Sahada · işte", OFF_DUTY: "Merkezde" } as const;

export default function IssueDetailScreen() {
  const { c } = useTheme();
  const { id } = useLocalSearchParams<{ id: string }>();
  const session = useSession();
  const q = useIssue(id);
  const open = q.data ? q.data.urgency !== "RESOLVED" : false;
  const canAssign = !!session && DISPATCHERS.includes(session.user.role) && open;
  const sugg = useSuggestions(id, canAssign);
  const assign = useAssign();

  if (q.isLoading) return <Loading />;
  if (q.error || !q.data) return <Screen><ErrorBox message={errorMessage(q.error)} onRetry={() => void q.refetch()} /></Screen>;
  const i = q.data;
  const ai = Math.max(0, ...i.reports.map((r) => r.aiUrgency ?? 0));
  const signals = [...new Map(i.reports.flatMap((r) => r.aiSignals ?? []).map((s) => [s.label, s])).values()];

  const doAssign = (teamId: string, teamName: string) =>
    assign.mutate(
      { issueId: i.id, teamId, version: i.version },
      { onSuccess: (r) => Alert.alert("Ekip yönlendirildi", `${teamName} ekibine iş emri gönderildi (${r.notifiedStaffCount} personel, ${r.notifiedCitizenCount} vatandaş bilgilendirildi).`) },
    );

  return (
    <Screen>
      <Card style={{ borderLeftWidth: 5, borderLeftColor: URGENCY[i.urgency].color }}>
        <T size={18} weight="800">{i.title}</T>
        <Muted>{i.trackingCode} · {CHANNEL_LABEL[i.originChannel]} · {i.department.name}</Muted>
        <Row gap={6}>
          <Pill label={URGENCY[i.urgency].label} color={URGENCY[i.urgency].color} solid />
          <Pill label={i.statusLabel} color={c.accent} />
          <Pill label={LIFECYCLE[i.lifecycle].label + (i.recurrenceIndex ? ` · ${i.recurrenceIndex + 1}. kez` : "")} color={LIFECYCLE[i.lifecycle].color} />
          {i.mobilityImpact ? <Pill label={MOBILITY_LABEL[i.mobilityImpact]} color={c.high} /> : null}
          {i.nearCriticalFacility ? <Pill label="Kritik tesis yakını" color={c.critical} /> : null}
          {i.weatherAlert ? <Pill label={i.weatherAlert.title} color={c.warning} /> : null}
        </Row>
        <Row>
          <Muted>Öncelik puanı {i.priorityScore.toFixed(0)}</Muted>
          <Muted>· {i.reportCount} bildirim</Muted>
          {i.assignedTeam ? <Muted>· {i.assignedTeam.name}</Muted> : null}
        </Row>
      </Card>

      {ai > 0 ? (
        <Card>
          <Row gap={6}><Sparkles size={16} color={c.accent} /><T weight="700">Akıllı değerlendirme · {ai}/10</T></Row>
          <Row gap={6}>{signals.map((s) => <Pill key={s.label} label={`+${s.points} ${s.label}`} color={c.high} />)}</Row>
        </Card>
      ) : null}

      {canAssign ? (
        <Card>
          <T weight="800">Ekip ata</T>
          <Muted>Sistem, sorunun kategorisine göre sorumlu birimin ekiplerini mesafe, iş yükü ve sahada olma durumuna göre sıralar. Önerilen ekip en üsttedir.</Muted>
          {sugg.isLoading ? <Loading label="Ekipler sıralanıyor…" /> : null}
          {sugg.error ? <ErrorBox message={errorMessage(sugg.error)} /> : null}
          {sugg.data?.suggestions.slice(0, 4).map((s) => (
            <View key={s.team.id} style={{ padding: 12, borderRadius: 12, borderWidth: s.recommended ? 2 : 1, borderColor: s.recommended ? c.resolved : c.border, gap: 4 }}>
              <Row>
                <T weight="700" style={{ flex: 1 }}>{s.team.name}</T>
                {s.recommended ? <Pill label="Önerilen" color={c.resolved} solid /> : null}
              </Row>
              <Muted>{DUTY[s.dutyStatus]}{s.distanceKm !== null ? ` · ${s.distanceKm} km` : ""}{s.etaMinutes !== null ? ` · ~${s.etaMinutes} dk` : ""} · {s.openTaskCount} açık iş</Muted>
              <Muted>{s.reasons.join(" · ")}</Muted>
              <Button
                title={i.assignedTeam?.id === s.team.id ? "Zaten bu ekipte" : "Bu ekibe gönder"}
                variant={s.recommended ? "success" : "secondary"}
                disabled={i.assignedTeam?.id === s.team.id}
                loading={assign.isPending && assign.variables?.teamId === s.team.id}
                onPress={() => doAssign(s.team.id, s.team.name)}
              />
            </View>
          ))}
          {assign.error ? <ErrorBox message={errorMessage(assign.error)} /> : null}
        </Card>
      ) : null}

      <Coordinates geo={i.geo} />
      {i.attachments.slice(0, 4).map((a) => (
        <View key={a.id} style={{ gap: 4 }}>
          <Muted>{a.kind === "AFTER" ? "Onarım sonrası" : a.kind === "BEFORE" ? "Onarım öncesi" : a.source ? CHANNEL_LABEL[a.source] : "Fotoğraf"} · {formatDate(a.createdAt)}</Muted>
          <AuthImage url={a.url} />
        </View>
      ))}

      <Card>
        <T weight="700">Bildirimler</T>
        {i.reports.slice(0, 6).map((r) => (
          <View key={r.id} style={{ gap: 2, paddingVertical: 4 }}>
            <T size={13}>{r.description ? `“${r.description}”` : "Açıklama yok"}</T>
            <Muted>{CHANNEL_LABEL[r.channel as keyof typeof CHANNEL_LABEL] ?? r.channel} · {formatDate(r.createdAt)}</Muted>
          </View>
        ))}
      </Card>

      <Card>
        <T weight="700">Tarihçe</T>
        {i.history.map((h) => (
          <Row key={`${h.to}-${h.at}`}>
            <T size={13} weight="600" style={{ flex: 1 }}>{h.label}</T>
            <Muted>{formatDate(h.at)}</Muted>
          </Row>
        ))}
      </Card>
    </Screen>
  );
}
