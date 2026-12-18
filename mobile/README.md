# KentGöz Mobil (React Native · Expo)

Telefonda çalışan KentGöz uygulaması. Aynı FastAPI backend'ine bağlanır; rolünüze göre ekranlar açılır:

| Rol | Sekmeler |
|---|---|
| **Vatandaş** | **Bildir** (GPS/harita konumu, kategori, kamera ile fotoğraf, akıllı ön değerlendirme, kış ulaşım etkisi) · **Takip** (takip kodu zaman çizelgesi) · **Bildirimlerim** · Hesap |
| **Saha ekibi** | **Görevler** (vardiya: Sahadayım/Vardiya dışı, öncelik sırası) · **Harita** · görev ayrıntısı: yol tarifi (telefonun navigasyonu), işe başla, **fotoğraflı onarım kapanışı**, kış müdahaleleri · konum paylaşımı (sahadayken dakikada bir) |
| **Merkez (operatör, birim yöneticisi, analist)** | **İşler** (canlı akış, acil/atanmamış filtreleri) · **Harita** · iş ayrıntısı: **önerilen ekibe tek dokunuşla atama** · **Atık** (konteyner doluluk haritası, ekip gönder, kirlilik noktaları) · **Drone** (hava görüntülü tespitleri onayla → önerilen ekibe gider) |

Teknoloji: Expo SDK 58, React Native 0.88, Expo Router, TanStack Query, react-native-maps (Android'de Google Maps, iOS'ta Apple Haritalar), expo-location, expo-image-picker, expo-secure-store.

Güvenlik: kısa ömürlü erişim anahtarı bellekte, yenileme anahtarı telefonun güvenli deposunda (iOS Keychain / Android Keystore). Süresi dolunca sessizce yenilenir; tekrar kullanılan anahtar sunucuda tüm oturum zincirini iptal eder.

---

## Telefonda çalıştırma — adım adım

Sunum için en kolay yol **Expo Go**: uygulamayı derlemeye, Android Studio veya Xcode kurmaya gerek yok.

### 1. Bilgisayara kurulacaklar (bir kez)

1. **Git** — https://git-scm.com (Windows'ta varsayılan seçeneklerle kurun)
2. **Node.js 22 LTS** — https://nodejs.org
3. **Backend için** şunlardan biri:
   - **Docker Desktop** (önerilen) — https://www.docker.com/products/docker-desktop
   - veya Python 3.13 + [uv](https://docs.astral.sh/uv/) + PostgreSQL 16 + PostGIS (ayrıntı: `backend/README.md`)

### 2. Telefona kurulacak

- **Expo Go** — Google Play veya App Store'da "Expo Go" aratıp kurun.

### 3. Projeyi indirin

```bash
git clone https://github.com/Userdwmlcw/kent-g-z.git
```

```bash
cd kent-g-z
```

### 4. Backend'i başlatın (Docker ile)

```bash
docker compose up -d --build
```

```bash
docker compose run --rm seed
```

Docker yerine elle çalıştırıyorsanız backend'i telefonun erişebileceği şekilde başlatın (`--host 0.0.0.0` önemli):

```bash
cd backend && uv run uvicorn app.server:app --host 0.0.0.0 --port 8000
```

### 5. Mobil uygulamayı başlatın

```bash
cd mobile
```

```bash
npm install
```

```bash
npx expo start
```

Terminalde bir **QR kod** çıkar.

- **Android:** Expo Go'yu açın → "Scan QR code" → QR'ı okutun.
- **iPhone:** Kamera uygulamasıyla QR'ı okutun → "Expo Go'da aç".

### 6. Giriş ekranı

- **Sunucu** alanı otomatik dolar (bilgisayarınızın adresi, port 8000). "Bağlantıyı dene" → **✓ Bağlandı** görünmeli.
- **Demo hesaplar** bölümünden rol seçip tek dokunuşla girin (şifre `KentGoz!2026`).

---

## Sorun giderme

| Belirti | Çözüm |
|---|---|
| QR okutunca uygulama açılmıyor / zaman aşımı | Telefon ile bilgisayar **aynı Wi-Fi** ağında olmalı. Okul/kurum ağı cihazlar arası bağlantıyı engelliyorsa telefondan **hotspot** açıp bilgisayarı ona bağlayın veya `npx expo start --tunnel` kullanın. |
| "Sunucuya ulaşılamadı" | Sunucu adresini kontrol edin (Windows'ta `ipconfig` → IPv4 adresi, ör. `http://192.168.1.42:8000`). Windows Güvenlik Duvarı ilk açılışta soru sorarsa **Özel ağlar** için izin verin. Bilgisayarın tarayıcısında `http://localhost:8000/health` açılıyor mu bakın. |
| `--tunnel` kullanıyorum, API'ye bağlanamıyor | Tünel yalnızca uygulama kodunu taşır; API için de telefonun erişebileceği bir adres gerekir (aynı ağ veya internete açık sunucu). |
| Harita boş görünüyor | Telefonda internet olmalı (harita karoları internetten gelir). |
| Konum alınamıyor | Telefonda konum servisini açın ve Expo Go'ya konum izni verin; ya da haritaya dokunarak konum seçin. |
| Saha ekranında görev yok | `saha6.1@kentgoz.test` hesabını kullanın (Çöp Toplama ekibinin açık işleri var). Seed'den sonra ekip konumları eskir; sunum öncesi `cd backend && uv run python -m scripts.refresh_field` (Docker'da: `docker compose run --rm seed python -m scripts.refresh_field`). |

## Kurulabilir uygulama (APK) — isteğe bağlı

Expo Go yerine telefona kalıcı kurulan bir uygulama isterseniz Expo'nun bulut derleme servisi kullanılır (ücretsiz hesap gerekir):

```bash
npx eas-cli@latest build --platform android --profile preview
```

Derleme bitince verilen bağlantıdan APK indirilip telefona kurulur. Bu durumda Android'de Google Maps için bir API anahtarı tanımlanmalıdır (`app.json` → `android.config.googleMaps.apiKey`).

## Geliştirici komutları

| Komut | Açıklama |
|---|---|
| `npx expo start` | Geliştirme sunucusu + QR |
| `npm run typecheck` | TypeScript (strict) |
| `npm run lint` | ESLint (Expo yapılandırması) |
| `npm run export:android` | Android paketini derleyip doğrular |
