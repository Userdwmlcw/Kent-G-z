# KentGöz Mobil (React Native · Expo)

Telefonda çalışan KentGöz uygulaması. Rolünüze göre ekranlar açılır:

| Rol | Sekmeler |
|---|---|
| **Vatandaş** | **Bildir** (GPS/harita konumu, kategori, kamera ile fotoğraf, akıllı ön değerlendirme, kış ulaşım etkisi) · **Takip** (takip kodu zaman çizelgesi) · **Bildirimlerim** · Hesap |
| **Saha ekibi** | **Görevler** (vardiya: Sahadayım/Vardiya dışı, öncelik sırası) · **Harita** · görev ayrıntısı: yol tarifi (telefonun navigasyonu), işe başla, **fotoğraflı onarım kapanışı**, kış müdahaleleri · konum paylaşımı (sahadayken dakikada bir) |
| **Merkez (operatör, birim yöneticisi, analist)** | **İşler** (canlı akış, acil/atanmamış filtreleri) · **Harita** · iş ayrıntısı: **önerilen ekibe tek dokunuşla atama** · **Atık** (konteyner doluluk haritası, ekip gönder, kirlilik noktaları) · **Drone** (hava görüntülü tespitleri onayla → önerilen ekibe gider) |

## İki çalışma modu

| Mod | Ne zaman | Gereken |
|---|---|---|
| **📱 Çevrimdışı demo** (varsayılan) | Sunum, hızlı deneme | Yalnızca telefon. Harita karoları için internet. |
| **🖥️ Sunucuya bağlan** | Gerçek backend ile tam sistem | Backend'in çalıştığı bilgisayar ile aynı ağ |

**Çevrimdışı demo**, gerçek backend'in Erzurum pilot verisinden alınmış bir anlık görüntüyle telefonun içinde çalışır (`src/lib/demo/`). İş kuralları backend ile aynıdır:

- **Kümeleme:** aynı kategoride, kategori yarıçapı (ör. 50 m) içindeki ikinci bildirim mevcut kayda eklenir.
- **Akıllı ön değerlendirme:** backend sözlüğünün birebir kopyası (`lexicon.json`). Aciliyet puanı, sinyaller ve kategori önerisi aynı şekilde hesaplanır.
- **Ekip önerisi:** skor = yol km + 1,5 × açık iş + (başka işteyse 1) + (sahada değilse 3).
- **Saha akışı:** atanan iş saha ekibinin listesine düşer. "İşe başla" ve fotoğraflı kapatma sonrasında vatandaşa bildirim gider.
- **Atık sensörleri:** doluluk zamanla artar (demo 20 kat hızlı). Eşik aşılınca toplama görevi otomatik açılır ve en uygun ekibe atanır.
- **Drone:** onaylanan tespit iş kaydına dönüşür ve önerilen ekibe gider.

Tarihler açılışta "şimdi"ye kaydırılır. Veriler bellekte tutulur: uygulama yeniden açılınca ya da **Hesap → Demo verisini başa al** ile başlangıç durumuna döner.

Harita, Leaflet ve OpenStreetMap/CARTO altlığıyla çalışır (WebView). Google Maps API anahtarı gerekmez ve iOS ile Android'de aynı görünür.

---

## A) Hazır APK ile (en kolay — kurulum yok)

1. Deponun **Releases** sayfasından `KentGoz-<sürüm>.apk` dosyasını telefona indirin.
2. Dosyayı açın. Android "bilinmeyen kaynak" uyarısı verirse **Ayarlar → Bu kaynaktan izin ver** deyin.
3. Uygulama açılınca **Çevrimdışı demo** seçili gelir. Demo hesaplardan birine dokunun (şifre `KentGoz!2026`).

Sunum için önerilen akış:

1. **Vatandaş** ile bir sorun bildirin. Açıklamaya "okul önü, çocuk düştü" gibi bir ifade yazın; akıllı değerlendirme puanı yükselir.
2. Hesap → Çıkış, ardından **Merkez operatörü** ile girin. Yeni iş listenin başında görünür. İşi açın ve **önerilen ekibe gönderin**.
3. **Saha ekibi** (`saha6.1`) ile girin: **İşe başla** → not ve fotoğrafla **İşi kapat**.
4. Tekrar **Vatandaş** ile girin: Hesap sekmesinde "Bildirdiğiniz sorun çözüldü" bildirimi görünür. Takip kodunu sorgulayın.

