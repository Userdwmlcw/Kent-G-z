/**
 * Demo hesapları — backend seed'i ile aynı e-postalar (scripts/seed.py: saha<ekip sırası>.1@kentgoz.test).
 * Hem çevrimdışı demo modunda hem gerçek sunucuda geçerlidir. Şifre: KentGoz!2026
 */
export const DEMO_PASSWORD = "KentGoz!2026";

export interface FieldAccount {
  email: string;
  team: string;
  unit: string;
  emoji: string;
}

/** Her birimin saha ekibi (sıra backend seed_data.TEAMS ile aynı) */
export const FIELD_ACCOUNTS: FieldAccount[] = [
  { email: "saha5.1@kentgoz.test", team: "Su Arıza Ekibi", unit: "ESKİ · Su ve Kanalizasyon", emoji: "💧" },
  { email: "saha4.1@kentgoz.test", team: "Kanal Açma Ekibi", unit: "ESKİ · Su ve Kanalizasyon", emoji: "🕳️" },
  { email: "saha6.1@kentgoz.test", team: "Çöp Toplama — Merkez", unit: "Temizlik İşleri", emoji: "🗑️" },
  { email: "saha7.1@kentgoz.test", team: "Çöp Toplama — Palandöken", unit: "Temizlik İşleri", emoji: "🗑️" },
  { email: "saha8.1@kentgoz.test", team: "Moloz ve Konteyner Ekibi", unit: "Temizlik İşleri", emoji: "🚛" },
  { email: "saha1.1@kentgoz.test", team: "Asfalt Ekibi 1", unit: "Fen İşleri · Yol", emoji: "🚧" },
  { email: "saha2.1@kentgoz.test", team: "Asfalt Ekibi 2", unit: "Fen İşleri · Yol", emoji: "🚧" },
  { email: "saha3.1@kentgoz.test", team: "Kaldırım ve Parke Ekibi", unit: "Fen İşleri · Yol", emoji: "🧱" },
  { email: "saha9.1@kentgoz.test", team: "Aydınlatma Bakım Ekibi", unit: "Elektrik ve Aydınlatma", emoji: "💡" },
  { email: "saha10.1@kentgoz.test", team: "Sinyalizasyon Ekibi", unit: "Ulaşım", emoji: "🚦" },
  { email: "saha11.1@kentgoz.test", team: "Ağaç Bakım Ekibi", unit: "Park ve Bahçeler", emoji: "🌳" },
  { email: "saha12.1@kentgoz.test", team: "Karla Mücadele Ekibi 1", unit: "Karla Mücadele ve Afet", emoji: "❄️" },
  { email: "saha13.1@kentgoz.test", team: "Karla Mücadele Ekibi 2", unit: "Karla Mücadele ve Afet", emoji: "❄️" },
  { email: "saha14.1@kentgoz.test", team: "Tuzlama Ekibi", unit: "Karla Mücadele ve Afet", emoji: "🧂" },
  { email: "saha15.1@kentgoz.test", team: "İtfaiye Çatı ve Saçak Ekibi", unit: "İtfaiye", emoji: "🚒" },
];
