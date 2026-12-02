/**
 * Erzurum pilot verisi (Yakutiye, Palandöken, Aziziye merkez ilçeleri).
 *
 * Koordinatlar OpenStreetMap üzerindeki bilinen yer işaretlerine göre YAKLAŞIK değerlerdir
 * (±100–300 m). Mahalleler sınır poligonu yerine merkez noktasıyla tanımlanmıştır; sistem
 * bir sorunu en yakın mahalle merkezine atar. Gerçek kullanımda mahalle sınırları
 * belediyenin GeoJSON verisiyle içe aktarılmalıdır.
 */
import type { CategoryGroup, FacilityType } from "../../src/generated/prisma/enums.ts";

export const CITY_CENTER = { latitude: 39.9055, longitude: 41.2658 };

export interface DepartmentSeed {
  code: string;
  name: string;
  email: string;
}

export const DEPARTMENTS: DepartmentSeed[] = [
  { code: "FEN", name: "Fen İşleri Dairesi Başkanlığı", email: "fen@kentgoz.test" },
  { code: "ESKI", name: "ESKİ — Su ve Kanalizasyon İdaresi", email: "eski@kentgoz.test" },
  { code: "TEMIZLIK", name: "Temizlik İşleri Dairesi Başkanlığı", email: "temizlik@kentgoz.test" },
  { code: "AYDINLATMA", name: "Elektrik ve Aydınlatma Şube Müdürlüğü", email: "aydinlatma@kentgoz.test" },
  { code: "ULASIM", name: "Ulaşım Dairesi Başkanlığı", email: "ulasim@kentgoz.test" },
  { code: "PARK", name: "Park ve Bahçeler Dairesi Başkanlığı", email: "park@kentgoz.test" },
  { code: "AFET", name: "Karla Mücadele ve Afet Koordinasyon Merkezi", email: "afet@kentgoz.test" },
  { code: "ITFAIYE", name: "İtfaiye Daire Başkanlığı", email: "itfaiye@kentgoz.test" },
];

export interface DistrictSeed {
  code: string;
  name: string;
}

export const DISTRICTS: DistrictSeed[] = [
  { code: "YAKUTIYE", name: "Yakutiye" },
  { code: "PALANDOKEN", name: "Palandöken" },
  { code: "AZIZIYE", name: "Aziziye" },
];

export interface NeighbourhoodSeed {
  district: string;
  name: string;
  latitude: number;
  longitude: number;
  population: number;
}

export const NEIGHBOURHOODS: NeighbourhoodSeed[] = [
  { district: "YAKUTIYE", name: "Lalapaşa", latitude: 39.9063, longitude: 41.2735, population: 9_800 },
  { district: "YAKUTIYE", name: "Muratpaşa", latitude: 39.9092, longitude: 41.2795, population: 11_200 },
  { district: "YAKUTIYE", name: "Kazımkarabekir Paşa", latitude: 39.9118, longitude: 41.2672, population: 14_500 },
  { district: "YAKUTIYE", name: "Şükrüpaşa", latitude: 39.9168, longitude: 41.2555, population: 32_000 },
  { district: "YAKUTIYE", name: "Rabia Ana", latitude: 39.9012, longitude: 41.2830, population: 8_700 },
  { district: "YAKUTIYE", name: "Kurtuluş", latitude: 39.9205, longitude: 41.2705, population: 12_400 },
  { district: "YAKUTIYE", name: "Ömer Nasuhi Bilmen", latitude: 39.9265, longitude: 41.2560, population: 18_900 },
  { district: "PALANDOKEN", name: "Yunus Emre", latitude: 39.8930, longitude: 41.2545, population: 27_500 },
  { district: "PALANDOKEN", name: "Hüseyin Avni Ulaş", latitude: 39.8875, longitude: 41.2705, population: 21_300 },
  { district: "PALANDOKEN", name: "Abdurrahman Gazi", latitude: 39.8962, longitude: 41.2862, population: 16_800 },
  { district: "PALANDOKEN", name: "Osmangazi", latitude: 39.8835, longitude: 41.2590, population: 19_600 },
  { district: "PALANDOKEN", name: "Yenişehir", latitude: 39.8905, longitude: 41.2480, population: 24_100 },
  { district: "PALANDOKEN", name: "Üniversite", latitude: 39.9000, longitude: 41.2420, population: 6_500 },
  { district: "AZIZIYE", name: "Dadaşkent", latitude: 39.9195, longitude: 41.2235, population: 38_000 },
  { district: "AZIZIYE", name: "Ilıca", latitude: 39.9535, longitude: 41.1085, population: 14_000 },
];

export interface FacilitySeed {
  type: FacilityType;
  name: string;
  latitude: number;
  longitude: number;
}

