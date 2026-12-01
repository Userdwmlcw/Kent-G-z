# KentGöz — Akıllı Kent Sorun Bildirim ve Yönetim Platformu

Akıllı kentin **kör noktalarındaki** sorunları (altyapı, atık, karayolu, aydınlatma, meteorolojik olaylar) vatandaşlardan toplayan, tekrar eden bildirimleri tek kayıtta birleştiren, ilgili saha ekibine ileten ve **mekânsal-istatistiksel analizle** sorunların biriktiği bölgeleri ortaya çıkaran web platformu.

Pilot kent: **Erzurum** (Yakutiye · Palandöken · Aziziye)

## Depo yapısı

| Klasör | İçerik | Durum |
|---|---|---|
| [`docs/TEKNIK_TASARIM.md`](docs/TEKNIK_TASARIM.md) | Teknik tasarım: kapsam, mimari, veritabanı, API, uç durumlar, güvenlik | ✅ Aşama 1 |
| [`backend/`](backend/) | Node.js 22 + TypeScript + Fastify + Prisma 7 + PostgreSQL/PostGIS API | ✅ Aşama 2 |
| `frontend/` | React + TypeScript + MapLibre arayüzü | ⏳ Sonraki aşama |

## Hızlı başlangıç

Gereksinimler: Node.js 22+, PostgreSQL 16 + PostGIS 3 (veya Docker).

```bash
docker compose up -d db
```

```bash
cd backend && cp .env.example .env && npm install
```

```bash
npm run db:deploy && npm run db:seed
```

```bash
npm run dev
```

API `http://localhost:3000` adresinde çalışır. Ayrıntılar ve demo hesapları için [`backend/README.md`](backend/README.md).

## Aşamalar

1. ✅ Teknik tasarım dokümanı
2. ✅ Veritabanı katmanı ve çekirdek servisler (bildirim birleştirme, kör nokta analizi, iş emri akışı)
3. ⏳ Analitik motoru: Getis-Ord Gi\*, DBSCAN, kronik nokta skoru, hava durumu korelasyonu, risk tahmini
4. ⏳ Frontend: vatandaş, operatör ve saha ekranları
5. ⏳ Frontend: analitik panoları ve ısı haritaları
6. ⏳ Test, güvenlik sıkılaştırma, CI/CD ve sunum demosu
