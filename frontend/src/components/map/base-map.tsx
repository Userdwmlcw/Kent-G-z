import L from "leaflet";
import { useEffect, useMemo, type ReactElement, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { MapContainer, Marker, TileLayer, useMap, useMapEvents } from "react-leaflet";
import { useTheme } from "../theme-toggle";
import { CITY_CENTER, type LatLng } from "@/lib/geo";

/**
 * Zemin harita: OpenStreetMap verisiyle CARTO karoları (API anahtarı gerektirmez).
 * Açık temada "Voyager", koyu temada "Dark Matter". Üretimde kendi karo sunucunuz veya ticari bir
 * sağlayıcı (MapTiler, Stadia) `VITE_MAP_TILE_URL_LIGHT` / `_DARK` ile tanımlanmalıdır.
 */
const TILE_LIGHT = import.meta.env.VITE_MAP_TILE_URL_LIGHT || "https://{s}.basemaps.cartocdn.com/rastertiles/voyager/{z}/{x}/{y}{r}.png";
const TILE_DARK = import.meta.env.VITE_MAP_TILE_URL_DARK || "https://{s}.basemaps.cartocdn.com/dark_all/{z}/{x}/{y}{r}.png";
const ATTRIBUTION = '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> katkıcıları &copy; <a href="https://carto.com/attributions">CARTO</a>';

export function BaseMap({
  center = CITY_CENTER,
  zoom = 13,
  children,
  onClick,
  className = "h-full w-full",
}: {
  center?: LatLng;
  zoom?: number;
  children?: ReactNode;
  onClick?: (p: LatLng) => void;
  className?: string;
}) {
  const theme = useTheme();
  return (
    <MapContainer
      center={[center.latitude, center.longitude]}
      zoom={zoom}
      zoomControl={false}
      attributionControl
      preferCanvas
      className={className}
      style={{ background: theme === "dark" ? "#0b1220" : "#e5e7eb" }}
    >
      <TileLayer key={theme} url={theme === "dark" ? TILE_DARK : TILE_LIGHT} attribution={ATTRIBUTION} subdomains="abcd" maxZoom={20} />
      <ZoomControl />
      {onClick && <ClickHandler onClick={onClick} />}
      {children}
    </MapContainer>
  );
}

function ZoomControl() {
  const map = useMap();
  useEffect(() => {
    map.attributionControl.setPrefix('<a href="https://leafletjs.com" target="_blank" rel="noreferrer">Leaflet</a>');
    const control = L.control.zoom({ position: "bottomright", zoomInTitle: "Yakınlaştır", zoomOutTitle: "Uzaklaştır" });
    control.addTo(map);
    return () => {
      control.remove();
    };
  }, [map]);
  return null;
}

function ClickHandler({ onClick }: { onClick: (p: LatLng) => void }) {
  useMapEvents({ click: (e) => onClick({ latitude: e.latlng.lat, longitude: e.latlng.lng }) });
  return null;
}

export type Anchor = "bottom" | "center";

/** React öğesini Leaflet işaretçisi HTML'ine çevirir (statik işaretleme; tıklama olayları Marker'dadır) */
export function htmlIcon(element: ReactElement, anchor: Anchor = "bottom"): L.DivIcon {
  const transform = anchor === "bottom" ? "translate(-50%,-100%)" : "translate(-50%,-50%)";
  return L.divIcon({
    html: `<div style="position:absolute;left:0;top:0;width:max-content;transform:${transform}">${renderToStaticMarkup(element)}</div>`,
    className: "kg-marker",
    iconSize: [0, 0],
    iconAnchor: [0, 0],
  });
}

/** React içeriğiyle Leaflet işaretçisi */
export function HtmlMarker({
  position,
  children,
  anchor = "bottom",
  zIndex = 0,
  title,
  onClick,
  draggable = false,
  onDragEnd,
}: {
  position: LatLng;
  children: ReactElement;
  anchor?: Anchor;
  zIndex?: number;
  title?: string;
  onClick?: () => void;
  draggable?: boolean;
  onDragEnd?: (p: LatLng) => void;
}) {
  const markup = renderToStaticMarkup(children);
  // eslint-disable-next-line react-hooks/exhaustive-deps -- simge yalnızca işaretleme değişince yeniden kurulur
  const icon = useMemo(() => htmlIcon(children, anchor), [markup, anchor]);
  return (
    <Marker
      position={[position.latitude, position.longitude]}
      icon={icon}
      zIndexOffset={zIndex}
      title={title}
      draggable={draggable}
      keyboard={Boolean(onClick)}
      eventHandlers={{
        click: (e) => {
          L.DomEvent.stopPropagation(e);
          onClick?.();
        },
        dragend: (e) => {
          const ll = (e.target as L.Marker).getLatLng();
          onDragEnd?.({ latitude: ll.lat, longitude: ll.lng });
        },
      }}
    />
  );
}

/** Noktalara sığdır (tek nokta ise yakınlaştırıp ortala) */
export function FitPoints({ points, maxZoom = 16, padding = 48 }: { points: LatLng[]; maxZoom?: number; padding?: number }) {
  const map = useMap();
  const key = points.map((p) => `${p.latitude.toFixed(5)},${p.longitude.toFixed(5)}`).join("|");
  useEffect(() => {
    if (points.length === 0) return;
    if (points.length === 1) {
      map.setView([points[0]!.latitude, points[0]!.longitude], Math.max(map.getZoom(), 15));
      return;
    }
    map.fitBounds(L.latLngBounds(points.map((p) => [p.latitude, p.longitude] as [number, number])), { padding: [padding, padding], maxZoom });
    // eslint-disable-next-line react-hooks/exhaustive-deps -- nokta kümesi değişince (anahtar) çalışır
  }, [map, key, maxZoom, padding]);
  return null;
}

/** Belirli noktaya uç (anahtar her istekte değişir) */
export function FlyTo({ point, zoom = 16 }: { point: (LatLng & { key?: number }) | null | undefined; zoom?: number }) {
  const map = useMap();
  useEffect(() => {
    if (!point) return;
    map.flyTo([point.latitude, point.longitude], Math.max(map.getZoom(), zoom), { duration: 0.6 });
  }, [map, point, zoom]);
  return null;
}
