"use client";

import { AdvancedMarker, Map } from "@vis.gl/react-google-maps";
import { CITY_CENTER } from "@/lib/geo";
import { CONTAINER_STATE } from "@/lib/issue-style";
import type { ContainerSummary, WasteOverview } from "@/lib/types";
import { DevKeyBadge, GOOGLE_MAP_ID, MapsProvider, useMapColorScheme } from "./google-maps";

export interface WasteMapProps {
  containers: ContainerSummary[];
  hotspots: WasteOverview["hotspots"];
  selectedId: string | null;
  onSelect: (id: string) => void;
}

/** Konteyner işaretçisi: doluluk çubuğu + durum rengi; aktif görevde kamyon rozeti */
function ContainerPin({ c, selected }: { c: ContainerSummary; selected: boolean }) {
  const st = CONTAINER_STATE[c.state];
  const fill = Math.max(0, Math.min(100, c.fillPercent));
  return (
    <div className="flex flex-col items-center" style={{ transform: selected ? "scale(1.25)" : undefined }}>
      <div
        className="relative h-7 w-5 overflow-hidden rounded-[4px] border-2 bg-white"
        style={{ borderColor: st.color, boxShadow: selected ? `0 0 0 3px ${st.color}55, 0 2px 6px rgba(0,0,0,.4)` : "0 2px 5px rgba(0,0,0,.35)" }}
      >
        <div className="absolute inset-x-0 bottom-0" style={{ height: `${fill}%`, background: st.color, opacity: c.state === "OFFLINE" ? 0.35 : 0.9 }} />
        {c.activeIssue && <span className="absolute -right-px -top-px size-2 rounded-full border border-white bg-sky-500" />}
      </div>
      <span className="mt-0.5 rounded bg-slate-900/85 px-1 text-[9px] font-bold text-white tabular-nums">%{fill}</span>
    </div>
  );
}

export function WasteMap({ containers, hotspots, selectedId, onSelect }: WasteMapProps) {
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
          {hotspots.map((h) => (
            <AdvancedMarker key={`h-${h.latitude}-${h.longitude}`} position={{ lat: h.latitude, lng: h.longitude }} zIndex={10} title={`${h.label} · ${h.litterReports} kirlilik bildirimi`}>
              <div
                className="rounded-full border-2 border-dashed"
                style={{
                  width: 26 + Math.min(40, h.litterReports * 4),
                  height: 26 + Math.min(40, h.litterReports * 4),
                  borderColor: h.kind === "NO_CONTAINER" ? "#9333ea" : "#ea580c",
                  background: h.kind === "NO_CONTAINER" ? "rgba(147,51,234,.14)" : "rgba(234,88,12,.12)",
                }}
              />
            </AdvancedMarker>
          ))}
          {containers.map((c) => (
            <AdvancedMarker
              key={c.id}
              position={{ lat: c.latitude, lng: c.longitude }}
              onClick={() => onSelect(c.id)}
              zIndex={c.id === selectedId ? 2000 : c.state === "FULL" ? 300 : 100}
              title={`${c.code} · %${c.fillPercent} · ${CONTAINER_STATE[c.state].label}`}
            >
              <ContainerPin c={c} selected={c.id === selectedId} />
            </AdvancedMarker>
          ))}
        </Map>
        <div className="pointer-events-none absolute left-2 top-2 rounded-lg bg-surface/95 p-2 text-[11px] text-fg-2 shadow">
          {(["FULL", "NEAR_FULL", "OK", "OFFLINE"] as const).map((s) => (
            <p key={s} className="flex items-center gap-1.5">
              <span className="size-2.5 rounded-sm" style={{ background: CONTAINER_STATE[s].color }} /> {CONTAINER_STATE[s].label}
            </p>
          ))}
          <p className="mt-1 flex items-center gap-1.5">
            <span className="size-2.5 rounded-full border border-dashed border-orange-600" /> Konteyner çevresi kirlilik
          </p>
          <p className="flex items-center gap-1.5">
            <span className="size-2.5 rounded-full border border-dashed border-purple-600" /> Konteynersiz kirlilik
          </p>
        </div>
        <DevKeyBadge className="absolute bottom-2 left-2" />
      </div>
    </MapsProvider>
  );
}

export default WasteMap;
