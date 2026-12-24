import { useColorScheme } from "react-native";

/**
 * Kurumsal tema: lacivert marka rengi, nötr gri yüzeyler, anlamlı durum renkleri.
 * Durum renkleri (kritik/yüksek/çözüldü/tekrarlayan) harita sembolojisiyle aynı anlamı taşır.
 */
const light = {
  bg: "#F3F5F9",
  surface: "#FFFFFF",
  surface2: "#F7F9FC",
  surface3: "#E8EDF4",
  border: "#DCE2EB",
  fg: "#0F1B2D",
  fg2: "#334155",
  muted: "#66748A",
  accent: "#1F4FD1",
  accentSoft: "#E4EBFC",
  brand: "#0B2A5B",
  brand2: "#123B7A",
  brandFg: "#FFFFFF",
  critical: "#C62828",
  high: "#D9600B",
  normal: "#1F4FD1",
  resolved: "#13803D",
  recurring: "#7A2DC7",
  warning: "#B45309",
};
const dark: typeof light = {
  bg: "#0A1120",
  surface: "#111B2E",
  surface2: "#0E1728",
  surface3: "#1B2740",
  border: "#24324D",
  fg: "#E8EDF5",
  fg2: "#C3CCDA",
  muted: "#8E9BB2",
  accent: "#5A86F2",
  accentSoft: "#1A2B52",
  brand: "#0B2A5B",
  brand2: "#123B7A",
  brandFg: "#FFFFFF",
  critical: "#EF5350",
  high: "#F27C2C",
  normal: "#5A86F2",
  resolved: "#2FAE5F",
  recurring: "#A66CF0",
  warning: "#E0A23B",
};
export type Palette = typeof light;

export function useTheme(): { c: Palette; dark: boolean } {
  const scheme = useColorScheme();
  return scheme === "dark" ? { c: dark, dark: true } : { c: light, dark: false };
}

/** Ölçü sistemi: köşe yuvarlaklığı ve boşluklar */
export const R = { sm: 6, md: 10, lg: 12 } as const;

/** Erzurum merkezi */
export const CITY = { latitude: 39.9055, longitude: 41.2715, latitudeDelta: 0.09, longitudeDelta: 0.09 };
