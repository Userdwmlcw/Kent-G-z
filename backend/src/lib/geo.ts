import { cellToBoundary, cellToLatLng, latLngToCell } from "h3-js";

export interface LatLng {
  latitude: number;
  longitude: number;
}

export interface BoundingBox {
  minLat: number;
  maxLat: number;
  minLng: number;
  maxLng: number;
}

const EARTH_RADIUS_M = 6_371_008.8;
const toRad = (deg: number): number => (deg * Math.PI) / 180;
const toDeg = (rad: number): number => (rad * 180) / Math.PI;

/** İki nokta arası büyük daire mesafesi (metre) */
export function haversineMeters(a: LatLng, b: LatLng): number {
  const dLat = toRad(b.latitude - a.latitude);
  const dLng = toRad(b.longitude - a.longitude);
  const h =
    Math.sin(dLat / 2) ** 2 + Math.cos(toRad(a.latitude)) * Math.cos(toRad(b.latitude)) * Math.sin(dLng / 2) ** 2;
  return 2 * EARTH_RADIUS_M * Math.asin(Math.min(1, Math.sqrt(h)));
}

/** Bir noktadan verilen yön (derece, kuzey=0) ve mesafe (metre) kadar ilerlenen nokta */
export function destinationPoint(origin: LatLng, bearingDeg: number, distanceM: number): LatLng {
  const angular = distanceM / EARTH_RADIUS_M;
  const bearing = toRad(bearingDeg);
  const lat1 = toRad(origin.latitude);
  const lng1 = toRad(origin.longitude);
  const lat2 = Math.asin(
    Math.sin(lat1) * Math.cos(angular) + Math.cos(lat1) * Math.sin(angular) * Math.cos(bearing),
  );
  const lng2 =
    lng1 +
    Math.atan2(
      Math.sin(bearing) * Math.sin(angular) * Math.cos(lat1),
      Math.cos(angular) - Math.sin(lat1) * Math.sin(lat2),
    );
  return { latitude: toDeg(lat2), longitude: ((toDeg(lng2) + 540) % 360) - 180 };
}

export function isWithinBoundingBox(point: LatLng, bbox: BoundingBox): boolean {
  return (
    point.latitude >= bbox.minLat &&
    point.latitude <= bbox.maxLat &&
    point.longitude >= bbox.minLng &&
    point.longitude <= bbox.maxLng
  );
}

export interface H3Indexes {
  h3R7: string;
  h3R9: string;
  h3R10: string;
}

/** Kayıt anında saklanan H3 hücre indeksleri */
export function h3Indexes(point: LatLng): H3Indexes {
  return {
    h3R7: latLngToCell(point.latitude, point.longitude, 7),
    h3R9: latLngToCell(point.latitude, point.longitude, 9),
    h3R10: latLngToCell(point.latitude, point.longitude, 10),
  };
}

export function cellOf(point: LatLng, resolution: number): string {
  return latLngToCell(point.latitude, point.longitude, resolution);
}

export function cellCenter(cell: string): LatLng {
  const [latitude, longitude] = cellToLatLng(cell);
  return { latitude, longitude };
}

/** GeoJSON sırasıyla ([lng, lat]) kapalı altıgen halkası */
export function cellPolygon(cell: string): number[][] {
  return cellToBoundary(cell, true);
}

/**
 * Bir noktanın `radiusM` yarıçaplı dairesine değen tüm H3 hücreleri (sıralı, tekil).
 * Eşzamanlı bildirimlerde aynı bölgeyi kilitlemek için kullanılır: dairenin merkezi ve
 * çevresindeki 8 nokta (+ merkez) hangi hücrelere düşüyorsa hepsi kilitlenir.
 * H3 r7 hücre kenarı ~1,2 km olduğundan 50–200 m'lik yarıçap en fazla birkaç hücreye değer.
 */
export function cellsCoveringRadius(point: LatLng, radiusM: number, resolution: number): string[] {
  const cells = new Set<string>([cellOf(point, resolution)]);
  for (let bearing = 0; bearing < 360; bearing += 45) {
    cells.add(cellOf(destinationPoint(point, bearing, radiusM), resolution));
  }
  return [...cells].sort();
}
