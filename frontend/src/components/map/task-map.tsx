"use client";

import { AdvancedMarker, Map, useMap } from "@vis.gl/react-google-maps";
import { useEffect } from "react";
import { CITY_CENTER, type LatLng } from "@/lib/geo";
import type { FieldTask } from "@/lib/types";
import { DevKeyBadge, GOOGLE_MAP_ID, MapsProvider, useMapColorScheme } from "./google-maps";
import { IssuePin } from "./issue-pin";

export interface TaskMapProps {
  tasks: FieldTask[];
  me: LatLng | null;
  selectedId: string | null;
  onSelect: (id: string) => void;
}

function FitAll({ tasks, me }: { tasks: FieldTask[]; me: LatLng | null }) {
  const map = useMap();
  useEffect(() => {
    if (!map) return;
    const points = [...tasks.map((t) => ({ lat: t.latitude, lng: t.longitude })), ...(me ? [{ lat: me.latitude, lng: me.longitude }] : [])];
    if (points.length === 0) return;
    if (points.length === 1) {
      map.setCenter(points[0]!);
      map.setZoom(15);
      return;
    }
    const bounds = new google.maps.LatLngBounds();
    points.forEach((p) => bounds.extend(p));
    map.fitBounds(bounds, 48);
  }, [map, tasks, me]);
  return null;
}

/** Saha ekibinin işleri + kendi konumu */
export function TaskMap({ tasks, me, selectedId, onSelect }: TaskMapProps) {
  const colorScheme = useMapColorScheme();
  return (
    <MapsProvider>
      <div className="relative h-full w-full">
        <Map
          key={colorScheme}
          mapId={GOOGLE_MAP_ID}
          colorScheme={colorScheme}
          defaultCenter={{ lat: CITY_CENTER.latitude, lng: CITY_CENTER.longitude }}
          defaultZoom={13}
          gestureHandling="greedy"
          clickableIcons={false}
          disableDefaultUI
          zoomControl
          className="h-full w-full"
        >
          {tasks.map((t) => (
            <AdvancedMarker
              key={t.id}
              position={{ lat: t.latitude, lng: t.longitude }}
              onClick={() => onSelect(t.id)}
              zIndex={t.id === selectedId ? 2000 : 100}
              title={t.title}
            >
              <IssuePin lifecycle={t.lifecycle} urgency={t.urgency} group={t.category.group} selected={t.id === selectedId} />
            </AdvancedMarker>
          ))}
          {me && (
            <AdvancedMarker position={{ lat: me.latitude, lng: me.longitude }} zIndex={3000} title="Konumum">
              <div className="relative flex size-5 items-center justify-center">
                <span className="absolute inset-0 animate-ping rounded-full bg-sky-500/50" />
                <span className="relative size-4 rounded-full border-2 border-white bg-sky-500 shadow" />
              </div>
            </AdvancedMarker>
          )}
          <FitAll tasks={tasks} me={me} />
        </Map>
        <DevKeyBadge className="absolute bottom-2 left-2" />
      </div>
    </MapsProvider>
  );
}

export default TaskMap;
