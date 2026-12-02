/**
 * Sınıflandırma sözlüğü (normalize edilmiş, gövde önekleri). Kelimeler kelime başına
 * önek olarak eşleşir: "cukur" → "çukur", "çukurlar", "çukura".
 * Belediye geri bildirimiyle genişletilebilir; değişiklikler birim testleriyle korunur.
 */
import type { MobilityImpact } from "../../generated/prisma/enums.ts";

export type Weighted = readonly [phrase: string, weight: number];

export const CATEGORY_TERMS: Record<string, readonly Weighted[]> = {
  "ROAD.POTHOLE": [["cukur", 3], ["asfalt", 2], ["yol bozuk", 2], ["tumsek", 1], ["yama", 1], ["lastik patla", 2], ["jant", 1]],
  "ROAD.SIDEWALK": [["kaldirim", 3], ["parke", 2], ["yaya yolu", 2], ["bordur", 2]],
  "ROAD.TRAFFIC_LIGHT": [["trafik isig", 3], ["semafor", 3], ["sinyalizasyon", 3], ["kirmizi isik", 2], ["isiklar calismi", 3]],
  "ROAD.SIGNAGE": [["levha", 3], ["tabela", 2], ["dur isaret", 2], ["yon isaret", 2]],
  "INFRA.WATER_LEAK": [["su borusu", 3], ["boru patla", 3], ["sizinti", 2], ["su akiyor", 2], ["su fiskir", 3], ["sebeke", 2], ["vana", 2]],
  "INFRA.SEWER_OVERFLOW": [["kanalizasyon", 3], ["lagim", 3], ["pis su", 2], ["atik su", 2], ["koku", 1]],
  "INFRA.MANHOLE": [["rogar", 3], ["logar", 3], ["menhol", 3], ["kapak", 2], ["kapagi acik", 3]],
  "INFRA.STORM_DRAIN": [["izgara", 3], ["yagmur suyu", 2], ["tikali", 1], ["mazgal", 3]],
  "WASTE.CONTAINER_OVERFLOW": [["konteyner", 3], ["cop$", 2], ["copler", 2], ["copu", 2], ["cop kutusu", 3], ["tasmis", 1], ["toplanmamis", 2], ["cop alinmadi", 3]],
  "WASTE.ILLEGAL_DUMPING": [["moloz", 3], ["hafriyat", 3], ["kacak dok", 3], ["insaat atig", 3], ["atik dok", 2]],
  "WASTE.DAMAGED_CONTAINER": [["konteyner kiril", 3], ["konteyner yan", 3], ["konteyner parcala", 3]],
  "LIGHT.STREETLIGHT": [["sokak lamba", 3], ["aydinlatma", 2], ["lamba yanmi", 3], ["karanlik", 2], ["direk", 1]],
  "LIGHT.EXPOSED_CABLE": [["kablo", 3], ["elektrik teli", 3], ["kivilcim", 3], ["acikta kablo", 3], ["sigorta kutusu", 2]],
  "PARK.PLAYGROUND": [["oyun grubu", 3], ["oyun alani", 3], ["salincak", 3], ["kaydirak", 3], ["park$", 1], ["parkta$", 1], ["parki$", 1]],
  "WEATHER.FLOOD": [["su basti", 3], ["su baskin", 3], ["sel$", 3], ["selde$", 3], ["gollen", 3], ["su birik", 2], ["bodrum", 1]],
  "WEATHER.ICE": [["buzlan", 3], ["buz", 2], ["kaygan", 2], ["tuzla", 3], ["kayiyor", 2], ["kayip dus", 2]],
  "WEATHER.SNOW_BLOCKED": [["yol kapan", 3], ["gecit vermi", 3], ["mahsur", 3], ["kardan kapa", 3]],
  "WEATHER.SNOW_ACCUMULATION": [["kar$", 2], ["kari$", 2], ["karda$", 2], ["kardan$", 2], ["karla$", 2], ["kar birik", 3], ["kurenmemis", 3], ["kurenme", 2], ["diz boyu", 3], ["kar yigin", 3]],
  "WEATHER.ROOF_ICE": [["cati$", 3], ["catida", 3], ["catisi", 3], ["catinin", 3], ["kar kutle", 3], ["catidan kar", 3], ["catida buz", 3]],
  "WEATHER.ICICLE": [["sacak", 3], ["buz sarkit", 3], ["sarkit", 2]],
  "WEATHER.TREE_FALL": [["agac", 3], ["devril", 2], ["dal kop", 3], ["dal dus", 3]],
};

