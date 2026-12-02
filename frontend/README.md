# KentGöz Arayüzü (frontend)

React 19 · Vite · TypeScript (strict) · Tailwind CSS 4 · React Router 7 · TanStack Query · **Leaflet** (react-leaflet, leaflet.markercluster, leaflet.heat) · Recharts

FastAPI backend'in REST API'siyle haberleşen, ayrı derlenip statik olarak sunulan tek sayfalık uygulama (SPA).

## Ekranlar

| Yol | Ekran | Kim |
|---|---|---|
| `/vatandas` | **Vatandaş Bildirim Portalı** (mobil öncelikli): haritadan veya GPS ile konum, kategori, fotoğraf, akıllı ön değerlendirme, takip kodu, bildirimlerim | Herkes (göndermek için hesap) |
| `/komuta` | **Komuta ve Kontrol Haritası**: canlı akış + filtreler, kümeli pinler, ısı haritası, kör nokta altıgenleri (Gi\*), sahadaki ekipler, kent kameraları, "Ekip Ata" paneli | Operatör, birim yöneticisi, analist, yönetici |
| `/atik` | **Akıllı Atık Yönetimi**: doluluk haritası, KPI'lar, 72 saatlik grafik, otomatik/önleyici toplama, yol kenarı kirlilik noktaları | Personel |
| `/drone` | **Drone Gözetim Merkezi**: filo, uçuş rotaları, tespit onay kuyruğu (önerilen ekip seçili), görev planlama | Personel |
| `/kameralar` | **Kamera İzleme Merkezi**: kamera duvarı, gözlem kaydı, kameradan "Sorun raporla ve ekibe gönder" | Operatör, birim yöneticisi, yönetici (analist izler) |
| `/saha` | **Saha Ekibi Görev Ekranı** (telefon): görevler, yol tarifi, fotoğraflı kapanış, vardiya ve konum paylaşımı | Saha personeli |
| `/rapor` | **Kent Sağlığı Raporu**: sağlık skoru, eğilim, yağış–arıza ilişkisi, kestirimci bakım, mahalle karnesi; yazdır/PDF | Analist, operatör, birim yöneticisi, yönetici |
| `/giris` | Giriş / vatandaş kaydı (demo hesap kısayollarıyla) | — |

## Kurulum

Backend'in `http://localhost:8000` adresinde çalıştığını varsayar (bkz. `backend/README.md`).

```bash
cp .env.example .env.local
```

```bash
npm install
```

```bash
npm run dev
```

Arayüz `http://localhost:5173` adresinde açılır. Tarayıcı yalnızca `/api/v1/*` adresini görür; Vite geliştirme sunucusu (üretimde Nginx) bu istekleri backend'e aktarır. Aynı köken sayesinde CORS gerekmez ve yenileme anahtarı çerezi `SameSite=Strict` ile çalışır.

| Komut | Açıklama |
|---|---|
| `npm run dev` | Geliştirme sunucusu (port 5173, `/api` → `API_URL`) |
| `npm run build` | Tip kontrolü + üretim derlemesi (`dist/`) |
| `npm run preview` | Derlenen paketi yerelde sunar |
| `npm run lint` | ESLint (React 19 hooks kuralları dahil) |

Üretimde `frontend/Dockerfile` paketi Nginx ile sunar; `nginx.conf` SPA yönlendirmesini, API ve canlı akış (SSE, tamponsuz) vekilini ve güvenlik başlıklarını (CSP dahil) içerir.

## Harita altlığı

Harita **Leaflet** ile çizilir; zemin karoları OpenStreetMap verisinden **CARTO** (açık tema "Voyager", koyu tema "Dark Matter"). API anahtarı gerekmez. CARTO'nun ücretsiz karoları demo ve düşük trafik içindir; canlı kullanımda kendi karo sunucunuzu veya ticari bir sağlayıcıyı tanımlayın:

```
VITE_MAP_TILE_URL_LIGHT=https://.../{z}/{x}/{y}.png
VITE_MAP_TILE_URL_DARK=https://.../{z}/{x}/{y}.png
```

İşaretçiler React bileşeni olarak yazılır ve `divIcon` ile HTML'e çevrilir; harita bileşenleri ayrı paket parçalarına bölünür ve gerektiğinde yüklenir (`src/components/map/lazy.tsx`).

## Oturum ve canlı akış

- Erişim anahtarı (15 dk) `sessionStorage`'da, yenileme anahtarı **httpOnly çerezde** durur. Anahtarın süresi dolunca istemci sessizce `/auth/refresh` çağırır ve isteği tekrarlar; aynı anda gelen 401'ler tek bir yenilemeyi paylaşır. Yeni sekmede oturum çerezden geri yüklenir.
- `LiveEvents` bileşeni `/api/v1/events/stream` (Server-Sent Events) akışına bağlanır: yeni bildirim, durum değişikliği, konteyner, drone telemetrisi ve tespit olaylarında ilgili sorgular anında yenilenir.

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