export const CRITICAL_FACILITIES: FacilitySeed[] = [
  { type: "HOSPITAL", name: "Atatürk Üniversitesi Araştırma Hastanesi", latitude: 39.9017, longitude: 41.2483 },
  { type: "HOSPITAL", name: "Bölge Eğitim ve Araştırma Hastanesi", latitude: 39.9125, longitude: 41.2622 },
  { type: "HOSPITAL", name: "Erzurum Şehir Hastanesi", latitude: 39.8895, longitude: 41.2425 },
  { type: "SCHOOL", name: "Erzurum Lisesi", latitude: 39.9076, longitude: 41.2774 },
  { type: "SCHOOL", name: "Dadaşkent İlkokulu", latitude: 39.9188, longitude: 41.2248 },
  { type: "SCHOOL", name: "Yenişehir Ortaokulu", latitude: 39.8912, longitude: 41.2498 },
  { type: "TRANSPORT_HUB", name: "Erzurum Garı", latitude: 39.9196, longitude: 41.2690 },
  { type: "TRANSPORT_HUB", name: "Şehirlerarası Otobüs Terminali", latitude: 39.9335, longitude: 41.2418 },
  { type: "TRANSPORT_HUB", name: "Erzurum Havalimanı", latitude: 39.9565, longitude: 41.1702 },
  { type: "ELDERLY_CARE", name: "Huzurevi Yaşlı Bakım Merkezi", latitude: 39.8968, longitude: 41.2705 },
];

export interface CategorySeed {
  code: string;
  group: CategoryGroup;
  nameTr: string;
  nameEn: string;
  department: string;
  baseWeight: number;
  dedupRadiusM: number;
  isWeatherSensitive: boolean;
  /** Kış operasyonu: ulaşım etkisi sorulur, kapatırken müdahale (küreme/tuzlama…) işaretlenir */
  winterOps?: boolean;
  icon: string;
  color: string;
}

