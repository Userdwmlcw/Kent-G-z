# KentGöz — Akıllı Kent Sorun Bildirim ve Yönetim Platformu

Akıllı kentin **kör noktalarındaki** sorunları (altyapı, atık, karayolu, aydınlatma, kar/buz ve diğer meteorolojik olaylar) vatandaşlardan, **kent kameralarını izleyen merkez birimlerden**, **konteyner doluluk sensörlerinden** ve **kuşbakışı gözetim yapan dronlardan** toplayan; tekrar eden bildirimleri 50 m kümelemeyle tek kayıtta birleştiren, işi **sahadaki en yakın ekibe** öncelikli yönlendiren ve **mekânsal-istatistiksel analizle** (H3, Getis-Ord Gi\*, Spearman, kestirimci bakım) sorunların biriktiği bölgeleri haritada gösteren platform.

Pilot kent: **Erzurum** (Yakutiye · Palandöken · Aziziye)

## Mimari (v2.0)

```
 Vatandaş / Operatör / Saha / Analist           Sahadaki donanım
        (tarayıcı, telefon)               LoRaWAN ağ geçidi · drone istasyonu
               │                                   │            │
        ┌──────▼──────┐                    HTTPS (X-Device-Key)  MQTT (Mosquitto, ACL)
        │  frontend   │  React + Vite +            │            │
        │  (Nginx)    │  Tailwind + Leaflet ┌──────▼────────────▼──────┐
        └──────┬──────┘                     │        backend           │
               │ /api/v1 (REST + SSE)       │  FastAPI · SQLAlchemy    │
               └───────────────────────────►│  GeoAlchemy2 · Pydantic  │
                                            │  NumPy/SciPy/pandas · h3 │
                                            └────────────┬─────────────┘
                                                         │
                                              PostgreSQL 16 + PostGIS 3
```

| Klasör | İçerik |
|---|---|
| [`backend/`](backend/) | **Python 3.13 · FastAPI · SQLAlchemy 2 (async) · GeoAlchemy2 · Pydantic v2 · Alembic** — REST API, MQTT köprüsü, analitik, simülatörler, testler |
| [`frontend/`](frontend/) | **React 19 · Vite · TypeScript · Tailwind CSS 4 · Leaflet** — tek sayfalık web uygulaması |
| [`mobile/`](mobile/) | **React Native · Expo SDK 58 · Expo Router** — vatandaş, saha ekibi ve merkez için telefon uygulaması (Expo Go ile QR okutarak açılır) |
| [`deploy/`](deploy/) | Mosquitto yapılandırması ve cihaz ACL'si |
| [`docs/TEKNIK_TASARIM.md`](docs/TEKNIK_TASARIM.md) | Teknik tasarım: kapsam, mimari, veritabanı, API, donanım, uç durumlar, güvenlik |

## Ekranlar

| Komuta: kör noktalar + ısı haritası | Akıllı atık yönetimi | Drone gözetim merkezi |
|---|---|---|
| ![](docs/ekran-goruntuleri/komuta-harita.jpg) | ![](docs/ekran-goruntuleri/atik-yonetimi.jpg) | ![](docs/ekran-goruntuleri/drone-gozetim.jpg) |

| Kent Sağlığı Raporu | Vatandaş portalı | Kamera İzleme Merkezi |
|---|---|---|
| ![](docs/ekran-goruntuleri/kent-sagligi-raporu.jpg) | ![](docs/ekran-goruntuleri/vatandas-kategori.jpg) | ![](docs/ekran-goruntuleri/kamera-izleme-merkezi.jpg) |

Diğer görüntüler: [`docs/ekran-goruntuleri/`](docs/ekran-goruntuleri/). Görüntüler, harita karo sunucularına erişimi olmayan bir test ortamında alındığı için harita zemini düz gridir; gerçek tarayıcıda OpenStreetMap/CARTO karoları görünür.

## Hızlı başlangıç

**Docker ile (tek komut):**

```bash
docker compose up -d --build
```

```bash
docker compose run --rm seed
```

Arayüz `http://localhost:8080`, API belgesi `http://localhost:8000/docs`.

