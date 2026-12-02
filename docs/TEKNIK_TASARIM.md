# KentGöz — Teknik Tasarım Dokümanı (v1.5)

> **v1.5 değişikliği:** (1) **Akıllı atık yönetimi**: `waste_containers` + `container_readings`; sensör uçları (`POST /iot/containers/readings`, `X-Device-Key`), en küçük kareler ile dolma hızı ve tahmini dolma zamanı, eşik ya da 3 saat içinde dolma öngörüsüyle otomatik toplama görevi (kanal `IOT_SENSOR`, sistem kullanıcısı), görev kapanınca boşaltma kaydı, yakındaki konteynerlerin aynı tura önerilmesi. Yeni sorun türü **konteyner dışına / yol kenarına atılmış çöp** (`WASTE.LITTERING`): dolu konteyner yanında bildirilirse anında toplama; 60 günlük kirlilik noktaları ve öneriler (`/waste/overview`). (2) **Drone gözetimi**: `drones`, `drone_missions`, `drone_detections`; istasyon uçları (telemetri, görev çekme/kapama, görüntülü tespit), operatör onay kuyruğu, ≥0,92 güvende otomatik onay, kanal `DRONE`. Frontend `/atik` ve `/drone`. Donanım kapsam dışıdır; simülatörler eklendi.

> **v1.4 değişikliği:** (1) **Akıllı sınıflandırma**: kural tabanlı Türkçe metin analiziyle 1–10 aciliyet, gerekçeler, kategori önerisi ve ulaşım etkisi (`reports.ai_urgency`, `reports.ai_signals`, `issues.urgency_score`; öncelik puanına ≤10 katkı); konum + metin benzerliğiyle mükerrer tespiti ve operatör onaylı birleştirme (`/triage/analyze`, `/issues/:id/duplicates`, `/issues/:id/merge`). (2) **Kent Sağlığı Raporu** (`/analytics/city-health`, frontend `/rapor`, Recharts): sağlık skoru, mahalle yoğunluğu (10 bin kişi başına), ekip müdahale süreleri ve SLA uyumu, yağış–arıza Spearman korelasyonu ve kestirimci bakım (tekrar aralığından sonraki olası arıza tarihi + risk puanı + kalıcı çözüm önerisi).

> **v1.3 değişikliği:** (1) **Kış operasyonu**: yoğun kar birikimi, kapanan yol, buzlanma (tuzlama), çatıdaki kar/buz kütlesi ve saçak buzu kategorileri; bildirimde ulaşım etkisi (öncelik puanına +3…+10), kapanışta zorunlu müdahale kaydı (küreme, tuzlama, kum serpme, saçak buzu kırma…), İtfaiye birimi ve tuzlama ekibi. (2) **Kamera İzleme Merkezi**: kent kameraları (`cameras`), personel gözlemleri (`camera_observations`) ile durum değişimi takibi; merkez personeli kameradan veya doğrudan gözlemle sorun raporlayıp aynı adımda saha ekibine gönderebilir (`POST /operations/reports`, kanal `CAMERA` / `STAFF_OBSERVATION`). (3) Ekip önerilerinden maliyet/tasarruf gösterimi kaldırıldı; mesafe ve varış süresi kaldı.

> **v1.2 değişikliği (Aşama 3):** Frontend **Next.js 16 (App Router)** ile yazıldı. Harita **Google Maps JavaScript API** (`@vis.gl/react-google-maps`, Advanced Markers + MarkerClusterer); ısı haritası ve kör nokta altıgenleri **deck.gl** ile Google Maps üzerine çizilir. Yeni özellik: **saha öncelikli ekip yönlendirme** (ekip canlı konumu, yakındaki yeni işin sahadaki ekibe anında iletilmesi). Harita sembolojisi: ilk kez = mavi, tekrar eden = mor, çözüldü = yeşil; kritik/yüksek aciliyet = kırmızı/turuncu halka. Ayrıntılar `frontend/README.md` ve `backend/README.md` dosyalarında.

> **v1.1 değişikliği (Aşama 2):** Backend, Python/FastAPI yerine **Node.js 22 + TypeScript (strict) + Fastify + Prisma 7** ile uygulanmıştır. Tek dil (TypeScript) hem frontend hem backend'de tip paylaşımını kolaylaştırır. Mekânsal sorgular PostGIS'te, H3 ızgarası `h3-js` ile, istatistiksel analizler TypeScript analitik motorunda çalışır. Şemanın tek doğruluk kaynağı `backend/prisma/schema.prisma` dosyasıdır; Bölüm 3 bu şemanın özetidir. Pilot kent: **Erzurum**.

> Akıllı kentin kör noktalarındaki sorunları toplayan, ekiplere ileten ve **mekânsal-istatistiksel analizle** tekrarlayan sorun bölgelerini ortaya çıkaran web platformu.

---

## 0. Proje Kimliği

### Proje Fikri
KentGöz; vatandaşların altyapı, atık, karayolu, aydınlatma ve meteorolojik olaylara bağlı kent sorunlarını fotoğraf ve konumla bildirdiği, bu bildirimlerin otomatik olarak birleştirilip ilgili belediye ekibine atandığı ve iş akışının SLA'larla takip edildiği bir platformdur. Platformun merkezinde bir **analitik motoru** bulunur: ısı haritaları, sıcak nokta (hotspot) tespiti, **kronik/tekrarlayan sorun noktaları** ve hava durumu–sorun korelasyonu ile belediyeye "nereye, neden, ne zaman" yatırım yapması gerektiğini veriyle gösterir.

### Hedef Kitle
| Rol | Kim | Temel ihtiyaç |
|---|---|---|
| **Vatandaş** | Kent sakinleri | Hızlı bildirim, durum takibi, şeffaflık |
| **Operatör** | Belediye çağrı/koordinasyon merkezi | Gelen kutusu, doğrulama, birleştirme, atama |
| **Saha Ekibi** | Fen İşleri, Temizlik, Park-Bahçe vb. ekipler | Kendine atanan işler, rota, iş kapatma kanıtı |
| **Birim Yöneticisi** | Müdürlük amirleri | Ekip performansı, SLA, birim istatistikleri |
| **Analist / Üst Yönetim** | Planlama, Akıllı Şehir ofisi | Isı haritası, kronik noktalar, trend, raporlama |
| **Sistem Yöneticisi** | BT | Kullanıcı/rol, kategori, SLA, mahalle sınırları yönetimi |