export const CATEGORIES: CategorySeed[] = [
  // Altyapı
  { code: "INFRA.WATER_LEAK", group: "INFRASTRUCTURE", nameTr: "Su borusu patlağı / sızıntı", nameEn: "Water main leak", department: "ESKI", baseWeight: 8, dedupRadiusM: 50, isWeatherSensitive: true, icon: "droplet", color: "#1D4ED8" },
  { code: "INFRA.SEWER_OVERFLOW", group: "INFRASTRUCTURE", nameTr: "Kanalizasyon taşması", nameEn: "Sewer overflow", department: "ESKI", baseWeight: 8, dedupRadiusM: 50, isWeatherSensitive: true, icon: "waves", color: "#7C3AED" },
  { code: "INFRA.MANHOLE", group: "INFRASTRUCTURE", nameTr: "Açık / kırık rögar kapağı", nameEn: "Open or broken manhole", department: "ESKI", baseWeight: 9, dedupRadiusM: 30, isWeatherSensitive: false, icon: "circle-alert", color: "#B91C1C" },
  { code: "INFRA.STORM_DRAIN", group: "INFRASTRUCTURE", nameTr: "Tıkalı yağmur suyu ızgarası", nameEn: "Blocked storm drain", department: "ESKI", baseWeight: 6, dedupRadiusM: 50, isWeatherSensitive: true, icon: "grid", color: "#0891B2" },
  // Atık
  { code: "WASTE.CONTAINER_OVERFLOW", group: "WASTE", nameTr: "Taşan çöp konteyneri", nameEn: "Overflowing waste container", department: "TEMIZLIK", baseWeight: 5, dedupRadiusM: 50, isWeatherSensitive: false, icon: "trash", color: "#15803D" },
  { code: "WASTE.ILLEGAL_DUMPING", group: "WASTE", nameTr: "Kaçak moloz / atık dökümü", nameEn: "Illegal dumping", department: "TEMIZLIK", baseWeight: 5, dedupRadiusM: 75, isWeatherSensitive: false, icon: "truck", color: "#4D7C0F" },
  { code: "WASTE.CONTAINER_FULL", group: "WASTE", nameTr: "Dolu konteyner (sensör)", nameEn: "Full container (sensor)", department: "TEMIZLIK", baseWeight: 5, dedupRadiusM: 15, isWeatherSensitive: false, icon: "gauge", color: "#16A34A" },
  { code: "WASTE.LITTERING", group: "WASTE", nameTr: "Konteyner dışına / yol kenarına atılmış çöp", nameEn: "Littering outside containers", department: "TEMIZLIK", baseWeight: 4, dedupRadiusM: 50, isWeatherSensitive: false, icon: "trash-2", color: "#84CC16" },
  { code: "WASTE.DAMAGED_CONTAINER", group: "WASTE", nameTr: "Hasarlı konteyner", nameEn: "Damaged container", department: "TEMIZLIK", baseWeight: 3, dedupRadiusM: 30, isWeatherSensitive: false, icon: "package-x", color: "#65A30D" },
  // Karayolu
  { code: "ROAD.POTHOLE", group: "ROAD", nameTr: "Yol çukuru / asfalt bozulması", nameEn: "Pothole", department: "FEN", baseWeight: 7, dedupRadiusM: 50, isWeatherSensitive: true, icon: "construction", color: "#C2410C" },
  { code: "ROAD.SIDEWALK", group: "ROAD", nameTr: "Kırık kaldırım / parke", nameEn: "Broken sidewalk", department: "FEN", baseWeight: 4, dedupRadiusM: 50, isWeatherSensitive: false, icon: "footprints", color: "#EA580C" },
  { code: "ROAD.TRAFFIC_LIGHT", group: "ROAD", nameTr: "Arızalı trafik ışığı", nameEn: "Faulty traffic light", department: "ULASIM", baseWeight: 9, dedupRadiusM: 30, isWeatherSensitive: false, icon: "traffic-cone", color: "#DC2626" },
  { code: "ROAD.TRAFFIC_DISRUPTION", group: "ROAD", nameTr: "Trafik sıkışıklığı / akış bozulması", nameEn: "Traffic disruption", department: "ULASIM", baseWeight: 6, dedupRadiusM: 150, isWeatherSensitive: true, icon: "car", color: "#B45309" },
  { code: "ROAD.SIGNAGE", group: "ROAD", nameTr: "Hasarlı / eksik trafik levhası", nameEn: "Damaged road sign", department: "ULASIM", baseWeight: 5, dedupRadiusM: 30, isWeatherSensitive: false, icon: "signpost", color: "#F97316" },
  // Aydınlatma
  { code: "LIGHT.STREETLIGHT", group: "LIGHTING", nameTr: "Yanmayan sokak lambası", nameEn: "Streetlight out", department: "AYDINLATMA", baseWeight: 5, dedupRadiusM: 50, isWeatherSensitive: false, icon: "lamp", color: "#CA8A04" },
  { code: "LIGHT.EXPOSED_CABLE", group: "LIGHTING", nameTr: "Açıkta elektrik kablosu", nameEn: "Exposed electrical cable", department: "AYDINLATMA", baseWeight: 10, dedupRadiusM: 30, isWeatherSensitive: false, icon: "zap", color: "#A16207" },
  // Park
  { code: "PARK.PLAYGROUND", group: "PARKS", nameTr: "Hasarlı oyun grubu", nameEn: "Damaged playground", department: "PARK", baseWeight: 4, dedupRadiusM: 50, isWeatherSensitive: false, icon: "trees", color: "#16A34A" },
  // Meteorolojik olaylar
  { code: "WEATHER.FLOOD", group: "WEATHER", nameTr: "Su baskını / göllenme", nameEn: "Flooding", department: "AFET", baseWeight: 9, dedupRadiusM: 75, isWeatherSensitive: true, icon: "cloud-rain", color: "#2563EB" },
  { code: "WEATHER.SNOW_ACCUMULATION", group: "WEATHER", nameTr: "Yoğun kar birikimi", nameEn: "Heavy snow accumulation", department: "AFET", baseWeight: 8, dedupRadiusM: 100, isWeatherSensitive: true, winterOps: true, icon: "cloud-snow", color: "#60A5FA" },
  { code: "WEATHER.ICE", group: "WEATHER", nameTr: "Buzlanma — tuzlama gerekli (yol / kaldırım)", nameEn: "Icy road or pavement", department: "AFET", baseWeight: 7, dedupRadiusM: 75, isWeatherSensitive: true, winterOps: true, icon: "snowflake", color: "#0EA5E9" },
  { code: "WEATHER.SNOW_BLOCKED", group: "WEATHER", nameTr: "Kar nedeniyle kapanan yol", nameEn: "Road blocked by snow", department: "AFET", baseWeight: 9, dedupRadiusM: 100, isWeatherSensitive: true, winterOps: true, icon: "cloud-snow", color: "#38BDF8" },
  { code: "WEATHER.ROOF_ICE", group: "WEATHER", nameTr: "Çatıda kar / buz kütlesi (düşme tehlikesi)", nameEn: "Snow or ice mass on roof", department: "ITFAIYE", baseWeight: 9, dedupRadiusM: 30, isWeatherSensitive: true, winterOps: true, icon: "home", color: "#7C3AED" },
  { code: "WEATHER.ICICLE", group: "WEATHER", nameTr: "Tehlikeli saçak buzu", nameEn: "Dangerous icicles", department: "ITFAIYE", baseWeight: 8, dedupRadiusM: 30, isWeatherSensitive: true, winterOps: true, icon: "triangle-alert", color: "#0284C7" },
  { code: "WEATHER.TREE_FALL", group: "WEATHER", nameTr: "Devrilen ağaç / dal", nameEn: "Fallen tree", department: "PARK", baseWeight: 7, dedupRadiusM: 50, isWeatherSensitive: true, icon: "tree-pine", color: "#166534" },
];