**Yerel geliştirme** (Python 3.13 + [uv](https://docs.astral.sh/uv/), Node 22, PostgreSQL 16 + PostGIS 3, isteğe bağlı Mosquitto):

```bash
cd backend && cp .env.example .env && uv sync && uv run alembic upgrade head && uv run python -m scripts.seed
```

```bash
cd backend && uv run uvicorn app.server:app --reload --port 8000
```

```bash
cd frontend && cp .env.example .env.local && npm install && npm run dev
```

Arayüz `http://localhost:5173`. Demo hesaplarının hepsinin şifresi `KentGoz!2026` (giriş ekranında kısayollar var): `operator@kentgoz.test`, `analist@kentgoz.test`, `saha1.1@kentgoz.test`, `vatandas1@kentgoz.test` …

**Donanım simülatörleri** (gerçek cihaz yokken; HTTP veya `--mqtt`):

```bash
cd backend && uv run python -m scripts.sim_sensors 10 3 --mqtt
```

```bash
cd backend && uv run python -m scripts.sim_drone DRN-02 dadaskent --mqtt
```

## Telefonda çalıştırma (mobil uygulama)

**En kolayı:** [Releases](https://github.com/Userdwmlcw/kent-g-z/releases) sayfasından `KentGoz-*.apk` dosyasını Android telefona indirip kurun. Uygulama **çevrimdışı demo** modunda açılır: sunucu ya da bilgisayar gerekmez, Erzurum pilot verisi ve backend'in iş kuralları (kümeleme, akıllı değerlendirme, ekip önerisi, saha kapatma, atık sensörleri, drone onayı) telefonun içinde çalışır.

Gerçek backend'e bağlanmak ya da Expo Go ile geliştirme yapmak için:

```bash
cd mobile && npm install && npx expo start
```

Adım adım kurulum, sunum akışı ve sorun giderme: [`mobile/README.md`](mobile/README.md).

## Donanımla uyum

- **İki protokol:** HTTPS REST (`X-Device-Key`) ve **MQTT** (QoS 1, cihaz başına konu dalı, ACL). LoRaWAN/NB-IoT ağ geçitleri ve drone yer istasyonları doğrudan bağlanabilir; aynı şemalar ve servisler kullanılır.
- **Cihaz kayıt defteri:** her cihazın kendi anahtarı (yalnızca özeti saklanır), iptal/döndürme, son görülme, IP ve donanım yazılımı sürümü. Sensör ve drone ilk veride kendi ağ geçidine/istasyonuna bağlanır; başka cihaz onların adına veri gönderemez.
- **Çift yönlü:** planlanan drone görevi istasyona MQTT ile anında (retained) iletilir; istasyon HTTP ile de çekebilir.
- **Dayanıklılık:** tekrar gönderilen okuma/tespit ayıklanır (zaman damgası, `externalId`), geç gelen okuma güncel durumu ezmez, gelecekten gelen saat reddedilir, MQTT bağlantısı koparsa üstel geri çekilmeyle yeniden kurulur.
- **Otomasyon:** konteyner dolunca veya 3 saat içinde dolacağı öngörülünce toplama görevi açılır ve en uygun ekibe atanır; ≥0,92 güvenli drone tespiti beklemeden kayda dönüşür.

## Kalite

- Backend: **pytest** (birim + gerçek PostGIS üzerinde entegrasyon), **ruff**, **mypy --strict**.
- Frontend: ESLint (React 19 hooks), TypeScript strict, Vite üretim derlemesi.
- Mobil: TypeScript strict, Expo ESLint, çevrimdışı demo sunucusu senaryo testi, Android paket derlemesi (`expo export`).
- GitHub Actions: her push'ta üç iş (`.github/workflows/ci.yml`).

## Aşamalar

1. ✅ Teknik tasarım dokümanı
2. ✅ Veritabanı ve çekirdek servisler (bildirim birleştirme, kör nokta analizi, iş emri akışı)
3. ✅ Arayüzler; saha öncelikli yönlendirme; kış operasyonu; kamera izleme
4. ✅ Akıllı analiz (aciliyet, mükerrer tespiti), Kent Sağlığı Raporu
5. ✅ Akıllı atık yönetimi ve drone gözetimi
6. ✅ **v2.0:** Python/FastAPI backend, React/Vite/Leaflet frontend, MQTT ve cihaz kayıt defteri, Getis-Ord Gi\*, yenileme anahtarı rotasyonu, canlı akış (SSE), Docker Compose, CI
7. ⏳ DBSCAN ve mevsimsel ayrıştırma, risk tahmin modeli, mahalle sınırlarının GeoJSON ile içe aktarımı, 2FA, e-posta/SMS bildirimleri
