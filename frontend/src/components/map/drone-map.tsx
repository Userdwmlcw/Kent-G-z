"use client";

import { AdvancedMarker, Map, Polyline } from "@vis.gl/react-google-maps";
import { Navigation, Plane } from "lucide-react";
import { CITY_CENTER } from "@/lib/geo";
import { DRONE_STATUS } from "@/lib/issue-style";
import type { DroneDetectionItem, DroneItem, DroneMissionItem } from "@/lib/types";
import { DevKeyBadge, GOOGLE_MAP_ID, MapsProvider, useMapColorScheme } from "./google-maps";

export interface DroneMapProps {
  drones: DroneItem[];
  detections: DroneDetectionItem[];
  missions: DroneMissionItem[];
  selectedDetectionId: string | null;
  onSelectDetection: (id: string) => void;
}

const DETECTION_COLOR = { PENDING_REVIEW: "#ea580c", CONFIRMED: "#2563eb", DISMISSED: "#64748b" } as const;

export function DroneMap({ drones, detections, missions, selectedDetectionId, onSelectDetection }: DroneMapProps) {
  const colorScheme = useMapColorScheme();
  const routes = [
    ...drones.flatMap((d) => (d.activeMission ? [{ id: d.activeMission.id, path: d.activeMission.waypoints, active: true }] : [])),
    ...missions.filter((m) => m.status === "PLANNED").map((m) => ({ id: m.id, path: m.waypoints, active: false })),
  ];
  return (
    <MapsProvider>
      <div className="relative h-full w-full">
        <Map
          key={colorScheme}
          mapId={GOOGLE_MAP_ID}
          colorScheme={colorScheme}
          defaultCenter={{ lat: CITY_CENTER.latitude, lng: CITY_CENTER.longitude }}
          defaultZoom={12}
          gestureHandling="greedy"
          clickableIcons={false}
          disableDefaultUI
          zoomControl
          className="h-full w-full"
        >
          {routes.map((r) => (
            <Polyline
              key={r.id}
              path={r.path.map((p) => ({ lat: p.latitude, lng: p.longitude }))}
              strokeColor={r.active ? "#0ea5e9" : "#94a3b8"}
              strokeOpacity={0.95}
              strokeWeight={r.active ? 6 : 4}
            />
          ))}
          {detections.map((d) => (
            <AdvancedMarker
              key={d.id}
              position={{ lat: d.latitude, lng: d.longitude }}
              onClick={() => onSelectDetection(d.id)}
              zIndex={d.id === selectedDetectionId ? 2000 : d.status === "PENDING_REVIEW" ? 400 : 100}
              title={`${d.typeLabel} · %${Math.round(d.confidence * 100)}`}
            >
              <div
                className="flex size-6 items-center justify-center rounded-[5px] border-2 border-white text-[10px] font-bold text-white"
                style={{
                  background: DETECTION_COLOR[d.status],
                  transform: d.id === selectedDetectionId ? "scale(1.35)" : undefined,
                  boxShadow: "0 2px 6px rgba(0,0,0,.4)",
                }}
              >
                {Math.round(d.confidence * 100)}
              </div>
            </AdvancedMarker>
          ))}
          {drones.map((d) => {
            const p = d.position ?? d.base;
            return (
              <AdvancedMarker key={d.id} position={{ lat: p.latitude, lng: p.longitude }} zIndex={3000} title={`${d.name} · ${DRONE_STATUS[d.status].label}`}>
                <div className="flex flex-col items-center gap-0.5">
                  <div
                    className="relative flex size-8 items-center justify-center rounded-full bg-slate-900 text-white"
                    style={{ border: `2.5px solid ${DRONE_STATUS[d.status].cssVar}`, boxShadow: "0 2px 8px rgba(0,0,0,.45)" }}
                  >
                    {d.status === "IN_FLIGHT" && <span className="absolute inset-0 animate-ping rounded-full bg-sky-400/40" />}
                    {d.status === "IN_FLIGHT" && d.headingDeg !== null ? (
                      <Navigation className="relative size-4" style={{ transform: `rotate(${d.headingDeg}deg)` }} />
                    ) : (
                      <Plane className="relative size-4" />
                    )}
                  </div>
                  <span className="rounded bg-slate-900/85 px-1.5 py-px text-[10px] font-semibold text-white">{d.name}</span>
                </div>
              </AdvancedMarker>
            );
          })}
        </Map>
        <div className="pointer-events-none absolute left-2 top-2 rounded-lg bg-surface/95 p-2 text-[11px] text-fg-2 shadow">
          <p className="flex items-center gap-1.5"><span className="size-2.5 rounded-sm" style={{ background: DETECTION_COLOR.PENDING_REVIEW }} /> İnceleme bekleyen tespit</p>
          <p className="flex items-center gap-1.5"><span className="size-2.5 rounded-sm" style={{ background: DETECTION_COLOR.CONFIRMED }} /> Göreve dönüştü</p>
          <p className="flex items-center gap-1.5"><span className="h-0.5 w-3 bg-sky-500" /> Aktif uçuş rotası</p>
          <p className="mt-1 text-[10px] text-muted">Kare içindeki sayı = model güveni (%)</p>
        </div>
        <DevKeyBadge className="absolute bottom-2 left-2" />
      </div>
    </MapsProvider>
  );
}

export default DroneMap;