/** Tekilleştirme (merge) açık olan gruplar */
export const MERGE_ENABLED_GROUPS: CategoryGroup[] = ["INFRASTRUCTURE", "WASTE", "ROAD", "LIGHTING", "WEATHER"];

export interface TeamSeed {
  department: string;
  name: string;
  district: string | null;
  vehicleCode: string;
}

export const TEAMS: TeamSeed[] = [
  { department: "FEN", name: "Asfalt Ekibi 1", district: "YAKUTIYE", vehicleCode: "25 FEN 101" },
  { department: "FEN", name: "Asfalt Ekibi 2", district: "PALANDOKEN", vehicleCode: "25 FEN 102" },
  { department: "FEN", name: "Kaldırım ve Parke Ekibi", district: null, vehicleCode: "25 FEN 110" },
  { department: "ESKI", name: "Kanal Açma Ekibi", district: null, vehicleCode: "25 ESK 201" },
  { department: "ESKI", name: "Su Arıza Ekibi", district: null, vehicleCode: "25 ESK 205" },
  { department: "TEMIZLIK", name: "Çöp Toplama — Merkez", district: "YAKUTIYE", vehicleCode: "25 TMZ 301" },
  { department: "TEMIZLIK", name: "Çöp Toplama — Palandöken", district: "PALANDOKEN", vehicleCode: "25 TMZ 302" },
  { department: "TEMIZLIK", name: "Moloz ve Konteyner Ekibi", district: null, vehicleCode: "25 TMZ 310" },
  { department: "AYDINLATMA", name: "Aydınlatma Bakım Ekibi", district: null, vehicleCode: "25 ELK 401" },
  { department: "ULASIM", name: "Sinyalizasyon Ekibi", district: null, vehicleCode: "25 ULS 501" },
  { department: "PARK", name: "Ağaç Bakım Ekibi", district: null, vehicleCode: "25 PRK 601" },
  { department: "AFET", name: "Karla Mücadele Ekibi 1", district: "YAKUTIYE", vehicleCode: "25 AFT 701" },
  { department: "AFET", name: "Karla Mücadele Ekibi 2", district: "PALANDOKEN", vehicleCode: "25 AFT 702" },
  { department: "AFET", name: "Tuzlama Ekibi", district: null, vehicleCode: "25 AFT 710" },
  { department: "ITFAIYE", name: "İtfaiye Çatı ve Saçak Ekibi", district: null, vehicleCode: "25 ITF 120" },
];

/**
 * Sentetik veri senaryoları — analiz ekranlarında anlamlı desenler oluşturmak için.
 * `daysAgo` olayların kaç gün önce yaşandığını, `delayFactor` çözüm süresinin SLA'ya göre
 * kaç kat uzadığını, `chain` ise aynı noktada çözülüp tekrar eden (kronik) zinciri ifade eder.
 */
export interface ScenarioSeed {
  key: string;
  label: string;
  category: string;
  center: { latitude: number; longitude: number };
  spreadM: number;
  /** Her olayın kaç gün önce bildirildiği */
  daysAgo: number[];
  delayFactor: number;
  /** true: tüm olaylar aynı noktada çözülüp tekrar eden zincir */
  chain: boolean;
  reportsPerIssue: [number, number];
  /** Zincirin son olayı hâlâ açık (komuta ekranında "tekrar eden" iş olarak görünür) */
  lastOpen?: boolean;
  /** Son N gün içindeki olaylar açık kalır (demo anında sürmekte olan kış operasyonu) */
  openWithinDays?: number;
}

