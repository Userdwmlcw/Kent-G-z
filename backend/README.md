# KentGöz API (backend)

Node.js 22 · TypeScript (strict) · Fastify 5 · Prisma 7 · PostgreSQL 16 + PostGIS 3 · H3

## Kurulum

```bash
cp .env.example .env
```

```bash
npm install
```

`npm install` sonunda Prisma Client otomatik üretilir (`src/generated/prisma`). Veritabanını hazırlamak için:

```bash
npm run db:deploy
```

```bash
npm run db:seed
```

```bash
npm run dev
```

| Komut | Açıklama |
|---|---|
| `npm run dev` | Geliştirme sunucusu (otomatik yeniden başlatma) |
| `npm run build` / `npm start` | Üretim derlemesi ve çalıştırma |
| `npm run typecheck` | Strict TypeScript kontrolü |
| `npm test` | Birim + entegrasyon testleri (gerçek PostGIS veritabanında) |
| `npm run db:migrate` | Şema değişikliğinden yeni migration üretir |
| `npm run db:deploy` | Migration'ları uygular |
| `npm run db:seed` | Erzurum pilot verisini yükler (**mevcut veriyi siler**) |
| `npm run demo:field` | Sahadaki ekiplerin ve uçuştaki dronların konum zamanını tazeler (sunum öncesi) |
| `npm run sim:sensors -- [tur] [saniye]` | Konteyner sensörlerini taklit eder: her turda doluluk okumaları gönderir (`X-Device-Key`) |
| `npm run sim:drone -- [DRN-kodu] [rota]` | Drone istasyonunu taklit eder: görevi alır, telemetri ve görüntülü tespit gönderir, görevi kapatır. Rotalar: `palandoken`, `carsi`, `dadaskent` |

Testler `TEST_DATABASE_URL` (varsayılan `postgresql://postgres:postgres@localhost:5432/kentgoz_test`) veritabanını kullanır ve çalışmadan önce migration'ları uygular. Veritabanında PostGIS eklentisinin kurulu olması gerekir.

## Demo hesapları (seed sonrası)

Tüm hesapların şifresi: `KentGoz!2026`

| Rol | E-posta |
|---|---|
| Yönetici | `admin@kentgoz.test` |
| Operatör | `operator@kentgoz.test` |
| Analist | `analist@kentgoz.test` |
| Birim yöneticisi | `mudur.fen@kentgoz.test`, `mudur.eski@kentgoz.test`, `mudur.temizlik@kentgoz.test`, `mudur.aydinlatma@kentgoz.test`, `mudur.ulasim@kentgoz.test`, `mudur.park@kentgoz.test`, `mudur.afet@kentgoz.test` |
| Saha ekibi | `saha{N}.1@kentgoz.test`, `saha{N}.2@kentgoz.test` (N = 1–13, ekip sırası `prisma/seed-data/erzurum.ts` içinde) |
| Vatandaş | `vatandas1@kentgoz.test` … `vatandas30@kentgoz.test` |

## Seed verisi — Erzurum

- 3 ilçe, 15 mahalle, 10 kritik tesis (hastane, okul, gar, havalimanı); koordinatlar yaklaşıktır
- 7 birim (Fen İşleri, ESKİ, Temizlik, Aydınlatma, Ulaşım, Park ve Bahçeler, Karla Mücadele/Afet), 13 saha ekibi
- 24 kategori; tekilleştirme Altyapı, Atık, Karayolu, Aydınlatma ve Meteorolojik gruplarda açık, Park grubunda kapalı
- Son 120 güne yayılmış ~210 sorun, ~500 vatandaş bildirimi. Analizlerde görünecek **senaryolar**:
  - Gar Kavşağı altgeçidi: her yoğun yağışta tekrarlayan su baskını (kronik zincir)
  - Yenişehir: çözülüp tekrar eden kanalizasyon taşması
  - Dadaşkent: çözümü geciken aydınlatma arızaları
  - Taşmağazalar / Çarşı: sık taşan konteynerler
  - Abdurrahman Gazi: yavaş müdahale edilen kaçak moloz dökümü
  - Kayakyolu buzlanma ve Kale çevresi saçak buzu kümeleri (aralık ayı)
  - Cumhuriyet Caddesi yol çukurları, kampüs kaldırımları
