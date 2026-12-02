"""Konum yardımcıları: mesafe, hedef nokta, H3 indeksleri."""

import math
from dataclasses import dataclass

import h3

EARTH_RADIUS_M = 6_371_008.8


@dataclass(frozen=True, slots=True)
class LatLng:
    latitude: float
    longitude: float


@dataclass(frozen=True, slots=True)
class BoundingBox:
    min_lat: float
    max_lat: float
    min_lng: float
    max_lng: float

    def contains(self, p: LatLng) -> bool:
        return self.min_lat <= p.latitude <= self.max_lat and self.min_lng <= p.longitude <= self.max_lng


def haversine_m(a: LatLng, b: LatLng) -> float:
    d_lat = math.radians(b.latitude - a.latitude)
    d_lng = math.radians(b.longitude - a.longitude)
    h = math.sin(d_lat / 2) ** 2 + math.cos(math.radians(a.latitude)) * math.cos(math.radians(b.latitude)) * math.sin(d_lng / 2) ** 2
    return 2 * EARTH_RADIUS_M * math.asin(min(1.0, math.sqrt(h)))


def destination_point(origin: LatLng, bearing_deg: float, distance_m: float) -> LatLng:
    angular = distance_m / EARTH_RADIUS_M
    bearing = math.radians(bearing_deg)
    lat1 = math.radians(origin.latitude)
    lng1 = math.radians(origin.longitude)
    lat2 = math.asin(math.sin(lat1) * math.cos(angular) + math.cos(lat1) * math.sin(angular) * math.cos(bearing))
    lng2 = lng1 + math.atan2(math.sin(bearing) * math.sin(angular) * math.cos(lat1), math.cos(angular) - math.sin(lat1) * math.sin(lat2))
    return LatLng(math.degrees(lat2), ((math.degrees(lng2) + 540) % 360) - 180)


@dataclass(frozen=True, slots=True)
class H3Indexes:
    r7: str
    r9: str
    r10: str


def h3_indexes(p: LatLng) -> H3Indexes:
    return H3Indexes(
        r7=h3.latlng_to_cell(p.latitude, p.longitude, 7),
        r9=h3.latlng_to_cell(p.latitude, p.longitude, 9),
        r10=h3.latlng_to_cell(p.latitude, p.longitude, 10),
    )


def cell_of(p: LatLng, resolution: int) -> str:
    return str(h3.latlng_to_cell(p.latitude, p.longitude, resolution))


def cell_center(cell: str) -> LatLng:
    lat, lng = h3.cell_to_latlng(cell)
    return LatLng(lat, lng)


def cell_polygon(cell: str) -> list[list[float]]:
    """GeoJSON sırasıyla ([lng, lat]) kapalı altıgen halkası"""
    ring = [[lng, lat] for lat, lng in h3.cell_to_boundary(cell)]
    return [*ring, ring[0]]


def cells_covering_radius(p: LatLng, radius_m: float, resolution: int) -> list[str]:
    """Bir noktanın yarıçap dairesine değen H3 hücreleri (sıralı, tekil) — eşzamanlı kilit için"""
    cells = {cell_of(p, resolution)}
    for bearing in range(0, 360, 45):
        cells.add(cell_of(destination_point(p, bearing, radius_m), resolution))
    return sorted(cells)