export const SCENARIOS: ScenarioSeed[] = [
  {
    key: "gar-flood",
    label: "Gar Kavşağı altgeçidi — yağış sonrası tekrarlayan su baskını",
    category: "WEATHER.FLOOD",
    center: { latitude: 39.919, longitude: 41.2697 },
    spreadM: 15,
    daysAgo: [110, 75, 40, 6],
    delayFactor: 1.6,
    chain: true,
    reportsPerIssue: [6, 14],
    lastOpen: true,
  },
  {
    key: "cumhuriyet-potholes",
    label: "Cumhuriyet Caddesi — yoğun yol çukuru bildirimi",
    category: "ROAD.POTHOLE",
    center: { latitude: 39.9058, longitude: 41.2745 },
    spreadM: 260,
    daysAgo: [118, 102, 88, 70, 55, 41, 29, 24, 19, 15, 11, 8, 5, 2],
    delayFactor: 1.2,
    chain: false,
    reportsPerIssue: [1, 5],
  },
  {
    key: "carsi-waste",
    label: "Taşmağazalar / Çarşı — sık taşan konteynerler",
    category: "WASTE.CONTAINER_OVERFLOW",
    center: { latitude: 39.9046, longitude: 41.2790 },
    spreadM: 120,
    daysAgo: [60, 45, 28, 26, 23, 21, 18, 16, 14, 12, 10, 8, 6, 4, 3, 1],
    delayFactor: 0.7,
    chain: false,
    reportsPerIssue: [1, 4],
  },
  {
    key: "dadaskent-lights",
    label: "Dadaşkent — çözümü geciken aydınlatma arızaları",
    category: "LIGHT.STREETLIGHT",
    center: { latitude: 39.9203, longitude: 41.2228 },
    spreadM: 220,
    daysAgo: [27, 24, 21, 19, 16, 13, 9, 4],
    delayFactor: 3.5,
    chain: false,
    reportsPerIssue: [1, 3],
  },
  {
    key: "yenisehir-sewer",
    label: "Yenişehir — çözülüp tekrar eden kanalizasyon taşması",
    category: "INFRA.SEWER_OVERFLOW",
    center: { latitude: 39.8908, longitude: 41.2502 },
    spreadM: 12,
    daysAgo: [80, 52, 25, 3],
    delayFactor: 1.1,
    chain: true,
    reportsPerIssue: [2, 6],
    lastOpen: true,
  },
  {
    key: "kayakyolu-ice",
    label: "Kayakyolu — aralık ayı buzlanma kümesi",
    category: "WEATHER.ICE",
    center: { latitude: 39.8852, longitude: 41.2722 },
    spreadM: 320,
    daysAgo: [13, 12, 10, 9, 7, 5, 4, 2, 1],
    delayFactor: 1.4,
    chain: false,
    reportsPerIssue: [1, 6],
    openWithinDays: 1,
  },
  {
    key: "kale-icicles",
    label: "Kale / Havuzbaşı — tarihi yapılarda saçak buzu",
    category: "WEATHER.ICICLE",
    center: { latitude: 39.9068, longitude: 41.2722 },
    spreadM: 150,
    daysAgo: [9, 7, 5, 3, 1],
    delayFactor: 1.0,
    chain: false,
    reportsPerIssue: [1, 4],
    openWithinDays: 1,
  },
  {
    key: "palandoken-snow",
    label: "Palandöken yolu — yoğun kar birikimi, araç geçişi zorlaşıyor",
    category: "WEATHER.SNOW_ACCUMULATION",
    center: { latitude: 39.8705, longitude: 41.2785 },
    spreadM: 350,
    daysAgo: [6, 4, 3, 2, 1, 0],
    delayFactor: 1.3,
    chain: false,
    reportsPerIssue: [2, 7],
    openWithinDays: 1,
  },
  {
    key: "carsi-roof-ice",
    label: "Çarşı / Taşmağazalar — eski binaların çatısında kar ve buz kütlesi",
    category: "WEATHER.ROOF_ICE",
    center: { latitude: 39.905, longitude: 41.2785 },
    spreadM: 140,
    daysAgo: [5, 3, 2, 1, 0],
    delayFactor: 1.0,
    chain: false,
    reportsPerIssue: [1, 4],
    openWithinDays: 1,
  },
  {
    key: "carsi-littering",
    label: "Çarşı — konteyner taşınca çöp poşetleri yol kenarına bırakılıyor",
    category: "WASTE.LITTERING",
    center: { latitude: 39.9046, longitude: 41.279 },
    spreadM: 40,
    daysAgo: [42, 31, 22, 15, 9, 4, 1],
    delayFactor: 1.0,
    chain: false,
    reportsPerIssue: [1, 3],
    openWithinDays: 1,
  },
  {
    key: "dadaskent-roadside-litter",
    label: "Dadaşkent çıkışı — konteyner olmayan yol kenarında biriken çöp",
    category: "WASTE.LITTERING",
    center: { latitude: 39.923, longitude: 41.215 },
    spreadM: 70,
    daysAgo: [36, 21, 12, 6, 2],
    delayFactor: 1.8,
    chain: false,
    reportsPerIssue: [1, 2],
    openWithinDays: 2,
  },
  {
    key: "kampus-sidewalk",
    label: "Atatürk Üniversitesi kampüsü — kırık kaldırımlar",
    category: "ROAD.SIDEWALK",
    center: { latitude: 39.9002, longitude: 41.2440 },
    spreadM: 260,
    daysAgo: [50, 33, 22, 17, 9, 6],
    delayFactor: 1.8,
    chain: false,
    reportsPerIssue: [1, 3],
  },
  {
    key: "abdurrahmangazi-dumping",
    label: "Abdurrahman Gazi — kaçak moloz dökümü, yavaş müdahale",
    category: "WASTE.ILLEGAL_DUMPING",
    center: { latitude: 39.8960, longitude: 41.2862 },
    spreadM: 160,
    daysAgo: [29, 23, 17, 12, 6],
    delayFactor: 2.6,
    chain: false,
    reportsPerIssue: [1, 3],
  },
];

