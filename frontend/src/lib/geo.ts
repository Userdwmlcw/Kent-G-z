export interface LatLng {
  latitude: number;
  longitude: number;
}

/** Erzurum kent merkezi (Cumhuriyet Caddesi) */
export const CITY_CENTER: LatLng = { latitude: 39.9055, longitude: 41.2715 };

/** Hizmet alanı — backend CITY_BBOX_* ile aynı */
export const CITY_BOUNDS = { south: 39.78, north: 40.02, west: 41.05, east: 41.45 };

export function isInServiceArea(p: LatLng): boolean {
  return (
    p.latitude >= CITY_BOUNDS.south &&
    p.latitude <= CITY_BOUNDS.north &&
    p.longitude >= CITY_BOUNDS.west &&
    p.longitude <= CITY_BOUNDS.east
  );
}

export function haversineKm(a: LatLng, b: LatLng): number {
  const toRad = (d: number) => (d * Math.PI) / 180;
  const dLat = toRad(b.latitude - a.latitude);
  const dLng = toRad(b.longitude - a.longitude);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(toRad(a.latitude)) * Math.cos(toRad(b.latitude)) * Math.sin(dLng / 2) ** 2;
  return 2 * 6371.0088 * Math.asin(Math.min(1, Math.sqrt(h)));
}

export function decimalText(p: LatLng): string {
  return `${p.latitude.toFixed(6)}, ${p.longitude.toFixed(6)}`;
}

export function googleMapsUrl(p: LatLng): string {
  return `https://www.google.com/maps/search/?api=1&query=${p.latitude.toFixed(6)}%2C${p.longitude.toFixed(6)}`;
}

export function directionsUrl(p: LatLng): string {
  return `https://www.google.com/maps/dir/?api=1&destination=${p.latitude.toFixed(6)}%2C${p.longitude.toFixed(6)}&travelmode=driving`;
}
