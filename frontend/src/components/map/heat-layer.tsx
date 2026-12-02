import type L from "leaflet";
import { HeatLayer as LeafletHeat } from "leaflet.heat";
import { useEffect } from "react";
import { useMap } from "react-leaflet";

/** Isı rampası: sarı → turuncu → kırmızı → koyu kırmızı */
const GRADIENT = { 0.2: "#ffeda0", 0.4: "#fecc5c", 0.6: "#fd8d3c", 0.8: "#f03b20", 1: "#bd0026" };

/** Ağırlıklı ısı katmanı; noktalar [enlem, boylam, yoğunluk(0–1)] */
export function HeatLayer({ points }: { points: Array<[number, number, number]> }) {
  const map = useMap();
  useEffect(() => {
    // Eklenti Leaflet 2 tipleriyle gelir; çalışma zamanında Leaflet 1.9 katmanıdır
    const layer = new LeafletHeat(points, { radius: 28, blur: 22, minOpacity: 0.25, max: 1, maxZoom: 16, gradient: GRADIENT }) as unknown as L.Layer;
    layer.addTo(map);
    return () => {
      layer.remove();
    };
  }, [map, points]);
  return null;
}