/** Yoğun yağış günleri (kaç gün önce) — su baskını senaryosuyla uyumlu */
export const HEAVY_RAIN_DAYS_AGO = [110, 75, 40, 6, 52, 80, 25];

export const FIRST_NAMES = [
  "Ahmet", "Mehmet", "Ayşe", "Fatma", "Mustafa", "Zeynep", "Emre", "Elif", "Hüseyin", "Merve",
  "Yusuf", "Büşra", "Ömer", "Kübra", "İbrahim", "Esra", "Kerem", "Selin", "Murat", "Hatice",
  "Burak", "Rabia", "Furkan", "Seda", "Oğuz", "Tuğba", "Serkan", "Gamze", "Enes", "Nur",
];

export const LAST_NAMES = [
  "Yılmaz", "Kaya", "Demir", "Çelik", "Şahin", "Yıldız", "Aydın", "Öztürk", "Arslan", "Doğan",
  "Kılıç", "Aslan", "Çetin", "Kara", "Koç", "Kurt", "Özdemir", "Polat", "Tekin", "Erdem",
];

/**
 * Birimlerin şantiye / garaj konumları (yaklaşık). "Merkezden çıkış" maliyeti bu noktalardan hesaplanır.
 */
export const DEPOTS: Record<string, { latitude: number; longitude: number }> = {
  FEN: { latitude: 39.9405, longitude: 41.2475 },
  ESKI: { latitude: 39.929, longitude: 41.258 },
  TEMIZLIK: { latitude: 39.945, longitude: 41.23 },
  AYDINLATMA: { latitude: 39.933, longitude: 41.265 },
  ULASIM: { latitude: 39.927, longitude: 41.247 },
  PARK: { latitude: 39.899, longitude: 41.23 },
  AFET: { latitude: 39.938, longitude: 41.26 },
  ITFAIYE: { latitude: 39.9135, longitude: 41.2655 },
};

/**
 * Demo anında sahada olan ekipler ve son konumları. Diğer ekipler vardiya dışıdır (merkezde).
 * Konumlar FIELD_LOCATION_TTL_MIN (varsayılan 45 dk) sonra bayatlar; `npm run demo:field` tazeler.
 */
export const FIELD_POSITIONS: Record<string, { status: "AVAILABLE" | "ON_TASK"; latitude: number; longitude: number }> = {
  "Asfalt Ekibi 1": { status: "AVAILABLE", latitude: 39.9075, longitude: 41.2705 },
  "Asfalt Ekibi 2": { status: "ON_TASK", latitude: 39.887, longitude: 41.265 },
  "Su Arıza Ekibi": { status: "AVAILABLE", latitude: 39.895, longitude: 41.253 },
  "Çöp Toplama — Merkez": { status: "AVAILABLE", latitude: 39.904, longitude: 41.281 },
  "Aydınlatma Bakım Ekibi": { status: "AVAILABLE", latitude: 39.915, longitude: 41.235 },
  "Karla Mücadele Ekibi 1": { status: "AVAILABLE", latitude: 39.908, longitude: 41.273 },
  "Karla Mücadele Ekibi 2": { status: "ON_TASK", latitude: 39.886, longitude: 41.27 },
  "Tuzlama Ekibi": { status: "AVAILABLE", latitude: 39.893, longitude: 41.258 },
  "İtfaiye Çatı ve Saçak Ekibi": { status: "AVAILABLE", latitude: 39.909, longitude: 41.276 },
};

/**
 * Kent izleme kameraları (yaklaşık konumlar). Demo için yayın türü SIMULATED: tarayıcı,
 * `simulationProfile` sahnesine göre canlı görüntü üretir. Gerçek kurulumda streamType
 * HLS / MJPEG / SNAPSHOT ve streamUrl belediyenin kamera sunucusunu gösterir.
 */
export interface CameraSeed {
  code: string;
  name: string;
  latitude: number;
  longitude: number;
  headingDeg: number;
  department: string;
  profile: "clear" | "clear_traffic" | "snow_light" | "snow_heavy" | "ice" | "roof_ice";
}

