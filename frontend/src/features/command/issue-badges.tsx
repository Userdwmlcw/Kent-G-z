import { Cpu, Footprints, Plane, RotateCcw, ShieldCheck, Video } from "lucide-react";
import { Badge, Dot } from "@/components/ui/badge";
import { CHANNEL, LIFECYCLE, MOBILITY, URGENCY } from "@/lib/issue-style";
import type { IssueLifecycle, IssueUrgency, MobilityImpact, ReportChannel } from "@/lib/types";

export function UrgencyBadge({ urgency }: { urgency: IssueUrgency }) {
  return (
    <Badge color={URGENCY[urgency].cssVar}>
      <Dot color={URGENCY[urgency].cssVar} className="size-1.5" />
      {URGENCY[urgency].label}
    </Badge>
  );
}

export function LifecycleBadge({ lifecycle, recurrenceIndex }: { lifecycle: IssueLifecycle; recurrenceIndex?: number }) {
  return (
    <Badge color={LIFECYCLE[lifecycle].cssVar}>
      {lifecycle === "RECURRING" && <RotateCcw className="size-3" />}
      {LIFECYCLE[lifecycle].short}
      {lifecycle === "RECURRING" && recurrenceIndex ? ` · ${recurrenceIndex + 1}. kez` : ""}
    </Badge>
  );
}

/** Kış: ulaşım etkisi */
export function MobilityBadge({ impact, short = false }: { impact: MobilityImpact; short?: boolean }) {
  return (
    <Badge color={MOBILITY[impact].cssVar} title={MOBILITY[impact].label}>
      <Footprints className="size-3" />
      {short ? MOBILITY[impact].short : MOBILITY[impact].label}
    </Badge>
  );
}

/** Kaydı açan kanal — yalnızca merkez kaynaklı kayıtlarda gösterilir */
export function OriginBadge({ channel }: { channel: ReportChannel }) {
  if (!CHANNEL[channel].staff) return null;
  return (
    <Badge color="var(--accent)">
      {channel === "CAMERA" ? (
        <Video className="size-3" />
      ) : channel === "DRONE" ? (
        <Plane className="size-3" />
      ) : channel === "IOT_SENSOR" ? (
        <Cpu className="size-3" />
      ) : (
        <ShieldCheck className="size-3" />
      )}
      {CHANNEL[channel].label}
    </Badge>
  );
}
