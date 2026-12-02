"""Sınıflandırma sözlüğü (normalize edilmiş, gövde önekleri).

Kelimeler kelime başına önek olarak eşleşir: "cukur" → "çukur", "çukurlar", "çukura".
Belediye geri bildirimiyle genişletilebilir; değişiklikler birim testleriyle korunur."""

from dataclasses import dataclass
from typing import Literal

from app.models.enums import MobilityImpact

CATEGORY_TERMS: dict[str, list[tuple[str, int]]] = {
    "ROAD.POTHOLE": [("cukur", 3), ("asfalt", 2), ("yol bozuk", 2), ("tumsek", 1), ("yama", 1), ("lastik patla", 2), ("jant", 1)],
    "ROAD.SIDEWALK": [("kaldirim", 3), ("parke", 2), ("yaya yolu", 2), ("bordur", 2)],
    "ROAD.TRAFFIC_LIGHT": [("trafik isig", 3), ("semafor", 3), ("sinyalizasyon", 3), ("kirmizi isik", 2), ("isiklar calismi", 3)],
    "ROAD.SIGNAGE": [("levha", 3), ("tabela", 2), ("dur isaret", 2), ("yon isaret", 2)],
    "ROAD.TRAFFIC_DISRUPTION": [("trafik sikis", 3), ("trafik kilit", 3), ("yogun trafik", 2), ("kuyruk", 1), ("ilerlemiyor", 2)],
    "INFRA.WATER_LEAK": [("su borusu", 3), ("boru patla", 3), ("sizinti", 2), ("su akiyor", 2), ("su fiskir", 3), ("sebeke", 2), ("vana", 2)],
    "INFRA.SEWER_OVERFLOW": [("kanalizasyon", 3), ("lagim", 3), ("pis su", 2), ("atik su", 2), ("koku", 1)],
    "INFRA.MANHOLE": [("rogar", 3), ("logar", 3), ("menhol", 3), ("kapak", 2), ("kapagi acik", 3)],
    "INFRA.STORM_DRAIN": [("izgara", 3), ("yagmur suyu", 2), ("tikali", 1), ("mazgal", 3)],
    "WASTE.CONTAINER_OVERFLOW": [
        ("konteyner", 3),
        ("cop$", 2),
        ("copler", 2),
        ("copu", 2),
        ("cop kutusu", 3),
        ("tasmis", 1),
        ("toplanmamis", 2),
        ("cop alinmadi", 3),
    ],
    "WASTE.LITTERING": [("yol kenari", 3), ("yere at", 3), ("sokaga at", 3), ("cop poset", 2), ("etrafa sacil", 3), ("kirlilik", 2), ("cop yigin", 2)],
    "WASTE.ILLEGAL_DUMPING": [("moloz", 3), ("hafriyat", 3), ("kacak dok", 3), ("insaat atig", 3), ("atik dok", 2)],
    "WASTE.DAMAGED_CONTAINER": [("konteyner kiril", 3), ("konteyner yan", 3), ("konteyner parcala", 3)],
    "LIGHT.STREETLIGHT": [("sokak lamba", 3), ("aydinlatma", 2), ("lamba yanmi", 3), ("karanlik", 2), ("direk", 1)],
    "LIGHT.EXPOSED_CABLE": [("kablo", 3), ("elektrik teli", 3), ("kivilcim", 3), ("acikta kablo", 3), ("sigorta kutusu", 2)],
    "PARK.PLAYGROUND": [("oyun grubu", 3), ("oyun alani", 3), ("salincak", 3), ("kaydirak", 3), ("park$", 1), ("parkta$", 1), ("parki$", 1)],
    "WEATHER.FLOOD": [("su basti", 3), ("su baskin", 3), ("sel$", 3), ("selde$", 3), ("gollen", 3), ("su birik", 2), ("bodrum", 1)],
    "WEATHER.ICE": [("buzlan", 3), ("buz", 2), ("kaygan", 2), ("tuzla", 3), ("kayiyor", 2), ("kayip dus", 2)],
    "WEATHER.SNOW_BLOCKED": [("yol kapan", 3), ("gecit vermi", 3), ("mahsur", 3), ("kardan kapa", 3)],
    "WEATHER.SNOW_ACCUMULATION": [
        ("kar$", 2),
        ("kari$", 2),
        ("karda$", 2),
        ("kardan$", 2),
        ("karla$", 2),
        ("kar birik", 3),
        ("kurenmemis", 3),
        ("kurenme", 2),
        ("diz boyu", 3),
        ("kar yigin", 3),
    ],
    "WEATHER.ROOF_ICE": [("cati$", 3), ("catida", 3), ("catisi", 3), ("catinin", 3), ("kar kutle", 3), ("catidan kar", 3), ("catida buz", 3)],
    "WEATHER.ICICLE": [("sacak", 3), ("buz sarkit", 3), ("sarkit", 2)],
    "WEATHER.TREE_FALL": [("agac", 3), ("devril", 2), ("dal kop", 3), ("dal dus", 3)],
}