export const CAMERAS: CameraSeed[] = [
  { code: "KAM-01", name: "Cumhuriyet Cd. · Yakutiye Medresesi", latitude: 39.9058, longitude: 41.2742, headingDeg: 90, department: "ULASIM", profile: "clear_traffic" },
  { code: "KAM-02", name: "Gar Kavşağı Altgeçidi", latitude: 39.9188, longitude: 41.2699, headingDeg: 180, department: "ULASIM", profile: "snow_light" },
  { code: "KAM-03", name: "Kale Çevresi · Tebriz Kapı", latitude: 39.9075, longitude: 41.2712, headingDeg: 45, department: "AFET", profile: "roof_ice" },
  { code: "KAM-04", name: "Kayakyolu Caddesi", latitude: 39.8852, longitude: 41.2722, headingDeg: 170, department: "AFET", profile: "snow_heavy" },
  { code: "KAM-05", name: "Palandöken Yolu · Ejder Kavşağı", latitude: 39.8705, longitude: 41.2785, headingDeg: 160, department: "AFET", profile: "snow_heavy" },
  { code: "KAM-06", name: "Dadaşkent Girişi", latitude: 39.919, longitude: 41.229, headingDeg: 270, department: "ULASIM", profile: "snow_light" },
  { code: "KAM-07", name: "Atatürk Üniversitesi Kavşağı", latitude: 39.901, longitude: 41.245, headingDeg: 300, department: "ULASIM", profile: "clear" },
  { code: "KAM-08", name: "Yenişehir Bulvarı", latitude: 39.892, longitude: 41.25, headingDeg: 0, department: "AFET", profile: "ice" },
  { code: "KAM-09", name: "Şehirlerarası Otobüs Terminali", latitude: 39.9325, longitude: 41.2425, headingDeg: 120, department: "ULASIM", profile: "clear_traffic" },
  { code: "KAM-10", name: "Havalimanı Yolu · Ilıca Kavşağı", latitude: 39.944, longitude: 41.15, headingDeg: 250, department: "ULASIM", profile: "snow_light" },
  { code: "KAM-11", name: "Taşmağazalar · Çarşı", latitude: 39.9046, longitude: 41.2795, headingDeg: 210, department: "AFET", profile: "roof_ice" },
  { code: "KAM-12", name: "Abdurrahman Gazi Türbesi Yolu", latitude: 39.896, longitude: 41.286, headingDeg: 90, department: "ULASIM", profile: "clear" },
];

/** Vatandaş açıklama örnekleri — akıllı sınıflandırmanın demo verisi */
export const DESCRIPTIONS: Record<string, string[]> = {
  "ROAD.POTHOLE": [
    "Yolun ortasında derin bir çukur var, dün bir aracın lastiği patladı.",
    "Okul önündeki çukur günlerdir duruyor, öğrenciler servisten inerken tehlikeli.",
    "Asfalt çökmüş, küçük bir çukur oluşmuş.",
    "Kavşakta kocaman çukur var, araçlar ani fren yapıyor, kaza olabilir!",
  ],
  "ROAD.SIDEWALK": ["Kaldırım taşları yerinden çıkmış, yaşlı bir teyze takılıp düştü.", "Parke taşları kırık, tekerlekli sandalye geçemiyor."],
  "ROAD.TRAFFIC_LIGHT": ["Trafik ışıkları çalışmıyor, kavşakta araçlar birbirine giriyor.", "Yaya ışığı sürekli kırmızı yanıyor."],
  "ROAD.SIGNAGE": ["Dur levhası rüzgarda devrilmiş.", "Yön tabelası yamulmuş, okunmuyor."],
  "INFRA.WATER_LEAK": ["Su borusu patlamış, sokağa su fışkırıyor.", "Kaldırımdan günlerdir su sızıyor, buzlanma yapıyor."],
  "INFRA.SEWER_OVERFLOW": ["Kanalizasyon taştı, pis su sokağa yayıldı, koku çok ağır.", "Lağım yine taşmış, çocuklar oynayamıyor."],
  "INFRA.MANHOLE": ["Rögar kapağı açık, gece biri düşebilir!", "Rögar kapağı kırılmış, araçlar üzerinden geçerken ses yapıyor."],
  "INFRA.STORM_DRAIN": ["Yağmur suyu ızgarası tıkalı, yağmurda su birikiyor.", "Mazgal yapraklarla dolmuş."],
  "WASTE.CONTAINER_OVERFLOW": ["Çöp konteyneri taşmış, üç gündür çöp alınmadı.", "Konteynerin etrafı çöp dolu, köpekler dağıtıyor."],
  "WASTE.ILLEGAL_DUMPING": ["Boş arsaya kaçak moloz dökülmüş.", "İnşaat atığı yolun kenarına bırakılmış, yaya yolu kapandı."],
  "WASTE.LITTERING": [
    "Konteyner dolu olduğu için çöp poşetleri yol kenarına bırakılmış, köpekler dağıtıyor.",
    "Kaldırımın kenarına çöp atılmış, yaya yolu kirli.",
    "Konteynerin etrafı çöp poşeti dolu, koku çok ağır.",
  ],
  "ROAD.TRAFFIC_DISRUPTION": ["Kavşakta trafik kilitlendi, ışıklar yetersiz.", "Okul çıkışında araçlar ilerlemiyor."],
  "WASTE.DAMAGED_CONTAINER": ["Konteyner yanmış, kullanılamıyor.", "Konteynerin kapağı kırık."],
  "LIGHT.STREETLIGHT": ["Sokak lambası yanmıyor, gece sokak zifiri karanlık.", "Parkın yanındaki lambalar haftalardır yanmıyor, kadınlar gece geçmekten korkuyor."],
  "LIGHT.EXPOSED_CABLE": ["Direğin dibinde açıkta elektrik kablosu var, çocuklar oynuyor, elektrik çarpabilir!", "Sigorta kutusunun kapağı açık, kablolar görünüyor."],
  "PARK.PLAYGROUND": ["Parktaki salıncağın zinciri kopmuş.", "Kaydırak kırık, çocuklar için tehlikeli."],
  "WEATHER.FLOOD": ["Alt geçidi su bastı, araçlar mahsur kaldı!", "Yağmurdan sonra sokakta göllenme oldu, bodrumlara su girdi."],
  "WEATHER.ICE": ["Kaldırım buz tutmuş, yaşlı bir amca kayıp düştü, tuzlama yapılmamış.", "Yokuş buzlanmış, araçlar patinaj yapıyor."],
  "WEATHER.SNOW_BLOCKED": ["Yol kardan kapandı, ambulans giremiyor!", "Sokak kar yüzünden geçit vermiyor, mahsur kaldık."],
  "WEATHER.SNOW_ACCUMULATION": ["Kar küreme aracı gelmedi, diz boyu kar var, yayalar yürüyemiyor.", "Cadde kürenmemiş, araçlar zor geçiyor."],
  "WEATHER.ROOF_ICE": ["Binanın çatısında büyük kar kütlesi var, kaldırıma düşebilir.", "Çatıdan kar kayıyor, altından okul çocukları geçiyor."],
  "WEATHER.ICICLE": ["Saçaklarda kocaman buz sarkıtları var, yayaların üzerine düşebilir.", "Apartman saçağındaki buz sarkıtı tehlikeli."],
  "WEATHER.TREE_FALL": ["Fırtınada ağaç devrildi, yol kapandı.", "Kuru bir dal kopmuş, park halindeki aracın üzerine düştü."],
};

