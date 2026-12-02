# KentGöz API (backend)

Python 3.13 · FastAPI · SQLAlchemy 2 (async) · GeoAlchemy2 · Pydantic v2 · Alembic · PostgreSQL 16 + PostGIS 3 · NumPy/SciPy/pandas · h3 · MQTT (aiomqtt)

Etkileşimli API belgesi: `http://localhost:8000/docs` (OpenAPI 3.1, 54 uç nokta).

## Kurulum

Gereksinimler: Python 3.13, [uv](https://docs.astral.sh/uv/), PostgreSQL 16 + PostGIS 3, (isteğe bağlı) Mosquitto.

```bash
cp .env.example .env
```

```bash
uv sync
```

```bash
uv run alembic upgrade head
```

```bash
uv run python -m scripts.seed
```

```bash
uv run uvicorn app.server:app --reload --port 8000
```

| Komut | Açıklama |
|---|---|
| `uv run uvicorn app.server:app --reload` | Geliştirme sunucusu |
| `uv run alembic upgrade head` | Migration'ları uygular |
| `uv run alembic revision --autogenerate -m "..."` | Model değişikliğinden migration üretir (PostGIS uyumlu) |
| `uv run python -m scripts.seed` | Erzurum demo verisi (**mevcut veriyi siler**) + cihaz anahtarları (`.device-keys.json`) |
| `uv run python -m scripts.refresh_field` | Sahadaki ekiplerin ve uçuştaki dronların konum zamanını tazeler (sunum öncesi) |
| `uv run python -m scripts.sim_sensors [tur] [sn] [--mqtt]` | Konteyner sensör ağ geçidi simülatörü (HTTP veya MQTT) |
| `uv run python -m scripts.sim_drone [DRN-kodu] [rota] [--mqtt]` | Drone yer istasyonu simülatörü: görev al → telemetri → görüntülü tespit → görevi kapat |
| `uv run python -m scripts.device list\|add\|rotate\|disable` | Cihaz kayıt defteri (anahtar üretme/döndürme/iptal) |
| `uv run pytest` | Birim + entegrasyon testleri (gerçek PostGIS test veritabanında) |
| `uv run ruff check . && uv run mypy app` | Statik analiz (mypy strict) |

Test veritabanı varsayılanı `postgresql://postgres:postgres@localhost:5432/kentgoz_test` (`TEST_DATABASE_URL` ile değiştirilebilir); testler migration'ları kendileri uygular.

## Mimari

```
app/
├── main.py              # uygulama fabrikası: hata işleyiciler, CORS, güvenlik başlıkları, /health, /ready
├── server.py            # üretim giriş noktası (uvicorn app.server:app)
├── runtime.py           # arka plan bileşenleri: atık otomasyonu, MQTT köprüsü, periyodik görevler
├── api.py               # tüm yönlendiriciler /api/v1 altında
├── core/                # ayarlar, veritabanı, hata/yanıt zarfı, güvenlik (JWT, argon2, cihaz anahtarı),
│                        # olay yolu (commit sonrası yayın), hız sınırlayıcı, bağımlılıklar
├── models/              # SQLAlchemy + GeoAlchemy2 modelleri (31 tablo)
├── geo/                 # haversine, H3, PostGIS ifadeleri
├── storage/             # dosya deposu (yerel disk; S3/MinIO için arayüz) + görsel işleme (Pillow)
├── integrations/        # MQTT köprüsü
├── jobs/                # önleyici atık kontrolü, SLA ihlal işaretleme
└── modules/             # her modülde router.py + service.py (+ schemas.py)
    auth · reports · issues · work_orders · dispatch · field · operations · cameras · triage
    analytics · waste · drones · devices · iot · notifications · events · media
```

İlkeler:
- **Servis katmanı HTTP'den bağımsızdır.** Aynı servis fonksiyonları HTTP uçlarından, MQTT köprüsünden, seed'den ve testlerden çağrılır.
- **Tek yanıt zarfı:** `{ "success": true, "data": … }` veya `{ "success": false, "error": { "code", "message", "details?" } }`. JSON alanları camelCase, Python tarafı snake_case (Pydantic alias).
- **Olaylar commit'ten sonra yayınlanır** (`PendingEvents`): canlı akış (SSE), MQTT görev komutları ve atık otomasyonu bu olaylara abonedir; geri alınan işlem olay üretmez.
- **İlişkiler `lazy="raise"`:** async ortamda gizli sorgu (N+1) oluşamaz; her yükleme açıkça yazılır.
- **Konum:** `latitude`/`longitude` uygulama tarafından yazılır, `location geography(Point,4326)` veritabanında hesaplanan (GENERATED) kolondur ve GiST indekslidir.

## Donanım entegrasyonu

Sahadaki donanım iki yoldan bağlanır; ikisi de aynı Pydantic şemalarını ve servisleri kullanır.

**1. HTTP (REST):** `X-Device-Key: kgd_<önek>.<gizli>` başlığı. Her cihazın kendi anahtarı vardır; sunucuda yalnızca gizli kısmın SHA-256 özeti saklanır, karşılaştırma sabit zamanlıdır. Anahtar iptal edilebilir ve döndürülebilir; son görülme, IP ve donanım yazılımı sürümü (`X-Firmware-Version`) kaydedilir.

| Metod | Yol | Cihaz | Açıklama |
|---|---|---|---|
| POST | `/iot/containers/readings` | sensör ağ geçidi | Toplu okuma (≤500): `sensorId`, `fillPercent`, `temperatureC`, `batteryPercent`, `recordedAt` |
| POST | `/iot/drones/{kod}/telemetry` | drone istasyonu | Konum, irtifa, pil, yön |
| GET | `/iot/drones/{kod}/mission` | drone istasyonu | Sıradaki görev (alınca IN_PROGRESS) |
| POST | `/iot/drones/{kod}/missions/{id}/complete` | drone istasyonu | Görev bitti / iptal |
| POST | `/iot/drones/{kod}/detections` | drone istasyonu | Görüntü analizi tespitleri (≤20; `externalId` ile tekrar gönderim ayıklanır; `bbox`, `modelVersion`, base64 görüntü ≤6 MB) |

**2. MQTT:** LoRaWAN/NB-IoT ağ geçitleri ve drone istasyonları genellikle MQTT kullanır. `MQTT_ENABLED=true` iken API, aracıya (Mosquitto) bağlanır:

```
kentgoz/v1/gateways/{ağGeçidi}/readings                      ← okumalar
kentgoz/v1/stations/{istasyon}/drones/{drone}/telemetry      ← telemetri
kentgoz/v1/stations/{istasyon}/drones/{drone}/detections     ← tespitler
kentgoz/v1/stations/{istasyon}/drones/{drone}/missions/{id}/complete
kentgoz/v1/stations/{istasyon}/drones/{drone}/mission        → planlanan görev (sunucu yayınlar, retained, QoS 1)
```

Kimlik aracıda doğrulanır (kullanıcı adı = cihaz kodu); `deploy/mosquitto/acl` her cihazın yalnızca kendi dalına yazmasına izin verir. Köprü ayrıca cihazın kayıt defterinde etkin olduğunu kontrol eder. Bağlantı koparsa üstel geri çekilmeyle yeniden bağlanır.

**Yetki kapsamı:** Bir sensör ilk okumasında onu gönderen ağ geçidine bağlanır; başka ağ geçidi o sensör adına veri gönderemez (`foreignSensors`). Bir drone da aynı şekilde istasyonuna bağlanır.

## Uç noktalar (`/api/v1`)

| Grup | Uçlar |
|---|---|
| Kimlik | `POST /auth/login`, `/auth/register`, `/auth/refresh`, `/auth/logout`, `GET /auth/me` |
| Herkese açık | `GET /public/categories`, `GET /public/track/{kod}` (kişisel veri yok, konum ~100 m yuvarlanır) |
| Bildirim | `POST /reports` (JSON veya multipart + `photos`, `Idempotency-Key`), `POST /reports/check-duplicates`, `GET /reports/mine` |
| Akıllı sınıflandırma | `POST /triage/analyze`, `GET /issues/{id}/duplicates`, `POST /issues/{id}/merge` |
| Sorunlar | `GET /issues`, `GET /issues/{id}`, `GET /teams` |
| İş emirleri | `GET /work-orders/{id}/team-suggestions`, `POST /work-orders/{id}/assign` · `/start` · `/resolve` (multipart), `GET /work-orders/mine` |
| Saha | `GET /field/me`, `POST /field/location`, `POST /field/duty` |
| Merkez | `GET /cameras`, `GET /cameras/{id}`, `POST /cameras/{id}/observations`, `POST /operations/reports`, `GET /dispatch/rank` |
| Analitik | `GET /analytics/blind-spots`, `GET /analytics/city-health` |
| Atık | `GET /waste/overview`, `GET /waste/containers`, `GET /waste/containers/{id}`, `POST /waste/containers/{id}/dispatch` |
| Drone | `GET /drones`, `GET /drones/detections`, `POST /drones/detections/{id}/confirm` · `/dismiss`, `GET/POST /drones/missions` |
| Cihazlar | `/iot/...` (yukarıda), `GET/POST /devices`, `POST /devices/{id}/rotate-key`, `POST /devices/{id}/status` (yönetici) |
| Canlı akış | `GET /events/stream` (Server-Sent Events) |
| Diğer | `GET /notifications`, `POST /notifications/{id}/read`, `GET /media/{anahtar}`, `GET /health`, `GET /ready` |

## Çekirdek algoritmalar

- **50 m kümeleme (tekilleştirme)** — `modules/reports/service.py`: kategori × H3 r7 hücreleri danışma kilidiyle kilitlenir; `ST_DWithin` ile yarıçap içindeki en yakın açık kayıt `FOR UPDATE` ile bulunur. Bulunursa birleştirilir (sayaç, öncelik yalnız yukarı, SLA kısalır); bulunmazsa yeni kayıt açılır ve son 90 günde aynı noktada çözülmüş kayıt varsa "tekrar" zincirine bağlanır.
- **Öncelik puanı** — `modules/issues/priority.py`: kategori, bildirim yoğunluğu (log), destek, vatandaş aciliyeti, kritik tesis, hava uyarısı, tekrar, ulaşım etkisi ve metin aciliyetinin açıklanabilir toplamı (0–100 → P1–P4).
- **Akıllı sınıflandırma** — `modules/triage/`: kural tabanlı Türkçe metin analizi; 1–10 aciliyet + gerekçeler, kategori önerisi, kış kategorilerinde ulaşım etkisi; konum + metin benzerliğiyle mükerrer şüphelileri.
- **Saha öncelikli yönlendirme** — `modules/dispatch/service.py`: `mesafe + 1,5 × açık iş + (işte 1) + (sahada değil 3)`; yeni iş 3 km içindeki sahadaki ekiplere anında bildirilir.
- **Kör noktalar** — `modules/analytics/`: H3 hücrelerine pandas ile gruplama, 0–100 yoğunluk skoru (sıklık, gecikme, tekrar, baskı) ve **Getis-Ord Gi\*** sıcak nokta istatistiği (z ≥ 1,65/1,96/2,58 → %90/%95/%99 güven).
- **Kent Sağlığı** — sağlık skoru, mahalle yoğunluğu, ekip SLA'ları, yağış–arıza **Spearman** korelasyonu (SciPy), kestirimci bakım (tekrar aralığından sonraki olası arıza tarihi + risk).
- **Akıllı atık** — en küçük kareler dolma hızı (NumPy), tahmini dolma zamanı, eşik veya 3 saat içinde dolma öngörüsüyle otomatik/önleyici toplama, aynı tur önerisi; görev kapanınca boşaltma kaydı; dolu konteyner yanında kirlilik bildirimi gelince anında toplama.
- **Drone** — tespit → onay kuyruğu (≥0,92 güvende otomatik), kategoriye eşleme, görüntü kanıt olarak eklenir; `DRONE` kanalıyla aynı birleştirme algoritmasından geçer.

## Güvenlik

- Parolalar **argon2id**; kullanıcı yokken de aynı süre harcanır (hesap numaralandırmaya karşı).
- Kısa ömürlü JWT erişim anahtarı (15 dk) + **döndürülen yenileme anahtarı** (httpOnly, SameSite=Strict çerez, 14 gün). İptal edilmiş bir yenileme anahtarı tekrar kullanılırsa (çalınma belirtisi) tüm aile iptal edilir.
- Rol tabanlı yetki her uçta bağımlılıkla zorlanır; birim yöneticisi yalnızca kendi biriminin verisini görür.
- Fotoğraflar sihirli bayt kontrolünden geçer, EXIF/GPS silinerek WebP'ye yeniden kodlanır, dekompresyon bombasına karşı piksel sınırı vardır.
- Vatandaş yalnızca kendi bildirdiği kayıtların fotoğraflarını görebilir; incelemedeki drone görüntüleri yalnızca personele açıktır.
- Hız sınırı (giriş 10/dk, kayıt 5/10 dk, bildirim 30/sa + kullanıcı başına saatlik kota), `Idempotency-Key` ile çift kayıt koruması, iyimser kilit (`version`).
- Güvenlik başlıkları (nosniff, frame deny, HSTS üretimde), denetim kaydı (`audit_logs`, cihaz kimliğiyle).
