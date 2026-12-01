"use client";

import { AdvancedMarker, Map, useMap, type MapMouseEvent } from "@vis.gl/react-google-maps";
import { useEffect } from "react";
import { CITY_CENTER, type LatLng } from "@/lib/geo";
import { DevKeyBadge, GOOGLE_MAP_ID, MapsProvider, useMapColorScheme } from "./google-maps";

export interface LocationPickerMapProps {
  value: LatLng | null;
  onChange: (p: LatLng) => void;
  /** GPS doğruluk dairesi (metre) */
  accuracyM?: number | null;
}

function Recenter({ value }: { value: LatLng | null }) {
  const map = useMap();
  useEffect(() => {
    if (!map || !value) return;
    const target = { lat: value.latitude, lng: value.longitude };
    if ((map.getZoom() ?? 0) < 16) {
      // Önce yakınlaştır, sonra ortala: aksi hâlde yakınlaştırma noktayı ekran dışına itebilir
      map.setZoom(17);
      map.panTo(target);
      return;
    }
    if (!map.getBounds()?.contains(target)) map.panTo(target);
  }, [map, value]);
  return null;
}

function AccuracyCircle({ value, accuracyM }: { value: LatLng | null; accuracyM: number | null | undefined }) {
  const map = useMap();
  useEffect(() => {
    if (!map || !value || !accuracyM) return;
    const circle = new google.maps.Circle({
      map,
      center: { lat: value.latitude, lng: value.longitude },
      radius: accuracyM,
      strokeColor: "#2563eb",
      strokeOpacity: 0.6,
      strokeWeight: 1,
      fillColor: "#2563eb",
      fillOpacity: 0.12,
      clickable: false,
    });
    return () => circle.setMap(null);
  }, [map, value, accuracyM]);
  return null;
}

/** Haritaya dokunarak veya pini sürükleyerek konum seçimi */
export function LocationPickerMap({ value, onChange, accuracyM }: LocationPickerMapProps) {
  const colorScheme = useMapColorScheme();
  const pick = (e: MapMouseEvent) => {
    const ll = e.detail.latLng;
    if (ll) onChange({ latitude: ll.lat, longitude: ll.lng });
  };
  return (
    <MapsProvider>
      <div className="relative h-full w-full">
        <Map
          key={colorScheme}
          mapId={GOOGLE_MAP_ID}
          colorScheme={colorScheme}
          defaultCenter={{ lat: value?.latitude ?? CITY_CENTER.latitude, lng: value?.longitude ?? CITY_CENTER.longitude }}
          defaultZoom={value ? 17 : 14}
          gestureHandling="greedy"
          clickableIcons={false}
          disableDefaultUI
          zoomControl
          onClick={pick}
          className="h-full w-full"
        >
          {value && (
            <AdvancedMarker
              position={{ lat: value.latitude, lng: value.longitude }}
              draggable
              onDragEnd={(e) => {
                const ll = e.latLng;
                if (ll) onChange({ latitude: ll.lat(), longitude: ll.lng() });
              }}
              title="Sorunun konumu (sürükleyebilirsiniz)"
            >
              <div className="flex flex-col items-center">
                <div className="flex size-9 items-center justify-center rounded-full border-[3px] border-white bg-critical shadow-lg">
                  <div className="size-2.5 rounded-full bg-white" />
                </div>
                <div className="-mt-1 h-3 w-0.5 bg-critical" />
              </div>
            </AdvancedMarker>
          )}
          <Recenter value={value} />
          <AccuracyCircle value={value} accuracyM={accuracyM} />
        </Map>
        <DevKeyBadge className="absolute bottom-2 left-2" />
      </div>
    </MapsProvider>
  );
}

export default LocationPickerMap;