/**
 * Akıllı konteyner yerleşimi: mahalle merkezleri çevresine dağıtılır, çarşı gibi yoğun
 * noktalara ek konteynerler konur. Dolma hızı (%/saat) mahallenin yoğunluğuna göre değişir.
 */
export const CONTAINER_CLUSTERS: Array<{ name: string; latitude: number; longitude: number; count: number; rate: [number, number] }> = [
  { name: "Taşmağazalar / Çarşı", latitude: 39.9046, longitude: 41.279, count: 4, rate: [2.6, 3.8] },
  { name: "Cumhuriyet Caddesi", latitude: 39.9058, longitude: 41.2745, count: 3, rate: [1.8, 2.8] },
];

export const DRONES = [
  { code: "DRN-01", name: "Kartal-1", model: "Kış gözetim · termal kamera", department: "AFET" },
  { code: "DRN-02", name: "Kartal-2", model: "Atık / çevre gözetimi · 4K kamera", department: "TEMIZLIK" },
  { code: "DRN-03", name: "Kartal-3", model: "Trafik gözetimi · 4K kamera", department: "ULASIM" },
] as const;

/** Drone üssü (Büyükşehir hizmet binası çatısı, yaklaşık) */
export const DRONE_BASE = { latitude: 39.9331, longitude: 41.2648 };

/** Hazır uçuş rotaları (görev planlarken kullanılır) */
export const DRONE_ROUTES: Record<string, { name: string; purpose: "WINTER_SURVEY" | "WASTE_SURVEY" | "TRAFFIC" | "FLOOD" | "GENERAL"; waypoints: Array<{ latitude: number; longitude: number }> }> = {
  palandoken: {
    name: "Palandöken yolu kar taraması",
    purpose: "WINTER_SURVEY",
    waypoints: [
      { latitude: 39.8935, longitude: 41.2705 },
      { latitude: 39.8852, longitude: 41.2722 },
      { latitude: 39.8775, longitude: 41.2755 },
      { latitude: 39.8705, longitude: 41.2785 },
      { latitude: 39.8655, longitude: 41.2815 },
    ],
  },
  carsi: {
    name: "Çarşı ve Yakutiye atık taraması",
    purpose: "WASTE_SURVEY",
    waypoints: [
      { latitude: 39.9092, longitude: 41.2795 },
      { latitude: 39.9046, longitude: 41.279 },
      { latitude: 39.9012, longitude: 41.283 },
      { latitude: 39.9058, longitude: 41.2745 },
    ],
  },
  dadaskent: {
    name: "Dadaşkent çevre yolu taraması",
    purpose: "WASTE_SURVEY",
    waypoints: [
      { latitude: 39.9195, longitude: 41.2235 },
      { latitude: 39.923, longitude: 41.215 },
      { latitude: 39.927, longitude: 41.205 },
    ],
  },
};