## B) Geliştirme modunda Expo Go ile

### 1. Bilgisayara kurulacaklar (bir kez)

1. **Git** — https://git-scm.com
2. **Node.js 22 LTS** — https://nodejs.org
3. *(Yalnızca "Sunucuya bağlan" modu için)* **Docker Desktop** — https://www.docker.com/products/docker-desktop

### 2. Telefona kurulacak

- **Expo Go** — Google Play veya App Store'da "Expo Go" aratıp kurun.

### 3. Çalıştırın

```bash
git clone https://github.com/Userdwmlcw/kent-g-z.git
```

```bash
cd kent-g-z/mobile
```

```bash
npm install
```

```bash
npx expo start
```

Terminalde çıkan **QR kodu** okutun. Android'de Expo Go → "Scan QR code"; iPhone'da Kamera uygulaması → "Expo Go'da aç".

### 4. *(İsteğe bağlı)* Gerçek backend ile

Proje kökünde:

```bash
docker compose up -d --build
```

```bash
docker compose run --rm seed
```

Uygulamada **🖥️ Sunucuya bağlan** seçin. Adres otomatik dolar (`http://<bilgisayar-IP>:8000`); **Bağlantıyı dene** → **✓ Bağlandı** görünmeli.

Docker yerine elle çalıştırıyorsanız backend'i `--host 0.0.0.0` ile başlatın:

```bash
cd backend && uv run uvicorn app.server:app --host 0.0.0.0 --port 8000
```

---

## APK'yı kendiniz derlemek

Gerekenler: JDK 17+ ve Android SDK (platform 37, build-tools 37.0.0, NDK 27.1.12297006). Android Studio kuruluysa bunlar hazırdır.

```bash
npm run build:apk
```

Çıktı `android/app/build/outputs/apk/release/app-release.apk` dosyasına yazılır. `android/` klasörü `expo prebuild` ile üretilir ve depoya eklenmez.

Bulutta derlemek isterseniz (ücretsiz Expo hesabı gerekir):

```bash
npx eas-cli@latest build --platform android --profile preview
```

## Sorun giderme

| Belirti | Çözüm |
|---|---|
| Harita gri, işaretler görünüyor | Telefonda internet yok. Harita karoları internetten gelir; uygulamanın geri kalanı çevrimdışı çalışır. |
| APK kurulmuyor | Ayarlar → Güvenlik → "Bilinmeyen uygulamaları yükle" izni. Eski bir sürüm kuruluysa önce kaldırın. |
| QR okutunca açılmıyor | Telefon ile bilgisayar **aynı Wi-Fi** ağında olmalı. Olmuyorsa `npx expo start --tunnel` kullanın. |
| "Sunucuya ulaşılamadı" | Yalnızca sunucu modunda görülür. Adresi kontrol edin (Windows'ta `ipconfig` → IPv4). Güvenlik Duvarı sorarsa **Özel ağlar** için izin verin. Ya da **Çevrimdışı demo** moduna geçin. |
| Konum alınamıyor | Konum servisini açıp izin verin ya da haritaya dokunarak konum seçin. Kent dışındaysanız saha ekibinin konumu demo için Erzurum'da tutulur. |

## Geliştirici komutları

| Komut | Açıklama |
|---|---|
| `npx expo start` | Geliştirme sunucusu + QR |
| `npm run typecheck` | TypeScript (strict) |
| `npm run lint` | ESLint (Expo yapılandırması) |
| `npm run test:demo` | Çevrimdışı demo sunucusunun uçtan uca senaryo testi (30 adım) |
| `npm run export:android` | JS paketini derleyip doğrular |
| `npm run build:apk` | Yerel release APK |
| `npm run embed:leaflet` | Leaflet'i uygulamaya yeniden gömer (sürüm değişince) |

Demo verisini güncellemek için backend çalışırken `backend/scripts/export_mobile_demo.py` çalıştırın. Betik, veriyi `src/lib/demo/fixture.json` dosyasına yeniden yazar.