- 37 akıllı konteyner (48 saatlik okuma geçmişi; biri çevrimdışı), dolu olanlar için otomatik açılmış toplama görevleri; Çarşı ve Dadaşkent'te yol kenarı çöp kirliliği senaryoları
- 3 drone (Kartal-1 kış gözetimi uçuşta, Kartal-2 temizlik, Kartal-3 ulaşım), tamamlanmış görevler ve görüntülü 10 tespit (biri otomatik onaylı, biri yanlış alarm)
- 121 günlük hava gözlemi, yoğun yağış uyarıları ve **şu an aktif bir don uyarısı** (yeni buzlanma bildirimleri öncelik puanında +5 alır)

## Yanıt zarfı

Tüm uç noktalar aynı yapıyı döner:

```json
{ "success": true, "data": { } }
```

```json
{ "success": false, "error": { "code": "OUT_OF_SERVICE_AREA", "message": "Bildirilen konum belediye hizmet alanı dışında." } }
```

Doğrulama hatalarında `error.details` alan bazlı ayrıntıları içerir. Hata kodları: `src/lib/errors.ts`.

## Uç noktalar (`/api/v1`)

| Metod | Yol | Rol | Açıklama |
|---|---|---|---|
| POST | `/auth/login` | herkes | JWT erişim anahtarı |
| POST | `/auth/register` | herkes | Vatandaş kaydı (KVKK onayı zorunlu) |
| GET | `/public/categories` | herkes | Aktif kategoriler |
| GET | `/public/track/:code` | herkes | Takip koduyla durum (kişisel veri yok, konum ~100 m yuvarlanır) |
| GET | `/issues` | personel | Komuta haritası/akış: açık işler + son N günde çözülenler, `lifecycle` ve `urgency` alanlarıyla |
| GET | `/issues/:id` | personel, atanan ekip | Ayrıntı: fotoğraflar, açıklamalar, tarihçe, kronik nokta zinciri, koordinat (ondalık + DMS + Google Maps bağlantıları) |
| GET | `/teams` | personel | Ekipler: görev durumu, sahadaki son konum, açık iş sayısı |
| GET | `/work-orders/:issueId/team-suggestions` | operatör, birim yön., yönetici | **Saha öncelikli** ekip önerileri (mesafe, varış süresi, iş yükü) |
| GET | `/cameras` · `/cameras/:id` | personel | Kent kameraları: son gözlem, görüş alanındaki (300 m) açık işler, gözlem geçmişi |
| POST | `/cameras/:id/observations` | operatör, birim yön., yönetici | Anlık gözlem (normal / kar / buz / çatı buzu / trafik…); kameranın son durumunu günceller |
| POST | `/operations/reports` | operatör, birim yön., yönetici | **Merkez raporu**: kameradan veya doğrudan gözlemle sorun açar (JSON veya multipart + kamera karesi); `assignTeamId` verilirse aynı adımda saha ekibine gönderir |
| GET | `/dispatch/rank?categoryId&latitude&longitude` | operatör, birim yön., yönetici | Henüz açılmamış rapor için ekip sıralaması |
| GET | `/field/me` · POST `/field/location` · POST `/field/duty` | saha | Ekip durumu, canlı konum, vardiya (AVAILABLE / OFF_DUTY) |
| GET | `/auth/me` | oturum | Kullanıcı bilgisi ve ekip üyelikleri |
| POST | `/reports/check-duplicates` | oturum | Gönderim öncesi yakındaki açık kayıtlar |
| POST | `/reports` | oturum | Yeni bildirim (JSON veya multipart + `photos`); `Idempotency-Key` başlığı desteklenir |
| GET | `/reports/mine` | oturum | Bildirimlerim (cursor sayfalama) |
| GET | `/analytics/blind-spots` | analist, operatör, birim yön., yönetici | Kör nokta analizi + ısı haritası katmanı |
| POST | `/work-orders/:issueId/assign` | operatör, birim yön., yönetici | Ekibe atama / yeniden atama |
| POST | `/work-orders/:issueId/start` | saha, birim yön., yönetici | İşe başla |
| POST | `/work-orders/:issueId/resolve` | saha, birim yön., yönetici | multipart: `resolutionNote`, `afterPhotos` (≥1), `beforePhotos` |
| GET | `/work-orders/mine` | saha | Ekibime atanmış açık işler |
| GET | `/notifications` | oturum | Uygulama içi bildirimler |
| POST | `/notifications/:id/read` | oturum | Okundu işaretle |
| GET | `/media/*` | oturum | Fotoğraf (vatandaş yalnızca kendi bildirdiği kayıtların fotoğraflarını görür; incelemedeki drone görüntüleri yalnızca personele) |
| GET | `/waste/overview` | personel | Atık KPI'ları (dolu, dolmak üzere, açık görev, medyan müdahale, sensör sorunları) ve yol kenarı kirlilik noktaları + öneriler |
| GET | `/waste/containers` · `/waste/containers/:id` | personel | Konteynerler: doluluk, durum, dolma hızı, tahmini dolma, aktif görev; ayrıntıda 72 saatlik okumalar ve 60 m içindeki kirlilik bildirimleri |
| POST | `/waste/containers/:id/dispatch` | operatör, birim yön., yönetici | Elle toplama görevi (`teamId` verilmezse en uygun ekip) |
| GET | `/drones` · `/drones/missions` · POST `/drones/missions` | personel / operatör | Filo durumu, uçuş görevleri, görev planlama |
| GET | `/drones/detections?status=` | personel | Tespit kuyruğu (PENDING_REVIEW / CONFIRMED / DISMISSED / ALL) |
| POST | `/drones/detections/:id/confirm` · `/dismiss` | operatör, birim yön., yönetici | Tespiti işe dönüştür (`assignTeamId` ile aynı adımda ekibe gönder) ya da yanlış alarm olarak kapat |
| POST | `/iot/containers/readings` | cihaz (`X-Device-Key`) | Sensör okumaları (toplu, ≤500) |
| POST | `/iot/drones/:code/telemetry` · GET `/iot/drones/:code/mission` · POST `.../missions/:id/complete` · POST `/iot/drones/:code/detections` | drone istasyonu (`X-Device-Key`) | Telemetri, sıradaki görev, görev kapama, görüntülü tespitler (≤20, base64 ≤6 MB) |
| GET | `/health`, `/ready` | herkes | Canlılık / hazır olma |