export type SignalKind = "LIFE_SAFETY" | "HAZARD" | "VULNERABLE" | "MOBILITY" | "MAGNITUDE" | "DURATION" | "EXPLICIT" | "DOWNGRADE";

export interface UrgencySignal {
  phrase: string;
  points: number;
  kind: SignalKind;
  label: string;
}

export const URGENCY_SIGNALS: readonly UrgencySignal[] = [
  // Can güvenliği
  { phrase: "yarali", points: 3, kind: "LIFE_SAFETY", label: "Yaralanma" },
  { phrase: "yaralan", points: 3, kind: "LIFE_SAFETY", label: "Yaralanma" },
  { phrase: "kaza$", points: 3, kind: "LIFE_SAFETY", label: "Kaza" },
  { phrase: "kazaya$", points: 3, kind: "LIFE_SAFETY", label: "Kaza" },
  { phrase: "kazasi", points: 3, kind: "LIFE_SAFETY", label: "Kaza" },
  { phrase: "dustu", points: 3, kind: "LIFE_SAFETY", label: "Düşme yaşandı" },
  { phrase: "dusme", points: 2, kind: "LIFE_SAFETY", label: "Düşme tehlikesi" },
  { phrase: "dusebilir", points: 2, kind: "LIFE_SAFETY", label: "Düşme tehlikesi" },
  { phrase: "olebilir", points: 3, kind: "LIFE_SAFETY", label: "Hayati tehlike" },
  { phrase: "can guvenl", points: 3, kind: "LIFE_SAFETY", label: "Can güvenliği" },
  { phrase: "hayati", points: 3, kind: "LIFE_SAFETY", label: "Hayati tehlike" },
  { phrase: "ambulans", points: 3, kind: "LIFE_SAFETY", label: "Ambulans" },
  // Tehlikeli durum
  { phrase: "elektrik carp", points: 3, kind: "HAZARD", label: "Elektrik çarpması riski" },
  { phrase: "gaz koku", points: 3, kind: "HAZARD", label: "Gaz kokusu" },
  { phrase: "yangin", points: 3, kind: "HAZARD", label: "Yangın" },
  { phrase: "kivilcim", points: 3, kind: "HAZARD", label: "Kıvılcım" },
  { phrase: "patlama", points: 3, kind: "HAZARD", label: "Patlama" },
  { phrase: "cokme", points: 3, kind: "HAZARD", label: "Çökme" },
  { phrase: "tehlike", points: 2, kind: "HAZARD", label: "Tehlike bildirildi" },
  // Kırılgan gruplar / kritik yerler
  { phrase: "cocuk", points: 2, kind: "VULNERABLE", label: "Çocuklar" },
  { phrase: "ogrenci", points: 2, kind: "VULNERABLE", label: "Öğrenciler" },
  { phrase: "okul", points: 2, kind: "VULNERABLE", label: "Okul çevresi" },
  { phrase: "kres", points: 2, kind: "VULNERABLE", label: "Kreş çevresi" },
  { phrase: "hastane", points: 2, kind: "VULNERABLE", label: "Hastane çevresi" },
  { phrase: "yasli", points: 2, kind: "VULNERABLE", label: "Yaşlılar" },
  { phrase: "engelli", points: 2, kind: "VULNERABLE", label: "Engelli bireyler" },
  { phrase: "tekerlekli sandalye", points: 2, kind: "VULNERABLE", label: "Engelli bireyler" },
  { phrase: "bebek", points: 2, kind: "VULNERABLE", label: "Bebek arabası / bebek" },
  // Ulaşım
  { phrase: "gecilmiyor", points: 2, kind: "MOBILITY", label: "Geçiş yok" },
  { phrase: "kapandi", points: 2, kind: "MOBILITY", label: "Yol kapandı" },
  { phrase: "mahsur", points: 2, kind: "MOBILITY", label: "Mahsur kalanlar" },
  { phrase: "arac gecemiyor", points: 2, kind: "MOBILITY", label: "Araç geçemiyor" },
  { phrase: "patinaj", points: 1, kind: "MOBILITY", label: "Araçlar patinaj yapıyor" },
  { phrase: "trafik kilit", points: 2, kind: "MOBILITY", label: "Trafik kilitlendi" },
  // Büyüklük
  { phrase: "kocaman", points: 1, kind: "MAGNITUDE", label: "Büyük hasar" },
  { phrase: "derin", points: 1, kind: "MAGNITUDE", label: "Derin" },
  { phrase: "tamamen", points: 1, kind: "MAGNITUDE", label: "Tamamen etkilendi" },
  { phrase: "butun sokak", points: 1, kind: "MAGNITUDE", label: "Tüm sokak etkilendi" },
  { phrase: "her yer", points: 1, kind: "MAGNITUDE", label: "Geniş alan" },
  // Süre / tekrar
  { phrase: "gunlerdir", points: 1, kind: "DURATION", label: "Günlerdir sürüyor" },
  { phrase: "haftalardir", points: 1, kind: "DURATION", label: "Haftalardır sürüyor" },
  { phrase: "aylardir", points: 1, kind: "DURATION", label: "Aylardır sürüyor" },
  { phrase: "yine", points: 1, kind: "DURATION", label: "Tekrarlayan sorun" },
  { phrase: "tekrar", points: 1, kind: "DURATION", label: "Tekrarlayan sorun" },
  { phrase: "her kis", points: 1, kind: "DURATION", label: "Her kış tekrarlıyor" },
  // Açık aciliyet ifadesi
  { phrase: "acil", points: 1, kind: "EXPLICIT", label: "Vatandaş 'acil' dedi" },
  // Hafifletici
  { phrase: "kucuk", points: -1, kind: "DOWNGRADE", label: "Küçük ölçekli" },
  { phrase: "hafif", points: -1, kind: "DOWNGRADE", label: "Hafif" },
  { phrase: "onemsiz", points: -2, kind: "DOWNGRADE", label: "Önemsiz olarak belirtildi" },
];