### Teknoloji Yığını ve Gerekçesi
| Katman | Seçim | Neden |
|---|---|---|
| Frontend | **Next.js 16 + React 19 + TypeScript**, Tailwind CSS 4 | Tip güvenliği, App Router, statik prerender; harita bileşenleri `ssr: false` ile yalnızca istemcide |
| Harita | **Google Maps JavaScript API** (Advanced Markers, MarkerClusterer) + deck.gl `HeatmapLayer` / `GeoJsonLayer` | Kurumların alışık olduğu altlık, Google Haritalar'a doğrudan koordinat/yol tarifi aktarımı; WebGL ile akıcı katmanlar |
| Grafik | Apache ECharts (veya Recharts) | Zaman serisi, takvim ısı haritası, dağılım grafikleri |
| Sunucu durumu | TanStack Query, Zustand | Önbellek, yeniden deneme, basit global durum |
| Backend | **Node.js 22 + TypeScript (strict) + Fastify 5** | Tek dil, yüksek performans, şema tabanlı doğrulama (Zod) |
| ORM / Migration | **Prisma 7** (`@prisma/adapter-pg`) + Prisma Migrate | Tip güvenli sorgular; PostGIS kolonları için `Unsupported` tip + parametreli ham SQL |
| Veritabanı | **PostgreSQL 16 + PostGIS 3** + **h3-pg** eklentisi | Mekânsal sorgular, `ST_ClusterDBSCAN`, altıgen grid |
| Kuyruk / Önbellek | Redis + **BullMQ** (tekrarlayan işler) | SLA kontrolü, hotspot hesaplama, hava durumu çekme, bildirim gönderme |
| Dosya depolama | S3 uyumlu (**MinIO**) | Fotoğraflar; üretimde AWS S3 / benzeri ile değiştirilebilir |
| Analitik | PostGIS (`ST_DWithin`, `ST_ClusterDBSCAN`) + **h3-js** + TypeScript istatistik motoru (Getis-Ord Gi*, Spearman, STL) | Saf fonksiyonlar olarak birim testli; bilimsel olarak savunulabilir istatistik |
| Dış veri | **Open-Meteo API** (anahtarsız), OSM Nominatim (ters geokodlama) | Ücretsiz, akademik projeye uygun |
| Gerçek zamanlılık | WebSocket (`@fastify/websocket`) / SSE — alan olayları (domain events) üzerinden | Operatör panosunda canlı yeni bildirim |
| Altyapı | Docker Compose, Nginx, GitHub Actions CI | Tek komutla kurulum, otomatik test |
| Gözlem | Sentry, yapılandırılmış JSON log, Prometheus `/metrics` | Üretim kalitesi |

---

## 1. Çekirdek Özellikler

### 1.1 MVP Kapsamı

**M1 — Kimlik ve Yetki**
- E-posta + şifre ile kayıt/giriş, e-posta doğrulama, şifre sıfırlama
- JWT (kısa ömürlü access + rotasyonlu refresh token, httpOnly cookie)
- Rol bazlı erişim (RBAC): `citizen`, `operator`, `field_agent`, `dept_manager`, `analyst`, `admin`
- Birim (departman) bazlı veri kapsamı: bir birim yöneticisi yalnızca kendi biriminin işlerini görür

**M2 — Sorun Bildirimi (Vatandaş)**
- Haritadan nokta seçme veya cihaz GPS'i; adres otomatik doldurulur (ters geokodlama)
- Kategori → alt kategori seçimi (Altyapı, Atık, Karayolu, Aydınlatma, Park/Yeşil Alan, Meteorolojik Olay, Diğer)
- 1–5 fotoğraf (sıkıştırma + EXIF konum/kişisel veri temizleme)
- Açıklama, vatandaşın algıladığı aciliyet, isteğe bağlı anonim bildirim
- **Akıllı tekilleştirme:** gönderimden önce "50 m içinde aynı kategoride açık bir sorun var, bu mu?" önerisi → vatandaş "destekle" diyerek mevcut soruna katılır
- Bildirim takip ekranı + durum zaman çizelgesi, e-posta/uygulama içi bildirim

**M3 — Sorun Yaşam Döngüsü ve İş Akışı**
- Kavramsal ayrım: **Report** (tek vatandaş bildirimi) → **Issue** (gerçek dünyadaki tekil sorun). Birçok report tek issue'ya bağlanır. Bu ayrım tüm istatistiklerin doğruluğunun temelidir.
- Durum makinesi:
  `NEW → VERIFIED → ASSIGNED → IN_PROGRESS → RESOLVED → CLOSED`
  yan dallar: `REJECTED`, `DUPLICATE`, `ON_HOLD`, `REOPENED`
- Operatör: doğrulama, birleştirme (merge), öncelik (P1–P4), birime/ekibe atama
- Saha ekibi: iş listesi, haritada görünüm, "önce/sonra" fotoğrafla kapatma
- Vatandaş çözümü onaylar ya da 7 gün içinde itiraz eder → `REOPENED`

**M4 — Otomatik Önceliklendirme ve SLA**
- Öncelik skoru = kategori ağırlığı + destek sayısı + kritik tesis yakınlığı (okul, hastane) + aktif hava uyarısı + kronik nokta çarpanı
- Kategori × öncelik bazlı SLA süreleri (ör. P1 su baskını: 4 saat)
- Zamanlanmış görev her 5 dakikada SLA ihlallerini bulur → otomatik eskalasyon (birim yöneticisine bildirim)

**M5 — ANALİTİK MOTORU (projenin kalbi)**

| # | Analiz | Yöntem | Çıktı |
|---|---|---|---|
| A1 | **Yoğunluk ısı haritası** | Kernel Density (istemcide deck.gl) + sunucuda zaman/kategori filtreli nokta akışı | Sürekli renk yüzeyi |
| A2 | **Altıgen (H3) ısı haritası** | Uber H3 grid (çözünürlük 7–10), hücre başına sayım, ortalama çözüm süresi, tekrar oranı | Karşılaştırılabilir, eşit alanlı hücreler |
| A3 | **İstatistiksel sıcak nokta analizi** | **Getis-Ord Gi\*** (PySAL `esda`) → z-skoru, p-değeri; %90/%95/%99 güven sınıfları | "Sıcak nokta / soğuk nokta / anlamsız" haritası; tesadüfi yoğunluk ile gerçek kümeyi ayırır |
| A4 | **Mekânsal kümeleme** | `ST_ClusterDBSCAN(eps=75 m, minpoints=3)` | Sorun kümeleri ve merkezleri |
| A5 | **Kronik / Tekrarlayan Nokta Tespiti** ⭐ | Aynı H3 res-10 hücresinde (~65 m) aynı kategoride, **çözüldükten sonra** 90 gün içinde yeniden açılan sorunlar. *Tekrar Skoru* = tekrar sayısı × zaman yakınlığı × kategori ağırlığı | "Yamalanıp tekrar bozulan" yerler listesi → kalıcı yatırım önerisi |
| A6 | **Zamansal analiz** | Günlük/haftalık/aylık zaman serisi, gün×saat ısı matrisi, mevsimsellik (STL ayrıştırma), hareketli ortalama | Trend grafikleri, en yoğun zaman dilimleri |
| A7 | **Hava durumu korelasyonu** | Open-Meteo'dan saatlik yağış/sıcaklık/rüzgâr; günlük sorun sayısı ile Spearman korelasyon, yağış eşiği sonrası 48 saatlik gecikmeli etki (lag) analizi | "Günlük >20 mm yağışta su baskını bildirimleri 4,3 kat artıyor" gibi bulgular |
| A8 | **Riskli bölge tahmini (basit)** | Hava tahmini + geçmiş korelasyon + kronik noktalar → yarın için mahalle bazlı risk puanı | Proaktif uyarı paneli |
| A9 | **Mahalle karşılaştırma** | 1000 kişi / km² başına normalize oranlar, çözüm süresi medyanı, SLA uyumu | Koroplet harita + sıralı tablo |
| A10 | **Operasyonel KPI** | Ortalama/medyan çözüm süresi, SLA uyum %, birim bazlı iş yükü, backlog yaşı | Yönetici panosu |