## Çekirdek servisler

### `createOrMergeReport` — `src/modules/reports/report.service.ts`

1. Konumun hizmet alanında olup olmadığını, GPS doğruluğunu (±100 m), e-posta doğrulamasını ve saatlik kotayı kontrol eder.
2. `Idempotency-Key` daha önce işlendiyse aynı sonucu döner; ağ kesintisinde çift kayıt oluşmaz.
3. Fotoğrafları EXIF'ten (konum, cihaz bilgisi) arındırıp WebP olarak yeniden kodlar.
4. İşlem içinde, noktanın yarıçap dairesine değen H3 r7 hücrelerini kategoriyle birlikte **danışma kilidiyle** (advisory lock) kilitler. Böylece aynı anda gelen bildirimlerin ikisi birden yeni kayıt açamaz (testte 6 eşzamanlı bildirim → 1 kayıt).
5. PostGIS `ST_DWithin` ile kategori yarıçapındaki (varsayılan 50 m) en yakın **açık** kaydı arar:
   - **Bulursa birleştirir:** `reportCount` +1 olur, `priorityScore` yeniden hesaplanır (yalnızca yukarı yönde); öncelik sınıfı yükselirse SLA süreleri kısalır. Aynı vatandaş ikinci kez bildirirse sayaç artmaz (`ALREADY_REPORTED`).
   - **Bulamazsa yeni kayıt açar:** Aynı noktada son 90 günde çözülmüş bir kayıt varsa yeni kaydı onun **tekrarı** olarak işaretler (`recurrenceOfId`, kronik nokta zinciri). Mahalle, kritik tesis yakınlığı ve aktif hava uyarısı puana yansır.

