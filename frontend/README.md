# KentGöz Arayüzü (frontend)

Next.js 16 (App Router) · React 19 · TypeScript (strict) · Tailwind CSS 4 · Google Maps (`@vis.gl/react-google-maps`) · deck.gl · TanStack Query

## Ekranlar

| Yol | Ekran | Kim |
|---|---|---|
| `/vatandas` | **Vatandaş Bildirim Portalı** (mobil öncelikli): haritadan veya GPS ile konum, kategori, fotoğraf, takip kodu sorgulama, bildirimlerim | Herkes (göndermek için hesap) |
| `/komuta` | **Komuta ve Kontrol Haritası**: canlı akış + filtreler (kış operasyonu, kamera/merkez kaynaklı dahil), kümeli pinler, kör nokta ısı haritası ve altıgenleri, sahadaki ekipler, kent kameraları, "Ekip Ata" paneli | Operatör, birim yöneticisi, analist, yönetici |
| `/kameralar` | **Kamera İzleme Merkezi**: kent kameraları duvarı, anlık gözlem kaydı (durum değişimi geçmişi), kameradan "Sorun raporla ve ekibe gönder" | Operatör, birim yöneticisi, yönetici (analist yalnızca izler) |
| `/saha` | **Saha Ekibi Görev Ekranı** (telefon): görevler, Google Haritalar yol tarifi, "Onarım Tamamlandı" fotoğrafı, vardiya durumu ve konum paylaşımı | Saha personeli |
| `/rapor` | **Kent Sağlığı Raporu** (Recharts): sağlık skoru ve KPI'lar, haftalık eğilim, yağış–arıza ilişkisi, kestirimci bakım listesi, mahalle yoğunluğu, ekip müdahale süreleri ve SLA uyumu, mahalle karnesi; yazdır/PDF | Analist, operatör, birim yöneticisi, yönetici |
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
- Harita bileşenleri `next/dynamic(..., { ssr: false })` ile yalnızca tarayıcıda yüklenir (`src/components/map/lazy.tsx`).
- Canlı akış 15 saniyede bir yenilenir; yeni gelen kayıtlar vurgulanır ve bildirim kutusu çıkar.
- Bildirim gönderiminde `Idempotency-Key` kullanılır; bağlantı kopup tekrar gönderilse de çift kayıt oluşmaz.
- Fotoğraflar yüklenmeden önce tarayıcıda küçültülür; sunucu ayrıca EXIF/konum bilgisini siler.
- Tema: açık/koyu, sistem tercihini izler; seçim `localStorage`'da tutulur ve sayfa boyanmadan önce uygulanır (yanıp sönme olmaz).

## Bilinen sınırlamalar

- Oturum anahtarı `sessionStorage`'da tutulur ve kısa ömürlüdür (backend `JWT_ACCESS_TTL`). Süresi dolunca giriş sayfasına yönlendirilir. httpOnly çerezle yenileme anahtarı güvenlik aşamasında eklenecek.
- Canlı akış periyodik sorgulamayla çalışır; WebSocket kanalı backend'deki alan olaylarına bağlanacak.
- Seed'deki ekip konumları 45 dakika, drone telemetrisi 10 dakika sonra bayatlar. Sunum öncesi backend'de `npm run demo:field` çalıştırın.
- Sensör ve drone donanımı yoktur; veriler `npm run sim:sensors` ve `npm run sim:drone` ile üretilir. Drone görüntüleri sentetiktir ve üzerinde "SİMÜLASYON" yazar.