- Tüm analizler ortak bir **filtre çubuğu** ile çalışır: tarih aralığı, kategori, birim, mahalle, durum, öncelik
- Ağır analizler (A3, A4, A5, A8) arka plan işçisiyle gece + istek üzerine hesaplanıp `analytics_snapshots` tablosunda önbelleklenir
- CSV / GeoJSON / PDF rapor dışa aktarımı

**M6 — Meteorolojik Entegrasyon**
- Kent merkezi ve mahalle merkezleri için saatlik hava verisi çekimi (zamanlanmış görev, saatte bir)
- Eşik kurallarıyla iç uyarı üretimi (ör. yoğun yağış, don, fırtına) → ilgili birimlere önleyici bildirim + haritada geçmişte sorunlu noktaların vurgulanması

**M7 — Panolar**
- Vatandaş: bildirimlerim, kamuya açık kent haritası (kişisel veri olmadan)
- Operatör: canlı gelen kutusu (WebSocket), birleştirme önerileri, atama ekranı
- Saha: iş listesi + harita
- Yönetici/Analist: KPI kartları, ısı haritaları, kronik noktalar, trendler, korelasyon paneli

**M8 — Yönetim**
- Kategori/alt kategori, SLA politikaları, birim/ekip, mahalle sınırı (GeoJSON içe aktarma), kullanıcı yönetimi
- Denetim kaydı (audit log)