SignalKind = Literal["LIFE_SAFETY", "HAZARD", "VULNERABLE", "MOBILITY", "MAGNITUDE", "DURATION", "EXPLICIT", "DOWNGRADE"]


@dataclass(frozen=True, slots=True)
class UrgencySignal:
    phrase: str
    points: int
    kind: SignalKind
    label: str


def _s(phrase: str, points: int, kind: SignalKind, label: str) -> UrgencySignal:
    return UrgencySignal(phrase, points, kind, label)


URGENCY_SIGNALS: list[UrgencySignal] = [
    # Can güvenliği
    _s("yarali", 3, "LIFE_SAFETY", "Yaralanma"),
    _s("yaralan", 3, "LIFE_SAFETY", "Yaralanma"),
    _s("kaza$", 3, "LIFE_SAFETY", "Kaza"),
    _s("kazaya$", 3, "LIFE_SAFETY", "Kaza"),
    _s("kazasi", 3, "LIFE_SAFETY", "Kaza"),
    _s("dustu", 3, "LIFE_SAFETY", "Düşme yaşandı"),
    _s("dusme", 2, "LIFE_SAFETY", "Düşme tehlikesi"),
    _s("dusebilir", 2, "LIFE_SAFETY", "Düşme tehlikesi"),
    _s("olebilir", 3, "LIFE_SAFETY", "Hayati tehlike"),
    _s("can guvenl", 3, "LIFE_SAFETY", "Can güvenliği"),
    _s("hayati", 3, "LIFE_SAFETY", "Hayati tehlike"),
    _s("ambulans", 3, "LIFE_SAFETY", "Ambulans"),
    # Tehlikeli durum
    _s("elektrik carp", 3, "HAZARD", "Elektrik çarpması riski"),
    _s("gaz koku", 3, "HAZARD", "Gaz kokusu"),
    _s("yangin", 3, "HAZARD", "Yangın"),
    _s("kivilcim", 3, "HAZARD", "Kıvılcım"),
    _s("patlama", 3, "HAZARD", "Patlama"),
    _s("cokme", 3, "HAZARD", "Çökme"),
    _s("tehlike", 2, "HAZARD", "Tehlike bildirildi"),
    # Kırılgan gruplar / kritik yerler
    _s("cocuk", 2, "VULNERABLE", "Çocuklar"),
    _s("ogrenci", 2, "VULNERABLE", "Öğrenciler"),
    _s("okul", 2, "VULNERABLE", "Okul çevresi"),
    _s("kres", 2, "VULNERABLE", "Kreş çevresi"),
    _s("hastane", 2, "VULNERABLE", "Hastane çevresi"),
    _s("yasli", 2, "VULNERABLE", "Yaşlılar"),
    _s("engelli", 2, "VULNERABLE", "Engelli bireyler"),
    _s("tekerlekli sandalye", 2, "VULNERABLE", "Engelli bireyler"),
    _s("bebek", 2, "VULNERABLE", "Bebek arabası / bebek"),
    # Ulaşım
    _s("gecilmiyor", 2, "MOBILITY", "Geçiş yok"),
    _s("kapandi", 2, "MOBILITY", "Yol kapandı"),
    _s("mahsur", 2, "MOBILITY", "Mahsur kalanlar"),
    _s("arac gecemiyor", 2, "MOBILITY", "Araç geçemiyor"),
    _s("patinaj", 1, "MOBILITY", "Araçlar patinaj yapıyor"),
    _s("trafik kilit", 2, "MOBILITY", "Trafik kilitlendi"),
    # Büyüklük
    _s("kocaman", 1, "MAGNITUDE", "Büyük hasar"),
    _s("derin", 1, "MAGNITUDE", "Derin"),
    _s("tamamen", 1, "MAGNITUDE", "Tamamen etkilendi"),
    _s("butun sokak", 1, "MAGNITUDE", "Tüm sokak etkilendi"),
    _s("her yer", 1, "MAGNITUDE", "Geniş alan"),
    # Süre / tekrar
    _s("gunlerdir", 1, "DURATION", "Günlerdir sürüyor"),
    _s("haftalardir", 1, "DURATION", "Haftalardır sürüyor"),
    _s("aylardir", 1, "DURATION", "Aylardır sürüyor"),
    _s("yine", 1, "DURATION", "Tekrarlayan sorun"),
    _s("tekrar", 1, "DURATION", "Tekrarlayan sorun"),
    _s("her kis", 1, "DURATION", "Her kış tekrarlıyor"),
    # Açık aciliyet ifadesi
    _s("acil", 1, "EXPLICIT", "Vatandaş 'acil' dedi"),
    # Hafifletici
    _s("kucuk", -1, "DOWNGRADE", "Küçük ölçekli"),
    _s("hafif", -1, "DOWNGRADE", "Hafif"),
    _s("onemsiz", -2, "DOWNGRADE", "Önemsiz olarak belirtildi"),
]

