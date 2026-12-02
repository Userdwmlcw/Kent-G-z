import { useMemo } from "react";
import type { LatLng } from "@/lib/geo";
import type { FieldTask } from "@/lib/types";
import { BaseMap, FitPoints, HtmlMarker } from "./base-map";
import { IssuePin } from "./issue-pin";

export interface TaskMapProps {
  tasks: FieldTask[];
  me: LatLng | null;
  selectedId: string | null;
  onSelect: (id: string) => void;
}

/** Saha ekibinin işleri + kendi konumu */
export function TaskMap({ tasks, me, selectedId, onSelect }: TaskMapProps) {
  const points = useMemo(() => [...tasks.map((t) => ({ latitude: t.latitude, longitude: t.longitude })), ...(me ? [me] : [])], [tasks, me]);
  return (
    <BaseMap>
      {tasks.map((t) => (
        <HtmlMarker key={t.id} position={t} onClick={() => onSelect(t.id)} zIndex={t.id === selectedId ? 2000 : 100} title={t.title}>
          <IssuePin lifecycle={t.lifecycle} urgency={t.urgency} group={t.category.group} selected={t.id === selectedId} />
        </HtmlMarker>
      ))}
      {me && (
        <HtmlMarker position={me} anchor="center" zIndex={3000} title="Konumum">
          <div className="relative flex size-5 items-center justify-center">
            <span className="absolute inset-0 animate-ping rounded-full bg-sky-500/50" />
            <span className="relative size-4 rounded-full border-2 border-white bg-sky-500 shadow" />
          </div>
        </HtmlMarker>
      )}
      <FitPoints points={points} />
    </BaseMap>
  );
}

export default TaskMap;
