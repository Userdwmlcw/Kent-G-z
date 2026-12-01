# KentGöz Arayüzü (frontend)

Next.js 16 (App Router) · React 19 · TypeScript (strict) · Tailwind CSS 4 · Google Maps (`@vis.gl/react-google-maps`) · deck.gl · TanStack Query

## Ekranlar

| Yol | Ekran | Kim |
|---|---|---|
| `/vatandas` | **Vatandaş Bildirim Portalı** (mobil öncelikli): haritadan veya GPS ile konum, kategori, fotoğraf, takip kodu sorgulama, bildirimlerim | Herkes (göndermek için hesap) |
| `/komuta` | **Komuta ve Kontrol Haritası**: canlı akış + filtreler, kümeli pinler, kör nokta ısı haritası ve altıgenleri, sahadaki ekipler, "Ekip Ata" paneli | Operatör, birim yöneticisi, analist, yönetici |
| `/saha` | **Saha Ekibi Görev Ekranı** (telefon): görevler, Google Haritalar yol tarifi, "Onarım Tamamlandı" fotoğrafı, vardiya durumu ve konum paylaşımı | Saha personeli |
| `/giris` | Giriş / vatandaş kaydı (demo hesap kısayollarıyla) | — |

Ekran görüntüleri: [`docs/ekran-goruntuleri/`](../docs/ekran-goruntuleri/)

## Kurulum

Backend'in `http://localhost:3000` adresinde çalıştığını varsayar (bkz. `backend/README.md`).

```bash
cp .env.example .env.local
```

```bash
npm install
```

```bash
npm run dev
```

Arayüz `http://localhost:3001` adresinde açılır. Tarayıcı yalnızca `/api/v1/*` adresini görür; Next.js bu istekleri `API_URL` adresindeki backend'e aktarır (`next.config.ts` → `rewrites`), bu yüzden CORS ayarı gerekmez.

| Komut | Açıklama |
|---|---|
| `npm run dev` | Geliştirme sunucusu (port 3001) |
| `npm run build` / `npm start` | Üretim derlemesi ve çalıştırma |
| `npm run lint` | ESLint (React 19 kuralları dahil) |
| `npm run typecheck` | TypeScript kontrolü |

## Google Maps anahtarı

Anahtar olmadan harita **"For development purposes only"** filigranıyla çalışır ve açılışta Google'ın bir uyarı penceresi çıkar. Geliştirme ve demo için yeterlidir. Gerçek kullanım için:

1. Google Cloud Console'da bir proje açın ve **Maps JavaScript API**'yi etkinleştirin.
2. **Kimlik Bilgileri → API anahtarı** oluşturun. Anahtarı **HTTP yönlendiren** (ör. `https://kentgoz.erzurum.bel.tr/*`) ve yalnızca Maps JavaScript API ile sınırlandırın.
3. **Map Management → Map ID** oluşturun (JavaScript · Vector). Advanced Marker ve açık/koyu tema bu kimlikle çalışır.
4. `.env.local` dosyasına yazın:

```
NEXT_PUBLIC_GOOGLE_MAPS_API_KEY=...
NEXT_PUBLIC_GOOGLE_MAPS_MAP_ID=...
```

`NEXT_PUBLIC_` önekli değişkenler tarayıcıya gönderilir. Bu Google Maps anahtarları için normaldir; güvenliği 2. adımdaki kısıtlamalar sağlar.

## Harita sembolojisi

| Görsel | Anlam |
|---|---|
| Mavi pin | **İlk kez** bildirilen açık iş |
| Mor pin + ↻ | **Tekrar eden** iş: aynı noktada daha önce çözülüp yeniden bildirildi (kronik nokta) |
| Yeşil pin + ✓ | **Çözülmüş** iş (son 14 gün) |
| Kırmızı halka + nabız | Aciliyet **Kritik** (P1) |
| Turuncu halka | Aciliyet **Yüksek** (P2) |
| Sayılı daire | Küme. Rengi kümedeki **en acil** işin rengidir (kritik iş varsa kırmızı) |
| Koyu kare + kamyon | Sahadaki ekip aracı (çerçeve: yeşil = müsait, turuncu = işte) |
| Sarı → kırmızı yüzey | Kör nokta ısı haritası (son 30 gün; gecikmiş, tekrarlayan ve yoğun bildirilen işler daha "sıcak") |
| Renkli altıgen | Kör nokta hücresi (H3 r9 ≈ 0,1 km²; kritik / yüksek / orta) |

