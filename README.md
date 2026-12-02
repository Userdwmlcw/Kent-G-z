# KentGöz — Akıllı Kent Sorun Bildirim ve Yönetim Platformu

Akıllı kentin **kör noktalarındaki** sorunları (altyapı, atık, karayolu, aydınlatma, kar/buz ve diğer meteorolojik olaylar) vatandaşlardan, **kent kameralarını izleyen merkez birimlerden**, **konteyner doluluk sensörlerinden** ve **kuşbakışı gözetim yapan dronlardan** toplayan, tekrar eden bildirimleri tek kayıtta birleştiren, işi **sahadaki en yakın ekibe** öncelikli yönlendiren ve **mekânsal-istatistiksel analizle** sorunların biriktiği bölgeleri Google Maps üzerinde gösteren web platformu.

Pilot kent: **Erzurum** (Yakutiye · Palandöken · Aziziye)

![Komuta ve Kontrol Haritası](docs/ekran-goruntuleri/komuta-harita.jpg)

## Depo yapısı

| Klasör | İçerik | Durum |
|---|---|---|
| [`docs/TEKNIK_TASARIM.md`](docs/TEKNIK_TASARIM.md) | Teknik tasarım: kapsam, mimari, veritabanı, API, uç durumlar, güvenlik | ✅ Aşama 1 |
| [`backend/`](backend/) | Node.js 22 + TypeScript + Fastify + Prisma 7 + PostgreSQL/PostGIS API | ✅ Aşama 2 |
| [`frontend/`](frontend/) | Next.js 16 + React 19 + Tailwind 4 + Google Maps + deck.gl arayüzü | ✅ Aşama 3 |

## Ekranlar

| Vatandaş portalı | Komuta: Ekip Ata | Saha görev ekranı |
|---|---|---|
| ![](docs/ekran-goruntuleri/vatandas-konum.jpg) | ![](docs/ekran-goruntuleri/komuta-ekip-ata.jpg) | ![](docs/ekran-goruntuleri/saha-gorevler.jpg) |

| Kent Sağlığı Raporu | Akıllı ön değerlendirme | Mükerrer tespiti |
|---|---|---|
| ![](docs/ekran-goruntuleri/kent-sagligi-raporu.jpg) | ![](docs/ekran-goruntuleri/vatandas-akilli-on-degerlendirme.jpg) | ![](docs/ekran-goruntuleri/komuta-mukerrer-tespiti.jpg) |

| Kamera İzleme Merkezi | Kış operasyonu (komuta) | Saha: tuzlama / küreme kaydı |
|---|---|---|
| ![](docs/ekran-goruntuleri/kamera-izleme-merkezi.jpg) | ![](docs/ekran-goruntuleri/komuta-kis-operasyonu.jpg) | ![](docs/ekran-goruntuleri/saha-kis-mudahale.jpg) |

| Akıllı atık yönetimi | Konteyner ayrıntısı (koyu) | Drone gözetim merkezi |
|---|---|---|
| ![](docs/ekran-goruntuleri/atik-yonetimi.jpg) | ![](docs/ekran-goruntuleri/atik-konteyner-detay-koyu.jpg) | ![](docs/ekran-goruntuleri/drone-gozetim.jpg) |

Diğer görüntüler (koyu tema, kör nokta altıgenleri, takip, onarım kapatma): [`docs/ekran-goruntuleri/`](docs/ekran-goruntuleri/). Görüntüler Google Maps API anahtarı olmadan alındığı için haritada "geliştirme" filigranı var.

## Hızlı başlangıç

Gereksinimler: Node.js 22+, PostgreSQL 16 + PostGIS 3 (veya Docker).

```bash
docker compose up -d db
```

```bash
cd backend && cp .env.example .env && npm install && npm run db:deploy && npm run db:seed
```

```bash
cd backend && npm run dev
```

Ayrı bir terminalde:

```bash
cd frontend && cp .env.example .env.local && npm install && npm run dev
```

Donanım bu projenin kapsamı dışındadır. Sensörlerin ve dronların sisteme veri gönderdiği uçlar hazırdır; sunumda gerçek cihazların yerine simülatörler kullanılır:

```bash
cd backend && npm run sim:sensors -- 10 3
```

```bash
cd backend && npm run sim:drone -- DRN-02 dadaskent
```

Arayüz `http://localhost:3001`, API `http://localhost:3000` adresinde çalışır. Demo hesaplarının hepsinin şifresi `KentGoz!2026`; giriş ekranında kısayollar var. Google Maps anahtarı ve harita sembolojisi için [`frontend/README.md`](frontend/README.md).

## Aşamalar

1. ✅ Teknik tasarım dokümanı
2. ✅ Veritabanı katmanı ve çekirdek servisler (bildirim birleştirme, kör nokta analizi, iş emri akışı)
3. ✅ Arayüzler: vatandaş portalı, komuta haritası, saha ekranı; saha öncelikli ekip yönlendirme
   ✅ Kış operasyonu (kar birikimi, tuzlama, çatı/saçak buzu) ve Kamera İzleme Merkezi
   ✅ Akıllı atık yönetimi (konteyner doluluk sensörleri, otomatik/önleyici toplama, yol kenarı çöp kirliliği) ve drone gözetimi (hava görüntüsünden tespit → operatör onayı → iş emri)
4. ✅ Akıllı analiz: metinden 1–10 aciliyet ve kategori önerisi, mükerrer tespiti ve birleştirme; Kent Sağlığı Raporu (mahalle yoğunluğu, ekip SLA'ları, yağış–arıza ilişkisi, kestirimci bakım)
5. ⏳ İleri istatistik: Getis-Ord Gi\*, DBSCAN, mevsimsel ayrıştırma, risk tahmini modeli
6. ⏳ Güvenlik sıkılaştırma (yenileme anahtarı, 2FA), WebSocket, CI/CD ve sunum demosu
