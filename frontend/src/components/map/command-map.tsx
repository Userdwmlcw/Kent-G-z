"use client";

import { HeatmapLayer } from "@deck.gl/aggregation-layers";
import type { Layer } from "@deck.gl/core";
import { GeoJsonLayer } from "@deck.gl/layers";
import { AdvancedMarker, Map, useMap } from "@vis.gl/react-google-maps";
import { useEffect, useMemo } from "react";
import { CITY_CENTER } from "@/lib/geo";
import { BLIND_SPOT_LEVEL } from "@/lib/issue-style";
import { CAMERA_CONDITION } from "@/lib/issue-style";
import type { BlindSpotReport, CameraSummary, IssueListItem, TeamItem } from "@/lib/types";
import { Video } from "lucide-react";
import { ClusteredIssues } from "./clustered-issues";
import { DeckOverlay } from "./deck-overlay";
import { DevKeyBadge, GOOGLE_MAP_ID, MapsProvider, useMapColorScheme } from "./google-maps";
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

type HeatPoint = [number, number, number];
type HexFeature = BlindSpotReport["hexagons"]["features"][number];

/** Isı rampası: sarı → turuncu → kırmızı → koyu kırmızı */
const HEAT_COLORS: [number, number, number][] = [
  [255, 237, 160],
  [254, 204, 92],
  [253, 141, 60],
  [240, 59, 32],
  [189, 0, 38],
  [128, 0, 38],
];

function FocusSelected({ issue }: { issue: IssueListItem | undefined }) {
  const map = useMap();
  useEffect(() => {
    if (!map || !issue) return;
    map.panTo({ lat: issue.latitude, lng: issue.longitude });
    if ((map.getZoom() ?? 0) < 15) map.setZoom(15);
  }, [map, issue]);
  return null;
}

function FocusPoint({ point }: { point: CommandMapProps["focusPoint"] }) {
  const map = useMap();
  useEffect(() => {
    if (!map || !point) return;
    map.panTo({ lat: point.latitude, lng: point.longitude });
    map.setZoom(16);
  }, [map, point]);
  return null;
}

function CommandMapInner({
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
  const colorScheme = useMapColorScheme();
  const selected = useMemo(() => issues.find((i) => i.id === selectedId), [issues, selectedId]);

  const deckLayers = useMemo(() => {
    const result: Layer[] = [];
    if (layers.blindSpots && blindSpots) {
      result.push(
        new GeoJsonLayer<HexFeature["properties"]>({
          id: "blind-spot-hexagons",
          data: {
            type: "FeatureCollection",
            features: blindSpots.hexagons.features.filter((f) => f.properties.isBlindSpot),
          } as never,
          filled: true,
          stroked: true,
          getFillColor: (f) => BLIND_SPOT_LEVEL[(f as HexFeature).properties.level].rgba,
          getLineColor: (f) => {
            const [r, g, b] = BLIND_SPOT_LEVEL[(f as HexFeature).properties.level].rgba;
            return [r, g, b, 230];
          },
          lineWidthMinPixels: 1.5,
        }),
      );
    }
    if (layers.heat && blindSpots) {
      result.push(
        new HeatmapLayer<HeatPoint>({
          id: "issue-heatmap",
          data: blindSpots.heatmap.points,
          getPosition: (p) => [p[1], p[0]],
          getWeight: (p) => p[2],
          radiusPixels: 48,
          intensity: 1.3,
          threshold: 0.04,
          colorRange: HEAT_COLORS,
        }),
      );
    }
    return result;
  }, [layers.blindSpots, layers.heat, blindSpots]);

  return (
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
      fullscreenControl
      onClick={() => onSelect(null)}
      className="h-full w-full"
    >
      <DeckOverlay layers={deckLayers} />
      {layers.pins && <ClusteredIssues issues={issues} selectedId={selectedId} onSelect={onSelect} />}
      {layers.teams &&
        (teams ?? [])
          .filter((t) => t.isInField && t.location)
          .map((t) => (
            <AdvancedMarker
              key={t.id}
              position={{ lat: t.location?.latitude ?? 0, lng: t.location?.longitude ?? 0 }}
              title={`${t.name} · ${t.department.name}`}
              zIndex={t.id === highlightedTeamId ? 3000 : 1500}
            >
              <TeamMarker name={t.name} dutyStatus={t.dutyStatus} highlighted={t.id === highlightedTeamId} />
            </AdvancedMarker>
          ))}
      {layers.cameras &&
        (cameras ?? []).map((c) => (
          <AdvancedMarker
            key={c.id}
            position={{ lat: c.latitude, lng: c.longitude }}
            title={`${c.code} · ${c.name} — ${CAMERA_CONDITION[c.lastCondition].label}`}
            onClick={() => onCameraClick(c.code)}
            zIndex={1200}
          >
            <div
              className="flex size-6 items-center justify-center rounded-full border-2 border-white text-white shadow"
              style={{ background: CAMERA_CONDITION[c.lastCondition].color }}
            >
              <Video className="size-3.5" strokeWidth={2.5} />
            </div>
          </AdvancedMarker>
        ))}
      <FocusSelected issue={selected} />
      <FocusPoint point={focusPoint} />
    </Map>
  );
}

export function CommandMap(props: CommandMapProps) {
  return (
    <MapsProvider>
      <div className="relative h-full w-full">
        <CommandMapInner {...props} />
        <DevKeyBadge className="absolute bottom-7 left-1/2 -translate-x-1/2" />
      </div>
    </MapsProvider>
  );
}

export default CommandMap;