Isı haritası `leaflet.heat` ile, kümeler `leaflet.markercluster` ile, kör nokta altıgenleri Leaflet `GeoJSON` katmanıyla çizilir. Altıgenin üzerine gelindiğinde yoğunluk skoru ve **Getis-Ord Gi\*** z-değeri görünür; kör nokta listesinde istatistiksel olarak anlamlı hücreler "Anlamlı sıcak nokta · %95" rozetiyle işaretlenir.

## Koordinat aktarımı

Her arıza panelinde ve saha görev kartında:

- Ondalık derece (`39.905800, 41.274500`), tek tıkla kopyalanır
- Derece-dakika-saniye (`39°54'20.9"N 41°16'28.2"E`), telsiz/telefonla aktarım için
- **Google Haritalar** ve **Yol tarifi** bağlantıları (telefonda navigasyon uygulamasını açar; anahtar gerektirmez)

Backend, ekibe giden atama bildiriminin metnine ve verisine de aynı koordinatları ve yol tarifi bağlantısını ekler.

## Akıllı sınıflandırma ve mükerrer tespiti

- Vatandaş açıklama yazdıkça (600 ms gecikmeyle) **Akıllı ön değerlendirme** kutusu 1–10 aciliyeti, gerekçeleri ("+3 Yaralanma", "+2 Okul çevresi"), varsa daha uygun kategoriyi ("Değiştir"), metinden algılanan ulaşım etkisini ve yakındaki olası mükerrer kayıtları gösterir.
- Komuta panelinde **Akıllı değerlendirme** bölümü kaydın aciliyetini, tüm bildirimlerden toplanan gerekçeleri ve mükerrer şüphelilerini (benzerlik yüzdesi ve nedenleriyle) listeler; operatör "Bu kayıtla birleştir → Onayla" ile kaydı ana kayda taşır.
- Akışta aciliyeti 7 ve üstü olan kayıtlarda "✦ 8/10" rozeti görünür; aynı öncelik sınıfındaki kayıtlar aciliyete göre sıralanır.

## Kent Sağlığı Raporu

- Grafikler Recharts ile çizilir. Renkler, doğrulanmış kategorik paletten sabit sırayla gelir (mavi, turuncu, camgöbeği). Palet açık ve koyu temada renk körlüğü ayrımı ve normal görüş testlerinden geçer.
- Çift eksen kullanılmaz: yağış ile arıza sayısı aynı zaman ekseninde iki ayrı grafiktir; süre ile yüzde ayrı grafiklerdedir.
- Her grafikte ipucu (tooltip) ve lejant vardır; çok serili çizgilerde serinin sonunda doğrudan etiket bulunur. Her grafiğin **Tablo** görünümü vardır (renk ayrımı yapamayan okuyucular ve yazdırma için).
- Durum renkleri (İyi / Orta / Zayıf / Kritik, risk seviyeleri) yalnızca durum için kullanılır ve her zaman ikon ve etiketle birlikte gösterilir.
- Dönem 30 / 90 / 180 gün seçilebilir; "Yazdır / PDF" yazdırma görünümüne uygun çıktı verir.

## Kış operasyonu (kar, buzlanma, çatı buzu)

- Kategoriler: **Yoğun kar birikimi**, **Kar nedeniyle kapanan yol**, **Buzlanma (tuzlama gerekli)**, **Çatıda kar / buz kütlesi**, **Tehlikeli saçak buzu**. Çatı ve saçak işleri İtfaiye'ye, diğerleri Karla Mücadele birimine (küreme ve tuzlama ekipleri) gider.
- Vatandaş ve kamera personeli **ulaşıma etkisini** seçer: yavaşladı / yaya zor / araç zor / kapandı. Bu seçim öncelik puanına 3–10 puan ekler; aynı noktadaki bildirimler birleşirken en ağır etki geçerli olur.
- Saha ekibi kış işini kapatırken **yapılan müdahaleyi işaretlemek zorundadır**: kar küreme, tuzlama, kum/mıcır serpme, kar taşıma, saçak buzu kırma, çatıdan kar indirme, güvenlik şeridi.
- Komuta ekranındaki **Kış operasyonu** filtresi yalnızca bu işleri gösterir; listede ve panelde ulaşım etkisi rozeti vardır.

## Kamera İzleme Merkezi

