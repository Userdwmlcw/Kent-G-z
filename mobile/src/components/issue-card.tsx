import { Clock, RotateCw, Sparkles } from "lucide-react-native";
import { GROUP_ICON, IconBox } from "./icons";
import { View } from "react-native";
import { LIFECYCLE, MOBILITY_LABEL, relativeTime, STATUS_LABEL, URGENCY } from "@/lib/style";
import { useTheme } from "@/lib/theme";
import type { CategoryGroup, IssueLifecycle, IssueStatus, IssueUrgency, MobilityImpact } from "@/lib/types";
import { Card, Muted, Pill, Row, T } from "./ui";

export function IssueCard(props: {
  title: string; code: string; group: CategoryGroup; status: IssueStatus; urgency: IssueUrgency; lifecycle: IssueLifecycle; when: string | null;
  team?: string | null; mobility?: MobilityImpact | null; slaBreached?: boolean; urgencyScore?: number | null; onPress: () => void;
}) {
  const { c } = useTheme();
  return (
    <Card onPress={props.onPress} style={{ borderLeftWidth: 4, borderLeftColor: URGENCY[props.urgency].color }}>
      <Row gap={12} style={{ flexWrap: "nowrap" }}>
        <IconBox icon={GROUP_ICON[props.group]} color={URGENCY[props.urgency].color} size={38} />
        <View style={{ flex: 1 }}>
          <T weight="700" numberOfLines={1}>{props.title}</T>
          <Muted numberOfLines={1}>{props.code}{props.when ? ` · ${relativeTime(props.when)}` : ""}{props.team ? ` · ${props.team}` : ""}</Muted>
        </View>
      </Row>
      <Row gap={6}>
        <Pill label={URGENCY[props.urgency].label} color={URGENCY[props.urgency].color} solid={props.urgency === "CRITICAL"} />
        <Pill label={STATUS_LABEL[props.status]} color={c.muted} />
        {props.lifecycle === "RECURRING" ? <Pill label="Tekrarlayan" icon={RotateCw} color={LIFECYCLE.RECURRING.color} /> : null}
        {props.mobility ? <Pill label={MOBILITY_LABEL[props.mobility]} color={c.high} /> : null}
        {props.urgencyScore && props.urgencyScore >= 7 ? <Pill label={`Aciliyet ${props.urgencyScore}/10`} icon={Sparkles} color={c.high} /> : null}
        {props.slaBreached ? <Pill label="SLA aşıldı" icon={Clock} color={c.critical} /> : null}
      </Row>
    </Card>
  );
}