# Her türün toplam katkı sınırı (tek bir türün puanı domine etmesini önler)
KIND_CAP: dict[SignalKind, tuple[int, int]] = {
    "LIFE_SAFETY": (0, 4),
    "HAZARD": (0, 3),
    "VULNERABLE": (0, 2),
    "MOBILITY": (0, 2),
    "MAGNITUDE": (0, 1),
    "DURATION": (0, 1),
    "EXPLICIT": (0, 1),
    "DOWNGRADE": (-2, 0),
}

# Metinden ulaşım etkisi (yalnızca kış operasyonu kategorilerinde)
MOBILITY_TERMS: list[tuple[str, MobilityImpact]] = [
    ("yol kapan", MobilityImpact.BLOCKED),
    ("gecilmiyor", MobilityImpact.BLOCKED),
    ("gecit vermi", MobilityImpact.BLOCKED),
    ("mahsur", MobilityImpact.BLOCKED),
    ("arac gecemiyor", MobilityImpact.VEHICLE_DIFFICULT),
    ("patinaj", MobilityImpact.VEHICLE_DIFFICULT),
    ("araclar kay", MobilityImpact.VEHICLE_DIFFICULT),
    ("zor geciyor", MobilityImpact.VEHICLE_DIFFICULT),
    ("yaya", MobilityImpact.PEDESTRIAN_DIFFICULT),
    ("yuruyemi", MobilityImpact.PEDESTRIAN_DIFFICULT),
    ("dustu", MobilityImpact.PEDESTRIAN_DIFFICULT),
    ("kayip dus", MobilityImpact.PEDESTRIAN_DIFFICULT),
    ("yavas", MobilityImpact.SLOWED),
    ("trafik", MobilityImpact.SLOWED),
]
