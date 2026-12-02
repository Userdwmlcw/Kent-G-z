import { Video } from "lucide-react";
import { useMemo } from "react";
import { GeoJSON } from "react-leaflet";
import { BLIND_SPOT_LEVEL, CAMERA_CONDITION } from "@/lib/issue-style";
import type { BlindSpotReport, CameraSummary, IssueListItem, TeamItem } from "@/lib/types";
import { BaseMap, FlyTo, HtmlMarker } from "./base-map";
import { ClusterLayer } from "./cluster-layer";
import { HeatLayer } from "./heat-layer";
import { TeamMarker } from "./team-marker";

export interface CommandMapLayers {
  pins: boolean;
  heat: boolean;
  blindSpots: boolean;
  teams: boolean;
  cameras: boolean;
}

export interface CommandMapProps {
  issues: IssueListItem[];
  selectedId: string | null;
  onSelect: (id: string | null) => void;
  layers: CommandMapLayers;
  blindSpots: BlindSpotReport | undefined;
  teams: TeamItem[] | undefined;
  highlightedTeamId: string | null;
  cameras: CameraSummary[] | undefined;
  onCameraClick: (code: string) => void;
  /** Kör nokta / ekip listesinden tıklanan noktaya odaklan (key her tıklamada değişir) */
  focusPoint: { latitude: number; longitude: number; key: number } | null;
}

type HexFeature = BlindSpotReport["hexagons"]["features"][number];
const rgba = ([r, g, b, a]: readonly number[], alpha?: number) => `rgba(${r},${g},${b},${alpha ?? (a ?? 255) / 255})`;

export function CommandMap({
  issues,
  selectedId,
  onSelect,
  layers,
  blindSpots,
  teams,
  highlightedTeamId,
  focusPoint,
  cameras,
  onCameraClick,
}: CommandMapProps) {
  const selected = useMemo(() => issues.find((i) => i.id === selectedId), [issues, selectedId]);
  const hexes = useMemo(
    () => ({ type: "FeatureCollection" as const, features: (blindSpots?.hexagons.features ?? []).filter((f) => f.properties.isBlindSpot) }),
    [blindSpots],
  );

  return (
    <BaseMap onClick={() => onSelect(null)}>
      {layers.blindSpots && blindSpots && (
        <GeoJSON
          key={`${blindSpots.generatedAt}-${hexes.features.length}`}
          data={hexes as never}
          style={(f) => {
            const level = (f as HexFeature).properties.level;
            return { fillColor: rgba(BLIND_SPOT_LEVEL[level].rgba), fillOpacity: 0.55, color: rgba(BLIND_SPOT_LEVEL[level].rgba, 0.9), weight: 1.5 };
          }}
          onEachFeature={(f, layer) => {
            const p = (f as HexFeature).properties;
            layer.bindTooltip(
              `<b>Kör nokta · ${BLIND_SPOT_LEVEL[p.level].label}</b><br/>Yoğunluk ${p.densityScore} · ${p.issueCount} kayıt · ${p.overdueCount} gecikmiş` +
                (p.giStar !== undefined ? `<br/>Gi* z = ${p.giStar}` : ""),
              { sticky: true },
            );
          }}
        />
      )}
      {layers.heat && blindSpots && blindSpots.heatmap.points.length > 0 && <HeatLayer points={blindSpots.heatmap.points} />}
      {layers.pins && <ClusterLayer issues={issues} selectedId={selectedId} onSelect={onSelect} />}
      {layers.teams &&
        (teams ?? [])
          .filter((t) => t.isInField && t.location)
          .map((t) => (
            <HtmlMarker
              key={t.id}
              position={{ latitude: t.location!.latitude, longitude: t.location!.longitude }}
              title={`${t.name} · ${t.department.name}`}
              zIndex={t.id === highlightedTeamId ? 3000 : 1500}
            >
              <TeamMarker name={t.name} dutyStatus={t.dutyStatus} highlighted={t.id === highlightedTeamId} />
            </HtmlMarker>
          ))}
      {layers.cameras &&
        (cameras ?? []).map((c) => (
          <HtmlMarker
            key={c.id}
            anchor="center"
            position={c}
            title={`${c.code} · ${c.name} — ${CAMERA_CONDITION[c.lastCondition].label}`}
            onClick={() => onCameraClick(c.code)}
            zIndex={1200}
          >
            <div className="flex size-6 items-center justify-center rounded-full border-2 border-white text-white shadow" style={{ background: CAMERA_CONDITION[c.lastCondition].color }}>
              <Video className="size-3.5" strokeWidth={2.5} />
            </div>
          </HtmlMarker>
        ))}
      <FlyTo point={selected ? { latitude: selected.latitude, longitude: selected.longitude } : null} zoom={15} />
      <FlyTo point={focusPoint} zoom={16} />
    </BaseMap>
  );
}

export default CommandMap;