Isı haritası Google'ın `visualization.HeatmapLayer`'ı yerine **deck.gl `HeatmapLayer`** ile, Google Maps'in WebGL bağlamında (`GoogleMapsOverlay`, interleaved) çizilir. Google eski katmanı kullanımdan kaldırdığı için önerilen geçiş yolu budur.

## Koordinat aktarımı

Her arıza panelinde ve saha görev kartında:

- Ondalık derece (`39.905800, 41.274500`), tek tıkla kopyalanır
- Derece-dakika-saniye (`39°54'20.9"N 41°16'28.2"E`), telsiz/telefonla aktarım için
- **Google Haritalar'da aç** ve **Yol tarifi** bağlantıları. API anahtarı gerektirmez, telefonda Google Maps uygulamasını açar.

Backend, ekibe giden atama bildiriminin metnine ve verisine de aynı koordinatları ve yol tarifi bağlantısını ekler.

## Saha öncelikli yönlendirme (maliyet azaltma)

1. Saha ekranı açık ve "Sahadayım" durumundaki personelin konumu dakikada bir (ya da 25 m'den fazla hareket edince) backend'e gönderilir.
2. Yeni bir sorun açıldığında, aynı birimin **3 km** içindeki sahadaki ekiplerine anında "Yakınınızda yeni iş" bildirimi düşer.
3. Komuta ekranındaki **Ekip Ata** paneli ekipleri şu skorla sıralar:
   `mesafe(km) + 1,5 × açık iş + (işteyse 1) + (sahada değilse 3)`
   Sahadaki ekip için mesafe anlık konumdan, diğerleri için şantiye/garajdan hesaplanır.
4. Her önerinin yanında **merkezden çıkışa göre tasarruf** (km · dakika · TL) gösterilir. Hız (25 km/sa), yol katsayısı (1,35) ve km maliyeti (15 TL) backend `.env` dosyasından ayarlanır ve gerçek belediye verisiyle güncellenmelidir.
5. İşe başlayan ekip otomatik olarak "işte", işi kapattığında başka işi yoksa "müsait" olur.

## Durum yönetimi ve dayanıklılık

- Her liste ve harita bileşeninde **yükleniyor iskeleti**, **boş durum** ve **hata + tekrar dene** durumu vardır.
- Harita bileşenleri `next/dynamic(..., { ssr: false })` ile yalnızca tarayıcıda yüklenir (`src/components/map/lazy.tsx`).
- Canlı akış 15 saniyede bir yenilenir; yeni gelen kayıtlar vurgulanır ve bildirim kutusu çıkar.
- Bildirim gönderiminde `Idempotency-Key` kullanılır; bağlantı kopup tekrar gönderilse de çift kayıt oluşmaz.
- Fotoğraflar yüklenmeden önce tarayıcıda küçültülür; sunucu ayrıca EXIF/konum bilgisini siler.
- Tema: açık/koyu, sistem tercihini izler; seçim `localStorage`'da tutulur ve sayfa boyanmadan önce uygulanır (yanıp sönme olmaz).

## Bilinen sınırlamalar

- Oturum anahtarı `sessionStorage`'da tutulur ve kısa ömürlüdür (backend `JWT_ACCESS_TTL`). Süresi dolunca giriş sayfasına yönlendirilir. httpOnly çerezle yenileme anahtarı güvenlik aşamasında eklenecek.
- Canlı akış periyodik sorgulamayla çalışır; WebSocket kanalı backend'deki alan olaylarına bağlanacak.
- Seed'deki ekip konumları 45 dakika sonra bayatlar. Sunum öncesi backend'de `npm run demo:field` çalıştırın.