### 1.2 Kapsam Dışı (v2 ve sonrası)
- Yerel mobil uygulama (MVP'de **mobil uyumlu PWA** yeterli)
- Donanım/IoT sensör entegrasyonu (kullanıcı kararıyla tamamen dışarıda)
- Görüntüden otomatik kategori tahmini için derin öğrenme modeli (v2'de "öneri" olarak eklenebilir)
- SMS / WhatsApp kanalı, çağrı merkezi entegrasyonu
- e-Devlet ile kimlik doğrulama
- Çoklu belediye (multi-tenant) — şema buna hazır tasarlanır ama arayüz tek kent içindir
- Rota optimizasyonu (saha ekibi için en kısa tur)
- Gelişmiş makine öğrenmesi tahmin modelleri (MVP'de istatistiksel/kural tabanlı risk skoru)
- Oyunlaştırma (puan, rozet)

---

## 2. Klasör ve Dosya Mimarisi

Monorepo, backend'de **özellik (domain) bazlı modüler** yapı:

```
kentgoz/
├── docker-compose.yml              # postgres+postgis, redis, minio, api, worker, beat, web, nginx
├── docker-compose.prod.yml
├── .env.example
├── Makefile                         # make up / migrate / seed / test / lint
├── README.md
├── docs/
│   ├── TEKNIK_TASARIM.md            # bu doküman
│   ├── api/                         # OpenAPI dışa aktarımı
│   └── diagrams/                    # ER, mimari, durum makinesi
├── .github/workflows/ci.yml         # lint + test + build
│
├── backend/
│   ├── package.json                 # Node 22, ESM, strict TypeScript
│   ├── prisma.config.ts             # Prisma 7 yapılandırması (migration + seed)
│   ├── Dockerfile
│   ├── prisma/
│   │   ├── schema.prisma            # ⭐ şemanın tek doğruluk kaynağı
│   │   ├── migrations/              # SQL migration'lar (PostGIS GENERATED kolonları dahil)
│   │   ├── seed.ts                  # Erzurum pilot verisi + senaryolu sentetik arızalar
│   │   └── seed-data/erzurum.ts     # mahalleler, tesisler, birimler, ekipler, senaryolar
│   ├── src/
│   │   ├── server.ts                # süreç girişi, graceful shutdown
│   │   ├── app.ts                   # Fastify fabrikası: helmet, cors, rate-limit, multipart, rotalar
│   │   ├── config/env.ts            # Zod ile doğrulanan ortam değişkenleri
│   │   ├── generated/prisma/        # `prisma generate` çıktısı (repoya girmez)
│   │   ├── lib/
│   │   │   ├── api-response.ts      # { success, data?, error? } zarfı
│   │   │   ├── errors.ts            # AppError + hata kodları
│   │   │   ├── geo.ts               # haversine, H3 yardımcıları, bölge kilidi hücreleri
│   │   │   ├── domain-events.ts     # commit sonrası yayınlanan olaylar
│   │   │   ├── service-context.ts   # bağımlılık enjeksiyonu (prisma, storage, saat)
│   │   │   ├── multipart.ts
│   │   │   └── tracking-code.ts
│   │   ├── plugins/
│   │   │   ├── auth.ts              # JWT doğrulama + rol koruması
│   │   │   └── error-handler.ts     # tüm hataları standart zarfa çevirir
│   │   └── modules/
│   │       ├── auth/
│   │       ├── reports/             # ⭐ createOrMergeReport, tekilleştirme önerisi
│   │       ├── issues/              # durum makinesi, öncelik puanı, SLA
│   │       ├── work-orders/         # ⭐ assignAndResolveWorkOrder (ata → başlat → çöz)
│   │       ├── analytics/           # ⭐ detectBlindSpots + skorlama (saf fonksiyonlar)
│   │       ├── notifications/       # uygulama içi bildirim, takipçi bulma
│   │       └── media/               # EXIF temizleme, WebP dönüştürme, depolama sürücüsü
│   └── tests/
│       ├── unit/                    # öncelik, geo, durum makinesi, skorlama, görsel işleme
│       └── integration/             # gerçek PostgreSQL+PostGIS üzerinde servis ve HTTP testleri
│
├── frontend/
│   ├── package.json
│   ├── vite.config.ts
│   ├── tailwind.config.ts
│   └── src/
│       ├── main.tsx
│       ├── app/                     # router, providers, layout'lar
│       ├── lib/                     # api client (axios/fetch), auth, utils
│       ├── components/
│       │   ├── ui/                  # shadcn bileşenleri
│       │   ├── map/                 # BaseMap, PointLayer, HeatLayer, H3Layer, HotspotLayer
│       │   └── charts/              # TimeSeries, DayHourMatrix, CorrelationScatter
│       ├── features/
│       │   ├── auth/
│       │   ├── report-wizard/       # adım adım bildirim
│       │   ├── my-reports/
│       │   ├── public-map/
│       │   ├── operator-inbox/
│       │   ├── issue-detail/
│       │   ├── field-tasks/
│       │   ├── analytics/           # ⭐ filtre çubuğu + tüm analiz sayfaları
│       │   │   ├── FilterBar.tsx
│       │   │   ├── HeatmapPage.tsx
│       │   │   ├── HotspotPage.tsx
│       │   │   ├── RecurringPage.tsx
│       │   │   ├── TrendsPage.tsx
│       │   │   ├── WeatherPage.tsx
│       │   │   └── NeighbourhoodPage.tsx
│       │   ├── dashboard/
│       │   └── admin/
│       ├── hooks/
│       ├── types/                   # OpenAPI'den üretilen tipler
│       └── i18n/                    # tr (varsayılan), en
│
└── infra/
    ├── nginx/nginx.conf
    └── postgres/init.sql            # CREATE EXTENSION postgis, h3, h3_postgis, pg_trgm
```

**Katman kuralı (backend):** `routes → service → Prisma`. Rota katmanı yalnızca doğrulama (Zod) ve yetki kontrolü yapar; servisler HTTP bilmez ve `ServiceContext` ile bağımlılık alır (testte saat, depolama ve veritabanı değiştirilebilir). Analitik skorlama saf fonksiyonlardır ve veritabanından bağımsız test edilir.

---

## 3. Veritabanı Şeması

Konvansiyonlar: tüm PK'ler `UUID` (v7, zaman sıralı); zamanlar `TIMESTAMPTZ` (UTC); konumlar `GEOMETRY(Point, 4326)`; `created_at`, `updated_at` her tabloda; silme gereken yerlerde `deleted_at` (soft delete).

### 3.1 Kimlik ve Organizasyon

**users**
| Sütun | Tip | Not |
|---|---|---|
| id | UUID PK | |
| email | CITEXT UNIQUE NOT NULL | |
| password_hash | VARCHAR(255) | argon2id |
| full_name | VARCHAR(120) | |
| phone | VARCHAR(20) NULL | |
| role | ENUM(`citizen`,`operator`,`field_agent`,`dept_manager`,`analyst`,`admin`) | |
| department_id | UUID FK → departments NULL | personel için |
| is_active | BOOLEAN DEFAULT true | |
| email_verified_at | TIMESTAMPTZ NULL | |
| last_login_at | TIMESTAMPTZ NULL | |
| kvkk_consent_at | TIMESTAMPTZ NOT NULL | KVKK açık rıza |
| created_at / updated_at / deleted_at | TIMESTAMPTZ | |

**refresh_tokens** — id, user_id FK, token_hash, family_id (UUID, çalıntı token tespiti), expires_at, revoked_at, user_agent, ip (INET)

**departments** (Müdürlükler) — id, name, code UNIQUE, email, phone, is_active

**teams** — id, department_id FK, name, service_area GEOMETRY(MultiPolygon,4326) NULL, is_active

**team_members** — team_id FK, user_id FK, is_lead BOOLEAN; PK(team_id, user_id)

### 3.2 Coğrafya

**districts** (İlçe) — id, name, code, boundary GEOMETRY(MultiPolygon,4326) [GiST]

**neighbourhoods** (Mahalle) — id, district_id FK, name, boundary GEOMETRY(MultiPolygon,4326) [GiST], population INT, area_km2 NUMERIC(10,3), centroid GEOMETRY(Point,4326)

**critical_facilities** — id, type ENUM(`school`,`hospital`,`elderly_care`,`transport_hub`), name, location GEOMETRY(Point) [GiST] — öncelik skorunda kullanılır

### 3.3 Kategoriler ve SLA

**categories** — id, parent_id FK self NULL, code UNIQUE (ör. `ROAD.POTHOLE`), name_tr, name_en, icon, color, default_department_id FK, base_weight SMALLINT (1–10), dedup_radius_m SMALLINT DEFAULT 50, is_weather_sensitive BOOLEAN, is_active

**sla_policies** — id, category_id FK, priority ENUM(`P1`..`P4`), response_minutes INT, resolve_minutes INT; UNIQUE(category_id, priority)

### 3.4 Çekirdek: Report ve Issue

**issues** (gerçek dünyadaki tekil sorun)
| Sütun | Tip | Not |
|---|---|---|
| id | UUID PK | |
| tracking_code | VARCHAR(12) UNIQUE | vatandaşa gösterilen kod, ör. `KG-24-8F3K2` |
| category_id | UUID FK → categories | |
| status | ENUM(`NEW`,`VERIFIED`,`ASSIGNED`,`IN_PROGRESS`,`ON_HOLD`,`RESOLVED`,`CLOSED`,`REJECTED`,`DUPLICATE`,`REOPENED`) | |
| priority | ENUM(`P1`..`P4`) | |
| priority_score | NUMERIC(6,2) | hesaplanan skor |
| title | VARCHAR(160) | |
| description | TEXT | |
| location | GEOMETRY(Point,4326) NOT NULL | GiST |
| h3_r8 / h3_r10 | H3INDEX | yazımda hesaplanır, B-tree indeks — ısı haritası ve tekrar analizi için |
| address_text | VARCHAR(255) | |
| neighbourhood_id | UUID FK NULL | `ST_Contains` ile otomatik |
| department_id | UUID FK | |
| assigned_team_id | UUID FK NULL | |
| report_count | INT DEFAULT 1 | denormalize |
| support_count | INT DEFAULT 0 | denormalize |
| merged_into_id | UUID FK self NULL | DUPLICATE ise |
| recurrence_of_id | UUID FK self NULL | ⭐ aynı noktadaki önceki çözülmüş sorun |
| recurrence_index | SMALLINT DEFAULT 0 | zincirde kaçıncı tekrar |
| weather_alert_id | UUID FK NULL | bildirim anında aktif uyarı |
| first_reported_at | TIMESTAMPTZ | |
| verified_at / assigned_at / started_at / resolved_at / closed_at | TIMESTAMPTZ NULL | analiz için durum zaman damgaları |
| sla_response_due / sla_resolve_due | TIMESTAMPTZ | |
| sla_breached | BOOLEAN DEFAULT false | |
| version | INT | iyimser kilitleme (optimistic locking) |
| created_at / updated_at | | |

İndeksler: GiST(location), (status, department_id), (category_id, first_reported_at), (h3_r10, category_id), kısmi indeks `WHERE status NOT IN ('CLOSED','REJECTED','DUPLICATE')`.

**reports** (vatandaşın tekil bildirimi)
| Sütun | Tip | Not |
|---|---|---|
| id | UUID PK | |
| issue_id | UUID FK → issues | |
| reporter_id | UUID FK → users NULL | anonimse NULL |
| is_anonymous | BOOLEAN | |
| category_id | UUID FK | vatandaşın seçtiği (operatör düzeltirse issue'da değişir) |
| description | TEXT | |
| location | GEOMETRY(Point,4326) | |
| location_accuracy_m | REAL NULL | GPS doğruluğu |
| location_source | ENUM(`gps`,`map_pick`,`address`) | |
| citizen_urgency | SMALLINT (1–3) | |
| channel | ENUM(`web`,`pwa`,`operator_phone`) | |
| client_fingerprint | VARCHAR(64) | spam/kötüye kullanım için hash |
| created_at | | |

**issue_supports** — issue_id FK, user_id FK, created_at; PK(issue_id, user_id) — "ben de gördüm"

**attachments** — id, issue_id FK, report_id FK NULL, uploaded_by FK, kind ENUM(`report`,`before`,`after`,`internal`), storage_key, mime_type, size_bytes, width, height, sha256 (aynı fotoğraf tespiti), created_at

**issue_status_history** — id, issue_id FK, from_status, to_status, changed_by FK, note TEXT, created_at — *tüm süre analizlerinin kaynağı*

**assignments** — id, issue_id FK, team_id FK, assigned_by FK, assigned_at, unassigned_at NULL, reason

**comments** — id, issue_id FK, author_id FK, body TEXT, is_internal BOOLEAN (vatandaş görmez), created_at

**citizen_feedback** — id, issue_id FK, user_id FK, rating SMALLINT(1–5), is_resolved_confirmed BOOLEAN, comment, created_at

### 3.5 Meteoroloji

**weather_observations** — id, neighbourhood_id FK NULL (NULL = kent geneli), observed_at TIMESTAMPTZ, temperature_c, precipitation_mm, snowfall_cm, wind_speed_kmh, wind_gust_kmh, weather_code SMALLINT, source VARCHAR; UNIQUE(neighbourhood_id, observed_at)

**weather_alerts** — id, type ENUM(`heavy_rain`,`storm`,`frost`,`snow`,`heat`), severity ENUM(`yellow`,`orange`,`red`), starts_at, ends_at, area GEOMETRY(MultiPolygon) NULL, rule_snapshot JSONB, created_at

### 3.6 Analitik

**analytics_snapshots** — id, kind ENUM(`hotspot_gistar`,`dbscan_clusters`,`recurrence`,`risk_forecast`,`neighbourhood_stats`), params_hash VARCHAR(64), params JSONB, result JSONB (GeoJSON FeatureCollection veya tablo), computed_at, valid_until; INDEX(kind, params_hash)

**recurring_hotspots** (A5 sonucu, gece güncellenir)
| Sütun | Tip |
|---|---|
| id | UUID PK |
| h3_r10 | H3INDEX |
| category_id | UUID FK |
| neighbourhood_id | UUID FK |
| centroid | GEOMETRY(Point,4326) |
| issue_count | INT |
| recurrence_count | INT |
| first_seen_at / last_seen_at | TIMESTAMPTZ |
| median_days_between | NUMERIC(8,2) |
| total_resolution_hours | NUMERIC(10,2) |
| recurrence_score | NUMERIC(6,2) |
| status | ENUM(`active`,`under_review`,`permanent_fix_planned`,`resolved_permanently`) |
| note | TEXT |
UNIQUE(h3_r10, category_id)

**mv_daily_issue_stats** (materialized view) — gün, category_id, department_id, neighbourhood_id, opened, resolved, breached, avg/median resolve süresi; gece `REFRESH ... CONCURRENTLY`

**mv_h3_r8_stats** (materialized view) — h3_r8, category_id, ay, sayım, ortalama çözüm süresi, tekrar oranı

### 3.7 Sistem

**notifications** — id, user_id FK, type, title, body, payload JSONB, read_at, created_at

**audit_logs** — id, actor_id FK NULL, action VARCHAR, entity_type, entity_id, diff JSONB, ip INET, user_agent, created_at (yalnızca ekleme; güncelleme/silme yetkisi yok)

### 3.8 İlişki Özeti
```
departments 1─* teams 1─* team_members *─1 users
departments 1─* categories (varsayılan birim)     categories 1─* sla_policies
districts 1─* neighbourhoods 1─* issues
issues 1─* reports *─1 users
issues 1─* attachments | issue_status_history | assignments | comments | issue_supports
issues ─(merged_into_id)→ issues      issues ─(recurrence_of_id)→ issues   ⭐
issues *─1 weather_alerts             recurring_hotspots *─1 categories / neighbourhoods
```

---

## 4. API Uç Noktaları

Taban: `/api/v1`. Tüm yanıtlar JSON. Liste uçları **cursor tabanlı sayfalama** kullanır.

**Standart yanıt zarfı (tüm uç noktalar):**
```json
{ "success": true,  "data": { } }
{ "success": false, "error": { "code": "OUT_OF_SERVICE_AREA", "message": "Bildirilen konum belediye hizmet alanı dışında." } }
```
Doğrulama hatalarında `error.details: [{ "field": "latitude", "issue": "..." }]` alanı eklenir.
**Liste formatı:** `{ "success": true, "data": { "items": [...], "nextCursor": "0193..." } }`

> Bu bölümdeki örnek gövdeler tasarım aşamasında yazılmıştır; uygulanan uç noktaların güncel listesi ve gerçek yanıt örnekleri `backend/README.md` dosyasındadır.

### 4.1 Auth
| Metod | Yol | Yetki | Açıklama |
|---|---|---|---|
| POST | `/auth/register` | herkes | Vatandaş kaydı |
| POST | `/auth/login` | herkes | Access token + refresh cookie |
| POST | `/auth/refresh` | cookie | Token rotasyonu |
| POST | `/auth/logout` | auth | Refresh iptali |
| POST | `/auth/verify-email` | herkes | |
| POST | `/auth/forgot-password` / `/auth/reset-password` | herkes | |
| GET | `/auth/me` | auth | |

```json
// POST /auth/login → 200
{ "access_token": "eyJ...", "token_type": "bearer", "expires_in": 900,
  "user": { "id": "0193...", "full_name": "Ayşe Yılmaz", "role": "operator", "department": { "id": "...", "name": "Fen İşleri" } } }
```

### 4.2 Bildirim (Vatandaş)
| Metod | Yol | Yetki | Açıklama |
|---|---|---|---|
| POST | `/media/upload-url` | auth | Presigned yükleme URL'i |
| POST | `/reports/check-duplicates` | auth | Gönderim öncesi yakın açık sorunlar |
| POST | `/reports` | auth | Yeni bildirim (Idempotency-Key başlığı zorunlu) |
| GET | `/reports/me` | citizen | Bildirimlerim |
| GET | `/issues/track/{tracking_code}` | herkes | Kamuya açık durum (kişisel veri yok) |
| POST | `/issues/{id}/support` | citizen | "Ben de gördüm" |
| POST | `/issues/{id}/feedback` | citizen | Çözüm onayı / itiraz |

```json
// POST /reports/check-duplicates  { "category_id": "...", "lat": 41.0151, "lng": 28.9795 }
{ "candidates": [
  { "issue_id": "0193...", "tracking_code": "KG-24-8F3K2", "title": "Derin çukur", "distance_m": 22.4,
    "status": "ASSIGNED", "support_count": 7, "thumbnail_url": "https://..." } ] }

// POST /reports → 201
{ "report_id": "0193...", "issue": { "id": "0193...", "tracking_code": "KG-24-9A1ZQ", "status": "NEW",
  "was_merged": false, "is_recurrence": true, "recurrence_of": "KG-24-1B7XX" } }
```

### 4.3 Sorun Yönetimi (Personel)
| Metod | Yol | Yetki | Açıklama |
|---|---|---|---|
| GET | `/issues` | personel | Filtre: status, category, department, neighbourhood, priority, bbox, sla_breached, q, tarih |
| GET | `/issues/{id}` | personel / sahibi | Detay + report'lar + zaman çizelgesi |
| PATCH | `/issues/{id}` | operator+ | Kategori/öncelik/başlık (If-Match: version) |
| POST | `/issues/{id}/transition` | role göre | `{ "to": "VERIFIED", "note": "..." }` |
| POST | `/issues/{id}/assign` | operator, dept_manager | `{ "team_id": "..." }` |
| POST | `/issues/{id}/merge` | operator | `{ "target_issue_id": "..." }` |
| POST | `/issues/{id}/comments` | personel | |
| GET | `/issues/{id}/history` | personel | |
| GET | `/tasks/me` | field_agent | Atanan işlerim |
| GET | `/issues/map` | personel | bbox içindeki hafif GeoJSON (zoom'a göre kümeli) |

```json
// GET /issues/{id}
{ "id": "0193...", "tracking_code": "KG-24-8F3K2", "status": "IN_PROGRESS", "priority": "P2", "priority_score": 71.5,
  "category": { "code": "ROAD.POTHOLE", "name": "Yol Çukuru" },
  "location": { "lat": 41.0151, "lng": 28.9795 }, "address_text": "Atatürk Cd. No:12",
  "neighbourhood": { "id": "...", "name": "Cumhuriyet" },
  "assigned_team": { "id": "...", "name": "Asfalt Ekibi 3" },
  "report_count": 4, "support_count": 11,
  "recurrence": { "is_recurrence": true, "index": 3, "previous": ["KG-23-...", "KG-24-..."], "hotspot_id": "..." },
  "sla": { "resolve_due": "2026-12-03T09:00:00Z", "remaining_minutes": 1840, "breached": false },
  "attachments": [{ "kind": "report", "url": "https://...", "thumb_url": "https://..." }],
  "version": 6 }

// POST /issues/{id}/transition → 409 (geçersiz geçiş)
{ "error": { "code": "INVALID_TRANSITION", "message": "NEW durumundan RESOLVED durumuna geçilemez.", "allowed": ["VERIFIED","REJECTED","DUPLICATE"] } }
```

### 4.4 Analitik ⭐
Ortak sorgu parametreleri: `from`, `to`, `category_ids[]`, `department_ids[]`, `neighbourhood_ids[]`, `statuses[]`, `priority[]`. Yetki: `analyst`, `dept_manager` (kendi birimi), `admin`. Kamuya açık sürümler `/public/analytics/*` altında, hassasiyeti azaltılmış (H3 r8, minimum 5 kayıt eşiği).

| Metod | Yol | Açıklama |
|---|---|---|
| GET | `/analytics/summary` | KPI kartları |
| GET | `/analytics/heatmap/points` | Ağırlıklı noktalar (KDE için), `weight=count|support|priority` |
| GET | `/analytics/heatmap/h3` | `resolution=7..10`, `metric=count|density|avg_resolve_hours|recurrence_rate` |
| GET | `/analytics/hotspots/gistar` | Getis-Ord Gi* sonucu (H3 hücreleri + z, p, güven sınıfı) |
| GET | `/analytics/clusters` | DBSCAN kümeleri, `eps_m`, `min_points` |
| GET | `/analytics/recurring` | Kronik noktalar listesi, `min_recurrence`, `window_days` |
| GET | `/analytics/recurring/{id}` | Bir kronik noktanın tüm tekrar zinciri |
| PATCH | `/analytics/recurring/{id}` | Durum (`permanent_fix_planned` vb.) ve not |
| GET | `/analytics/trends` | `interval=day|week|month`, `group_by=category|department|neighbourhood` |
| GET | `/analytics/temporal-matrix` | Gün × saat matrisi |
| GET | `/analytics/weather-correlation` | `category_id`, `variable=precipitation|temperature|wind`, `max_lag_hours` |
| GET | `/analytics/risk-forecast` | Yarın için mahalle risk skorları |
| GET | `/analytics/neighbourhoods` | Mahalle karşılaştırma (normalize oranlar) |
| GET | `/analytics/sla` | Birim/kategori bazlı SLA uyumu |
| POST | `/analytics/recompute` | admin: ağır analizleri yeniden hesaplat (202 + job_id) |
| GET | `/analytics/jobs/{job_id}` | Görev durumu |
| GET | `/analytics/export` | `format=csv|geojson|pdf`, `report=...` |

```json
// GET /analytics/summary?from=2026-11-01&to=2026-11-30
{ "period": { "from": "2026-11-01", "to": "2026-11-30" },
  "kpis": { "total_issues": 1842, "open_issues": 312, "resolved": 1490, "median_resolve_hours": 31.5,
            "sla_compliance_pct": 87.2, "recurring_hotspots_active": 46, "recurrence_rate_pct": 14.8 },
  "delta_vs_prev_period": { "total_issues_pct": 12.4, "median_resolve_hours_pct": -8.1 } }

// GET /analytics/heatmap/h3?resolution=8&metric=count
{ "resolution": 8, "metric": "count",
  "cells": [ { "h3": "881ec8a6b5fffff", "value": 57, "issues": 57, "avg_resolve_hours": 22.3, "recurrence_rate": 0.21 } ],
  "stats": { "min": 1, "max": 57, "quantiles": [3, 7, 14, 29] },
  "suppressed_cells": 12 }

// GET /analytics/hotspots/gistar?resolution=8&category_ids[]=...
{ "method": "getis_ord_gi_star", "weights": "k_ring_1", "permutations": 999, "computed_at": "2026-12-01T03:00:00Z",
  "cells": [ { "h3": "881ec8a6b5fffff", "count": 57, "z_score": 4.12, "p_value": 0.001, "class": "hot_99" },
             { "h3": "881ec8a6a1fffff", "count": 0, "z_score": -2.01, "p_value": 0.04, "class": "cold_95" } ],
  "summary": { "hot_99": 9, "hot_95": 14, "hot_90": 8, "not_significant": 402, "cold_95": 6 } }

// GET /analytics/recurring?min_recurrence=2
{ "data": [ { "id": "...", "h3_r10": "8a1ec8a6b5a7fff", "centroid": { "lat": 41.01, "lng": 28.97 },
  "category": { "code": "INFRA.SEWER_OVERFLOW", "name": "Kanalizasyon Taşması" },
  "neighbourhood": "Cumhuriyet", "issue_count": 6, "recurrence_count": 5,
  "first_seen_at": "2025-03-04T...", "last_seen_at": "2026-11-21T...", "median_days_between": 41.0,
  "total_resolution_hours": 212.5, "recurrence_score": 88.4, "weather_linked_pct": 83.0,
  "status": "active", "recommendation": "Geçici müdahale tekrarlanıyor; kalıcı altyapı yenilemesi değerlendirilmeli." } ],
  "meta": { "next_cursor": null } }

// GET /analytics/weather-correlation?category_id=...&variable=precipitation&max_lag_hours=72
{ "variable": "precipitation", "method": "spearman", "n_days": 365,
  "lags": [ { "lag_hours": 0, "rho": 0.41, "p_value": 0.0001 }, { "lag_hours": 24, "rho": 0.58, "p_value": 0.0000 } ],
  "best_lag_hours": 24,
  "threshold_effect": { "threshold_mm": 20, "mean_issues_above": 13.1, "mean_issues_below": 3.0, "ratio": 4.37 },
  "scatter": [ { "date": "2026-11-12", "precipitation_mm": 34.2, "issues": 19 } ] }

// GET /analytics/risk-forecast
{ "forecast_for": "2026-12-02", "weather": { "precipitation_mm": 28.0, "alert": "heavy_rain" },
  "neighbourhoods": [ { "id": "...", "name": "Cumhuriyet", "risk_score": 0.82, "level": "high",
    "drivers": ["5 kronik su baskını noktası", "yağış eşiği aşılıyor"], "top_hotspots": ["..."] } ] }
```

### 4.5 Meteoroloji, Coğrafya, Yönetim, Bildirim
| Metod | Yol | Açıklama |
|---|---|---|
| GET | `/weather/current` · `/weather/alerts` · `/weather/history` | |
| GET | `/geo/neighbourhoods` | GeoJSON sınırlar (önbellekli) |
| GET | `/geo/reverse?lat=&lng=` | Adres + mahalle + kent sınırı kontrolü |
| GET | `/categories` | Ağaç yapısı |
| CRUD | `/admin/users`, `/admin/departments`, `/admin/teams`, `/admin/categories`, `/admin/sla-policies` | admin |
| POST | `/admin/neighbourhoods/import` | GeoJSON içe aktarma |
| GET | `/admin/audit-logs` | |
| GET | `/notifications` · POST `/notifications/{id}/read` | |
| WS | `/ws?token=...` | Kanallar: `inbox:{department_id}`, `issue:{id}`, `user:{id}` |
| GET | `/health` · `/ready` · `/metrics` | Altyapı |

---

## 5. Kritik Uç Durumlar ve Güvenlik

### 5.1 Uç Durumlar — Veri ve İş Akışı
| # | Durum | Çözüm |
|---|---|---|
| E1 | **Aynı sorunun onlarca kez bildirilmesi** (ör. su borusu patlaması) | Gönderim öncesi öneri + sunucuda kategori yarıçapı içinde açık issue varsa otomatik report→issue bağlama; istatistikler **issue** üzerinden sayılır, böylece ısı haritası şişmez |
| E2 | Farklı kategoriyle aynı sorunun bildirilmesi | Komşu kategori grupları (ör. "su baskını" ↔ "kanalizasyon taşması") için operatöre birleştirme önerisi |
| E3 | **Kronik nokta ile tekilleştirme çakışması** | Açık issue varsa → birleştir; çözülmüş (RESOLVED/CLOSED) issue varsa ve pencere içindeyse → **yeni issue + `recurrence_of_id`**. Kapanmış sorun asla yeniden açılıp tarihçe ezilmez |
| E4 | Hatalı/düşük doğruluklu GPS | `location_accuracy_m > 100` ise vatandaştan haritada pin düzeltme istenir; kent sınırı dışı → 422 |
| E5 | Fotoğraf EXIF konumu bildirim konumundan çok uzak | Uyarı bayrağı (operatöre görünür), reddedilmez |
| E6 | Aynı fotoğrafın tekrar yüklenmesi | `sha256` + algısal hash ile tespit, spam skoruna eklenir |
| E7 | İki operatörün aynı issue'yu aynı anda düzenlemesi | `version` sütunu ile iyimser kilit → 409 `CONFLICT` |
| E8 | Geçersiz durum geçişi | Merkezi durum makinesi; rol bazlı geçiş tablosu |
| E9 | Ağ kesintisinde çift gönderim | `Idempotency-Key` başlığı (Redis'te 24 saat) |
| E10 | Birleştirme sonrası destek ve report'ların taşınması | Tek transaction'da taşıma, sayaçlar yeniden hesaplanır, kullanıcı başına tek destek korunur |
| E11 | Mahalle sınırında / sınır dışında kalan nokta | `ST_Contains` başarısızsa en yakın mahalle (`ST_DWithin` 200 m), yoksa `NULL` + admin uyarısı |
| E12 | SLA sayacı mesai dışı / `ON_HOLD` | SLA "duraklatılmış süre" düşülerek hesaplanır; P1 için 7/24 takvim |
| E13 | Vatandaş çözümü reddederse | `REOPENED`; 3. itirazda birim yöneticisine eskalasyon |
| E14 | Hesabı silinen kullanıcı | Kişisel veri anonimleştirilir, issue/istatistik korunur (KVKK uyumlu) |
| E15 | Saat dilimi | DB'de UTC; analizlerde "gün" sınırları `Europe/Istanbul` ile hesaplanır |

### 5.2 Uç Durumlar — Analitik ve İstatistik
| # | Durum | Çözüm |
|---|---|---|
| A-E1 | **Küçük örneklem** (az veri olan hücre "sıcak nokta" görünür) | Gi* permütasyon testi (999), FDR düzeltmesi; hücre başına minimum kayıt eşiği; güven sınıfı açıkça gösterilir |
| A-E2 | **Nüfus yanlılığı** (kalabalık mahalle doğal olarak çok bildirir) | Ham sayı yanında nüfus ve alan normalize oranlar; arayüzde metrik seçimi |
| A-E3 | **Bildirim yanlılığı** (dijital okuryazarlığı düşük bölgeler az bildirir = kör nokta) | "Düşük bildirim oranlı mahalleler" göstergesi; operatör telefon kanalı (`channel=operator_phone`) istatistiğe katılır |
| A-E4 | Hava verisi eksik/gecikmeli | Eksik saatler işaretlenir, korelasyonda dışlanır; API hatasında üstel geri çekilme ile yeniden deneme |
| A-E5 | Ağır sorguların panoyu yavaşlatması | Materialized view + `analytics_snapshots` önbelleği + Redis (5 dk TTL); istek zaman aşımı 10 sn, aşarsa 202 + job |
| A-E6 | Haritada on binlerce nokta | Zoom seviyesine göre sunucuda H3/kümeleme; ham nokta yalnızca yüksek zoom'da bbox ile |
| A-E7 | Kamuya açık haritada kişinin ev adresinin anlaşılması | Kamuya açık uçlarda konum H3 r8'e (~0,7 km²) indirgenir, <5 kayıtlı hücre gizlenir (k-anonimlik) |
| A-E8 | Korelasyonun nedensellik sanılması | Arayüzde ve raporda "korelasyon" ifadesi, p-değeri ve örneklem büyüklüğü her zaman gösterilir |
| A-E9 | Demo için yetersiz gerçek veri | `prisma/seed.ts` (Erzurum senaryoları): gerçekçi mekânsal kümeler, mevsimsellik, yağış bağımlılığı ve tekrarlayan noktalar içeren sentetik veri (bitirme sunumu için kritik) |

### 5.3 Güvenlik Önlemleri

**Kimlik Doğrulama ve Oturum**
- Şifre: argon2id, en az 10 karakter, yaygın şifre listesi kontrolü
- Access token 15 dk (bellekte tutulur, localStorage'da **değil**), refresh token 14 gün, `httpOnly; Secure; SameSite=Strict` cookie, her kullanımda rotasyon; yeniden kullanılan refresh token → tüm token ailesi iptal
- Başarısız girişlerde kademeli kilit (5 deneme → 15 dk), hesap numaralandırmaya karşı tek tip hata mesajı
- Personel hesapları için TOTP 2FA (MVP'de admin için zorunlu)

**Yetkilendirme**
- Her uçta rol + **nesne düzeyinde** kontrol (IDOR önlemi): vatandaş yalnızca kendi report'larını, birim yöneticisi yalnızca kendi biriminin issue'larını görür. Testlerle her rol × uç matrisi doğrulanır
- Anonim bildirimlerde `reporter_id` personele asla gösterilmez

**Girdi Doğrulama**
- Zod şemaları: uzunluk sınırları, enum'lar, koordinat aralığı (`-90..90`, `-180..180`) + kent sınır poligonu kontrolü
- Serbest metin: sunucuda saklanır, istemcide React'in otomatik kaçışı; HTML kabul edilmez (gerekirse `bleach`)
- SQL: yalnızca ORM / parametreli sorgu; PostGIS ham SQL'leri yalnızca `Prisma.sql` etiketli şablonlarla (otomatik bind parametresi); sıralama/kolon adları beyaz liste
- Dosya: presigned URL ile doğrudan MinIO'ya; MIME türü sihirli baytlarla doğrulanır (yalnızca JPEG/PNG/WEBP/HEIC), maks. 8 MB, sunucuda yeniden kodlama (polyglot dosya engeli), **EXIF temizleme**, rastgele dosya adı, ayrı alan adından sunum

**API ve Altyapı**
- Rate limit (Redis): `POST /reports` kullanıcı başına 10/saat, IP başına 30/saat; auth uçları IP başına 10/dk; analitik 60/dk
- CORS yalnızca kendi alan adı; güvenlik başlıkları: CSP, HSTS, X-Content-Type-Options, Referrer-Policy, frame-ancestors 'none'
- Refresh cookie kullanan uçlarda CSRF koruması (SameSite + double-submit token)
- Sırlar `.env` / secret manager'da; repoda yalnızca `.env.example`
- Docker konteynerleri root olmayan kullanıcıyla; DB uygulama kullanıcısı en az yetkili, `audit_logs` üzerinde UPDATE/DELETE yetkisi yok
- Bağımlılık taraması (npm audit, Dependabot) CI'da
- Yedekleme: günlük `pg_dump` + MinIO sürümleme

**Kötüye Kullanım / Spam**
- Yeni hesap ilk 24 saatte günde 3 bildirim; e-posta doğrulanmadan bildirim yok
- Spam skoru: aynı fotoğraf hash'i, çok kısa sürede çok uzak konumlar, operatör red oranı → yüksek skor ise moderasyon kuyruğu
- Anonim bildirim için de hesap gerekir (personelden gizlenir) — tamamen kimliksiz giriş yok

**KVKK (Kişisel Verilerin Korunması)**
- Kayıtta açık rıza metni ve aydınlatma metni; rıza zamanı saklanır
- Veri minimizasyonu: kamuya açık uçlarda kişisel veri ve hassas konum yok
- "Verilerimi indir" ve "hesabımı sil" (anonimleştirme) işlevleri
- Fotoğraflarda yüz/plaka bulanıklaştırma → v2 (MVP'de operatör "fotoğrafı gizle" yetkisi)

---

## 6. Yol Haritası (Aşamalar)
| Aşama | İçerik |
|---|---|
| **1** | ✅ Teknik tasarım (bu doküman) |
| **2** ✅ | Backend iskeleti + veritabanı (Docker, PostGIS, modeller, migration, auth, report/issue akışı, seed + sentetik veri) |
| 3 | Analitik motoru (H3, Gi*, DBSCAN, tekrar, zamansal, hava durumu korelasyonu, risk) |
| 4 | Frontend: vatandaş akışı + operatör/saha panoları |
| 5 | Frontend: analitik panoları ve ısı haritaları |
| 6 | Test, güvenlik sıkılaştırma, CI/CD, dokümantasyon ve sunum demosu |
