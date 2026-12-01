import { RotateCcw } from "lucide-react";
import { Badge, Dot } from "@/components/ui/badge";
import { LIFECYCLE, URGENCY } from "@/lib/issue-style";
import type { IssueLifecycle, IssueUrgency } from "@/lib/types";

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