- Kent kameraları bir duvarda izlenir. Her kamerada son gözlem, ne zaman yapıldığı ve görüş alanındaki (300 m) açık iş sayısı görünür.
- Personel tek dokunuşla **anlık gözlem** kaydeder (normal, hafif kar, yoğun kar, buzlanma, çatı buzu, su birikintisi, trafik, kaza). Böylece her kameranın durum değişimi zaman içinde izlenir.
- **Sorun raporla ve ekibe gönder**: kategori kameranın durumuna göre önerilir, konum kamera noktasıdır (haritada düzeltilebilir), kameranın o anki karesi kanıt olarak eklenir. Kayıt vatandaş bildirimiyle aynı algoritmadan geçer: aynı noktada açık kayıt varsa ona eklenir. Seçilen saha ekibine koordinatlı iş emri anında gider.
- Yayın türleri: HLS (`hls.js`), MJPEG, periyodik anlık görüntü ve **SIMULATED**. Demo kameralar simülasyondur; tarayıcı, kameranın senaryosuna göre (kar, buzlanma, çatı buzu, trafik) canlı bir sahne çizer ve ekranda "SİMÜLASYON" yazar. Gerçek kurulumda `cameras.stream_type` ve `stream_url` belediyenin kamera sunucusuna yönlendirilir. Tarayıcıdan kare alabilmek için sunucu CORS'a izin vermelidir; izin vermiyorsa rapor karesiz gönderilir.
- Komuta haritasındaki **Kent kameraları** katmanında kameralar son gözlem rengiyle görünür. Tıklanan kamera Kamera İzleme ekranında açılır.

## Akıllı atık yönetimi (`/atik`)

- Üstte KPI'lar: dolu, dolmak üzere (3 saat içinde dolacaklar), açık toplama görevi, medyan müdahale süresi, sensör sorunları, açık yol kenarı kirlilik bildirimi.
- Haritada her konteyner doluluk çubuğuyla çizilir: **kırmızı** dolu, **turuncu** dolmak üzere, **yeşil** normal, **gri** sensör çevrimdışı; mavi nokta aktif toplama görevi demektir. Kesikli halkalar çöp kirliliği noktalarıdır (turuncu: konteyner çevresi, mor: konteyner olmayan yer).
- Liste "Dikkat / Sensör / Tümü" filtreleriyle doluluğa göre sıralanır. **Kirlilik noktaları** sekmesi her nokta için öneri gösterir.
- Konteyner paneli: doluluk göstergesi, dolma hızı, tahmini dolma, pil, sıcaklık, 72 saatlik doluluk grafiği (dolu eşiği çizgili), aktif görev ve ekibi, 60 m içindeki kirlilik bildirimleri, **Şimdi ekip gönder**.

## Drone gözetimi (`/drone`)

- Harita: dronların anlık konumu ve yönü, aktif uçuş rotası, tespitler (kare içindeki sayı model güveni).
- Sağda **tespit kuyruğu** (İnceleme / Onaylanan / Elenen). Tespit açılınca hava görüntüsü, tür, güven, irtifa ve **sistemin önerdiği ekip seçili** ekip listesi gelir. **Onayla ve gönder** kaydı açıp ekibe iletir, **Yanlış alarm** kuyruktan düşürür.
- Filo listesi (durum, pil, son telemetri) ve hazır rotalardan **uçuş görevi planlama**.

## Saha öncelikli yönlendirme

1. Saha ekranı açık ve "Sahadayım" durumundaki personelin konumu dakikada bir (ya da 25 m'den fazla hareket edince) backend'e gönderilir.
2. Yeni bir sorun açıldığında, aynı birimin **3 km** içindeki sahadaki ekiplerine anında "Yakınınızda yeni iş" bildirimi düşer.
3. Komuta ekranındaki **Ekip Ata** paneli ve kamera raporundaki ekip listesi ekipleri şu skorla sıralar:
   `mesafe(km) + 1,5 × açık iş + (işteyse 1) + (sahada değilse 3)`
   Sahadaki ekip için mesafe anlık konumdan, diğerleri için şantiye/garajdan hesaplanır. Kartta mesafe ve tahmini varış süresi gösterilir.
4. İşe başlayan ekip otomatik olarak "işte", işi kapattığında başka işi yoksa "müsait" olur.

## Durum yönetimi ve dayanıklılık

- Her liste ve harita bileşeninde **yükleniyor iskeleti**, **boş durum** ve **hata + tekrar dene** durumu vardır.
- Harita bileşenleri `React.lazy` ile ayrı parçalara bölünür, yüklenirken iskelet gösterilir (`src/components/map/lazy.tsx`).
- Yeni kayıtlar SSE ile anında gelir (bağlantı yoksa 15 saniyelik yoklama devam eder); yeni gelen kayıtlar vurgulanır ve bildirim kutusu çıkar.
- Bildirim gönderiminde `Idempotency-Key` kullanılır; bağlantı kopup tekrar gönderilse de çift kayıt oluşmaz.
- Fotoğraflar yüklenmeden önce tarayıcıda küçültülür; sunucu ayrıca EXIF/konum bilgisini siler.
- Tema: açık/koyu, sistem tercihini izler; seçim `localStorage`'da tutulur ve sayfa boyanmadan önce uygulanır (yanıp sönme olmaz). Harita karoları da temaya göre değişir.