/** Her türün toplam katkı sınırı (tek bir türün puanı domine etmesini önler) */
export const KIND_CAP: Record<SignalKind, [min: number, max: number]> = {
  LIFE_SAFETY: [0, 4],
  HAZARD: [0, 3],
  VULNERABLE: [0, 2],
  MOBILITY: [0, 2],
  MAGNITUDE: [0, 1],
  DURATION: [0, 1],
  EXPLICIT: [0, 1],
  DOWNGRADE: [-2, 0],
};

/** Metinden ulaşım etkisi (yalnızca kış operasyonu kategorilerinde kullanılır) */
export const MOBILITY_TERMS: ReadonlyArray<readonly [phrase: string, impact: MobilityImpact]> = [
  ["yol kapan", "BLOCKED"],
  ["gecilmiyor", "BLOCKED"],
  ["gecit vermi", "BLOCKED"],
  ["mahsur", "BLOCKED"],
  ["arac gecemiyor", "VEHICLE_DIFFICULT"],
  ["patinaj", "VEHICLE_DIFFICULT"],
  ["araclar kay", "VEHICLE_DIFFICULT"],
  ["zor geciyor", "VEHICLE_DIFFICULT"],
  ["yaya", "PEDESTRIAN_DIFFICULT"],
  ["yuruyemi", "PEDESTRIAN_DIFFICULT"],
  ["dustu", "PEDESTRIAN_DIFFICULT"],
  ["kayip dus", "PEDESTRIAN_DIFFICULT"],
  ["yavas", "SLOWED"],
  ["trafik", "SLOWED"],
];
