import { useEffect } from "react";
import { Circle, useMap } from "react-leaflet";
import { CITY_CENTER, type LatLng } from "@/lib/geo";
import { BaseMap, HtmlMarker } from "./base-map";

export interface LocationPickerMapProps {
  value: LatLng | null;
  onChange: (p: LatLng) => void;
  /** GPS doğruluk dairesi (metre) */
  accuracyM?: number | null;
}

function Recenter({ value }: { value: LatLng | null }) {
  const map = useMap();
  useEffect(() => {
    if (!value) return;
    const target: [number, number] = [value.latitude, value.longitude];
    if (map.getZoom() < 16) map.setView(target, 17);
    else if (!map.getBounds().contains(target)) map.panTo(target);
  }, [map, value]);
  return null;
}

/** Haritaya dokunarak veya pini sürükleyerek konum seçimi */
export function LocationPickerMap({ value, onChange, accuracyM }: LocationPickerMapProps) {
  return (
    <BaseMap center={value ?? CITY_CENTER} zoom={value ? 17 : 14} onClick={onChange}>
      {value && accuracyM ? (
        <Circle center={[value.latitude, value.longitude]} radius={accuracyM} pathOptions={{ color: "#2563eb", weight: 1, opacity: 0.6, fillOpacity: 0.12 }} interactive={false} />
      ) : null}
      {value && (
        <HtmlMarker position={value} draggable onDragEnd={onChange} title="Sorunun konumu (sürükleyebilirsiniz)" zIndex={1000}>
          <div className="flex flex-col items-center">
            <div className="flex size-9 items-center justify-center rounded-full border-[3px] border-white bg-critical shadow-lg">
              <div className="size-2.5 rounded-full bg-white" />
            </div>
            <div className="-mt-1 h-3 w-0.5 bg-critical" />
          </div>
        </HtmlMarker>
      )}
      <Recenter value={value} />
    </BaseMap>
  );
}

export default LocationPickerMap;