**Öncelik puanı (0–100):** kategori ağırlığı ×4 (≤40) + 7·log₂(bildirim) (≤20) + destek (≤5) + vatandaş aciliyeti (≤5) + kritik tesis (10) + hava uyarısı (5/8/10) + tekrar (≤10). Eşikler: P1 ≥75, P2 ≥55, P3 ≥35, altı P4.

Örnek yanıt (seed verisinde Kayakyolu'na yapılan buzlanma bildirimi, 32 m uzaktaki açık kayda birleşti):

```json
{
  "success": true,
  "data": {
    "outcome": "MERGED",
    "issue": { "trackingCode": "KG-26-6AQ38P6Q", "status": "IN_PROGRESS", "priority": "P3",
               "priorityScore": 45, "reportCount": 2, "neighbourhood": "Hüseyin Avni Ulaş" },
    "merge": { "distanceM": 32.2, "previousPriorityScore": 38, "priorityEscalated": false },
    "priorityBreakdown": { "category": 28, "reports": 7, "supports": 0, "urgency": 5,
                           "criticalFacility": 0, "weather": 5, "recurrence": 0 }
  }
}
```

### `detectBlindSpots` — `src/modules/analytics/blind-spot.service.ts`

Son N günün (varsayılan 30) kayıtlarını ve pencereden önce açılıp hâlâ gecikmede olan kayıtları, eşit alanlı **H3 altıgen hücrelerine** (varsayılan r9 ≈ 0,1 km²) yerleştirir. Her hücre için:

```
yoğunlukSkoru = 100 × (0.45·sıklık + 0.30·gecikme + 0.15·tekrar + 0.10·vatandaş baskısı)
```

- **sıklık:** log(1+sorun) / log(1+en yoğun hücre)
- **gecikme:** 0.6·gecikme oranı + 0.4·min(1, ort. gecikme / 72 saat)
- **tekrar:** min(1, tekrar sayısı / 3)
- **baskı:** log(1+bildirim) / log(1+en yüksek bildirim)

Hücreye gerekçe etiketleri atanır (`FREQUENT_FAILURES`, `DELAYED_RESOLUTION`, `RECURRING`, `HIGH_CITIZEN_PRESSURE`) ve kent ortalamasına göre z-skoru hesaplanır. Yanıtta üç katman bulunur:

- `heatmap.points`: `[enlem, boylam, yoğunluk 0–1]`, Leaflet.heat ve deck.gl HeatmapLayer ile uyumlu
- `hexagons`: GeoJSON altıgen koroplet katmanı
- `blindSpots`: skora göre sıralı kör nokta listesi (mahalle, baskın kategori, metrikler)

Parametreler: `days`, `resolution` (7–10), `groups=ROAD,WASTE`, `categoryIds`, `minScore`, `limit`, `includeBacklog`. Birim yöneticisi yalnızca kendi biriminin verisini görür.

Seed verisinde ilk sıradaki sonuçlar: Abdurrahman Gazi kaçak moloz dökümü (sık + gecikmeli), Dadaşkent aydınlatma (gecikmeli), Lalapaşa çarşı konteynerleri (sık).

### `assignAndResolveWorkOrder` — `src/modules/work-orders/work-order.service.ts`

Tek giriş noktası, üç komut:

| Komut | Kim | Geçiş | Yan etkiler |
|---|---|---|---|
| `ASSIGN` | Operatör, birim yöneticisi (yalnızca kendi birimi), yönetici | NEW/VERIFIED/REOPENED/ON_HOLD/ASSIGNED/IN_PROGRESS → ASSIGNED (NEW ise önce VERIFIED kaydı düşer) | Önceki atama kapanır, `Assignment` kaydı açılır, ekip üyelerine görev ve vatandaşlara "ekibe yönlendirildi" bildirimi gider |
| `START` | Atanan ekibin üyesi | ASSIGNED/ON_HOLD → IN_PROGRESS | Vatandaşlara "ekip sahada" bildirimi |
| `RESOLVE` | Atanan ekibin üyesi | ASSIGNED/IN_PROGRESS → RESOLVED | En az 1 "sonrası" fotoğrafı ve ≥10 karakter not zorunlu; fotoğraflar EXIF'ten arındırılır; SLA ihlali kesinleşir; tüm takipçi vatandaşlara fotoğraf bağlantılı çözüm bildirimi ve 7 günlük itiraz süresi bilgisi gider |

Her komut satırı `FOR UPDATE` ile kilitler ve `version` alanıyla iyimser kilitleme uygular. Eski sürümle yapılan değişiklik `409 VERSION_CONFLICT` döner. Tüm durum değişiklikleri `issue_status_history` ve `audit_logs` tablolarına yazılır. Bildirimler commit'ten sonra alan olayı (domain event) olarak yayınlanır; WebSocket kanalı bir sonraki aşamada bu olaylara bağlanacak.

### Saha öncelikli yönlendirme — `src/modules/dispatch/dispatch.service.ts`

- `updateFieldLocation`: saha uygulamasından gelen konum, personelin üyesi olduğu ekip(ler)e yazılır. Vardiya dışındaki ekip konum gönderirse "sahada" sayılır.
- `notifyNearbyFieldTeams`: yeni açılan sorun, aynı birimin `NEARBY_DISPATCH_RADIUS_KM` (varsayılan 3 km) içindeki sahadaki ekiplerine anında bildirilir. Bildirimde koordinat ve yol tarifi bağlantısı bulunur. `createOrMergeReport` yanıtındaki `nearbyFieldStaffNotified` alanı kaç kişiye gittiğini söyler.
- `suggestTeams`: skor = `mesafe(km) + 1,5 × açık iş + (ON_TASK ? 1 : 0) + (sahada değil ? 3 : 0)`. Mesafe sahadaki ekip için son konumdan, diğerleri için şantiyeden kuş uçuşu × `DISPATCH_ROAD_FACTOR` olarak hesaplanır. Kartta mesafe ve tahmini varış süresi (`DISPATCH_AVG_SPEED_KMH`) gösterilir.
- Konum `FIELD_LOCATION_TTL_MIN` (45 dk) dakikadan eskiyse ekip sahada sayılmaz.
- İşe başlayan ekip otomatik `ON_TASK`, işi kapatıp elinde başka iş kalmayan ekip `AVAILABLE` olur.

### Kış operasyonu ve kamera izleme

- `categories.winter_ops`: kar birikimi, kapanan yol, buzlanma, çatı kar/buz kütlesi, saçak buzu. Bu kategorilerde:
  - bildirimde `mobilityImpact` (SLOWED / PEDESTRIAN_DIFFICULT / VEHICLE_DIFFICULT / BLOCKED) alınır ve öncelik puanına 3–10 eklenir; birleşmede en ağır etki geçerli olur,
  - iş kapatılırken `actions` (SNOW_PLOWING, SALTING, GRITTING, SNOW_HAULING, ICICLE_REMOVAL, ROOF_SNOW_REMOVAL, SAFETY_CORDON, DRAIN_CLEARING) zorunludur ve `issues.resolution_actions` alanına yazılır.
- `createStaffReport` (`src/modules/operations/operations.service.ts`): merkez personelinin raporu `createOrMergeReport` ile aynı algoritmadan geçer. Kanal `CAMERA` veya `STAFF_OBSERVATION` olur, saatlik kotadan muaftır. Kameradan geldiyse kamera gözlemi yazılır ve sorunla ilişkilendirilir. `assignTeamId` verilirse iş aynı adımda atanır; birleşilen kayıt zaten o ekipteyse atama atlanır ve nedeni döner.
- `issues.origin_channel` kaydı ilk açan kanalı (vatandaş / kamera / merkez) saklar; `reports.camera_id` kanıtın hangi kameradan geldiğini gösterir.
- `cameras` + `camera_observations`: yayın türü (HLS / MJPEG / SNAPSHOT / SIMULATED), son durum ve gözlem geçmişi. Seed'de Erzurum'un 12 noktasında simülasyon kameraları var.

### Akıllı atık yönetimi — `src/modules/waste/waste.service.ts`

- Sensör okuması geldiğinde (`ingestReadings`) son boşaltmadan bu yana okumalara **en küçük kareler** doğrusu uydurulur: dolma hızı (%/saat) ve **tahmini dolma zamanı**. Dolulukta ≥30 puanlık ani düşüş boşaltma kabul edilir. Bilinmeyen sensör ve yinelenen okuma ayrı raporlanır.
- **Görev açma kuralı**: doluluk `fullThreshold` (varsayılan %85) üstündeyse ya da %70 üstünde olup `PREDICTIVE_DISPATCH_HOURS` (3 saat) içinde dolacaksa **önleyici** toplama görevi açılır. Görev `IOT_SENSOR` kanalıyla `createStaffReport` üzerinden geçer (birleştirme, öncelik, ekip seçimi aynıdır), sistem kullanıcısı "KentGöz Otomasyon" adına açılır ve 400 m içindeki dolmak üzere olan konteynerler aynı tura önerilir. Bir konteynerin aynı anda tek açık görevi olur.
- Ekip görevi kapatınca konteyner otomatik olarak boşaltılmış sayılır (doluluk %5, `MANUAL` okuma).
- **Yol kenarı / konteyner dışı çöp** (`WASTE.LITTERING`): bildirim 40 m içindeki dolu konteynerin yanındaysa hemen toplama açılır. Genel bakış, 60 günlük kirlilik bildirimlerini konteyner çevresi ve **konteynersiz** noktalar olarak gruplar ve öneri üretir (konteyner ekle, toplama sıklığını artır, levha + kamera denetimi).
- 6 saattir okuma göndermeyen sensör `OFFLINE`, %20 altı pil "düşük pil" sayılır.

### Drone gözetimi — `src/modules/drones/drone.service.ts`

- Drone istasyonu cihaz anahtarıyla telemetri (konum, irtifa, yön, pil) gönderir ve sıradaki görevi çeker. Görevler hazır rotalardan veya API'den planlanır.
- Görüntü analizi (istasyonda çalışan model; bu projede simülasyon) şu türleri tespit eder: kar birikimi, karla kapanan yol, buzlanma, çatı buzu, **yol kenarı çöp**, kaçak döküm, taşan konteyner, su baskını, yol hasarı, devrilen ağaç, **trafik sıkışıklığı**. Her tür bir kategoriye eşlenir.
- Görüntü sunucuda EXIF'ten arındırılıp WebP'ye çevrilir. Tespit **operatör onay kuyruğuna** düşer; operatör kategori ve konuma göre sıralanan ekiplerden birini (önerilen seçili) seçip onaylar ve kayıt `DRONE` kanalıyla, görüntü kanıt olarak eklenmiş şekilde açılır. Model güveni `DRONE_AUTO_CONFIRM_CONFIDENCE` (0,92) üstündeyse onay beklenmez.
- Cihaz anahtarları `IOT_SENSOR_KEY` ve `DRONE_STATION_KEY` sabit zamanlı karşılaştırılır (`timingSafeEqual`).

### Akıllı sınıflandırma — `src/modules/triage/`

Kural tabanlı, açıklanabilir Türkçe metin analizi; dış servis veya anahtar gerektirmez, her puanın gerekçesi döner.

- **Normalizasyon** (`text-normalize.ts`): Türkçe karakter/büyük-küçük harf farkları giderilir; sözlük terimleri kelime başına önek olarak eşleşir ("cukur" → "çukurlar"), `$` ile biten terim tam kelime ister ("kar$" ≠ "karanlık"); arkasından "yok/değil" gelen ifade sayılmaz.
- **Aciliyet 1–10** (`classifier.ts`): `taban (kategori ağırlığı × 0,5) + sinyaller + ulaşım etkisi + vurgu`. Sinyal türleri ve üst sınırları: can güvenliği ≤4, tehlike ≤3, kırılgan grup (çocuk, okul, hastane, yaşlı, engelli) ≤2, ulaşım ≤2, büyüklük ≤1, süre/tekrar ≤1, "acil" ≤1, hafifletici ≥−2. Seviyeler: 1–3 Düşük, 4–6 Orta, 7–8 Yüksek, 9–10 Kritik.
- **Kategori önerisi**: metin başka bir kategoriye açıkça daha çok uyuyorsa önerilir ("rögar kapağı açık" → Açık rögar kapağı). Kış kategorilerinde ulaşım etkisi metinden çıkarılır.
- **Bildirim akışına etkisi**: her bildirimin `ai_urgency` ve `ai_signals` alanı yazılır; kaydın `urgency_score` değeri en yüksek bildirimdir ve öncelik puanına `max(0, (aciliyet − 5) × 2)` (≤10) olarak eklenir.
- **Mükerrer tespiti** (`duplicate-detector.ts`): aynı kategori grubundaki açık kayıtlar, birleştirme yarıçapının 4 katı (≥200 m) içinde aranır. `skor = 0,5 × yakınlık + 0,3 × metin benzerliği (gövde Jaccard) + 0,2 × aynı kategori`; ≥0,6 "muhtemel mükerrer". Otomatik birleştirme yarıçapı dışında kalan veya farklı alt kategoriyle girilen tekrarları yakalar.
- **Birleştirme** (`merge.service.ts`): operatör onayıyla kaynak kaydın bildirimleri, fotoğrafları ve destekleri ana kayda taşınır; sayaçlar, aciliyet, ulaşım etkisi ve öncelik güncellenir; kaynak `DUPLICATE` olur; vatandaşlara yeni takip kodu bildirilir.

| Metod | Yol | Rol | Açıklama |
|---|---|---|---|
| POST | `/triage/analyze` | oturum | Canlı ön değerlendirme: aciliyet + gerekçeler, kategori önerisi, ulaşım etkisi, mükerrer şüphelileri (kayıt oluşturmaz) |
| GET | `/issues/:id/duplicates` | personel | Kayıtla mükerrer olabilecek açık kayıtlar |
| POST | `/issues/:id/merge` | operatör, birim yön., yönetici | `{ targetIssueId }` — kaydı ana kayda birleştirir |

### Kent Sağlığı Raporu — `src/modules/analytics/city-health.service.ts`

`GET /analytics/city-health?days=90` (analist, operatör, birim yöneticisi kendi birimi, yönetici):

- **KPI'lar** ve önceki eşit dönemle karşılaştırma; **sağlık skoru** = %35 SLA uyumu + %25 tekrarsızlık + %25 gecikmesiz açık iş + %15 çözüm hızı (İyi ≥80, Orta ≥65, Zayıf ≥50, Kritik).
- **Haftalık eğilim**: açılan / çözülen / SLA aşımıyla çözülen.
- **Mahalleler**: 10 bin kişi başına bildirim, açık/gecikmiş, SLA uyumu, medyan çözüm, en sık sorun, sağlık skoru.
- **Ekipler**: ortalama bekleme (bildirim → atama), saha süresi (atama → çözüm), medyan çözüm, SLA uyumu, açık iş yükü.
- **Hava – arıza ilişkisi**: günlük yağış/kar ile su kaynaklı ve kar/buz işleri; aynı gün ve ertesi gün Spearman sıra korelasyonu.
- **Kestirimci bakım**: aynı noktada (H3 r10 ≈ 65 m) aynı kategoride ≥2 kez yaşanan sorunlar; olaylar arası medyan süreden sonraki olası arıza tarihi, risk puanı (tekrar, yakın tarih, sıklık, hava bağımlılığı, önem), tetikleyici ve kategoriye özgü kalıcı çözüm önerisi.

## Veritabanı notları

- Şemanın tek doğruluk kaynağı `prisma/schema.prisma`.
- `issues.location` ve `critical_facilities.location`, `latitude`/`longitude` kolonlarından **GENERATED ALWAYS** olarak üretilen `geography(Point, 4326)` kolonlarıdır ve GiST indekslidir. Uygulama yalnızca enlem/boylam yazar.
- Her kayıtta H3 indeksleri (`h3_r7`, `h3_r9`, `h3_r10`) yazım anında saklanır; ısı haritası ve tekrar analizinde gruplama anahtarıdır.
- Mahalle ataması önce sınır poligonuna (`neighbourhoods.boundary`, GeoJSON içe aktarımıyla doldurulur), poligon yoksa en yakın mahalle merkezine göre yapılır.
- Fotoğraflar `UPLOAD_DIR` altına yazılır (`StorageDriver` arayüzü; üretimde S3/MinIO sürücüsüyle değiştirilebilir).
