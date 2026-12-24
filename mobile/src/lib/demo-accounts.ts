/**
 * Demo hesapları — backend seed'i ile aynı e-postalar (scripts/seed.py: saha<ekip sırası>.1@kentgoz.test).
 * Hem çevrimdışı demo modunda hem gerçek sunucuda geçerlidir. Şifre: KentGoz!2026
 */
export const DEMO_PASSWORD = "KentGoz!2026";

export interface FieldAccount {
  email: string;
  team: string;
  unit: string;
  /** Arayüzdeki ikon türü (components/icons.tsx → FIELD_ICON) */
  kind: "water" | "sewer" | "waste" | "truck" | "road" | "sidewalk" | "light" | "signal" | "tree" | "snow" | "salt" | "fire";
}

/** Her birimin saha ekibi (sıra backend seed_data.TEAMS ile aynı) */
export const FIELD_ACCOUNTS: FieldAccount[] = [
  { email: "saha5.1@kentgoz.test", team: "Su Arıza Ekibi", unit: "ESKİ · Su ve Kanalizasyon", kind: "water" },
  { email: "saha4.1@kentgoz.test", team: "Kanal Açma Ekibi", unit: "ESKİ · Su ve Kanalizasyon", kind: "sewer" },
  { email: "saha6.1@kentgoz.test", team: "Çöp Toplama — Merkez", unit: "Temizlik İşleri", kind: "waste" },
  { email: "saha7.1@kentgoz.test", team: "Çöp Toplama — Palandöken", unit: "Temizlik İşleri", kind: "waste" },
  { email: "saha8.1@kentgoz.test", team: "Moloz ve Konteyner Ekibi", unit: "Temizlik İşleri", kind: "truck" },
  { email: "saha1.1@kentgoz.test", team: "Asfalt Ekibi 1", unit: "Fen İşleri · Yol", kind: "road" },
  { email: "saha2.1@kentgoz.test", team: "Asfalt Ekibi 2", unit: "Fen İşleri · Yol", kind: "road" },
  { email: "saha3.1@kentgoz.test", team: "Kaldırım ve Parke Ekibi", unit: "Fen İşleri · Yol", kind: "sidewalk" },
  { email: "saha9.1@kentgoz.test", team: "Aydınlatma Bakım Ekibi", unit: "Elektrik ve Aydınlatma", kind: "light" },
  { email: "saha10.1@kentgoz.test", team: "Sinyalizasyon Ekibi", unit: "Ulaşım", kind: "signal" },
  { email: "saha11.1@kentgoz.test", team: "Ağaç Bakım Ekibi", unit: "Park ve Bahçeler", kind: "tree" },
  { email: "saha12.1@kentgoz.test", team: "Karla Mücadele Ekibi 1", unit: "Karla Mücadele ve Afet", kind: "snow" },
  { email: "saha13.1@kentgoz.test", team: "Karla Mücadele Ekibi 2", unit: "Karla Mücadele ve Afet", kind: "snow" },
  { email: "saha14.1@kentgoz.test", team: "Tuzlama Ekibi", unit: "Karla Mücadele ve Afet", kind: "salt" },
  { email: "saha15.1@kentgoz.test", team: "İtfaiye Çatı ve Saçak Ekibi", unit: "İtfaiye", kind: "fire" },
];
