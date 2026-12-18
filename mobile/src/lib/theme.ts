import { useColorScheme } from "react-native";

const light = {
  bg: "#f1f5f9",
  surface: "#ffffff",
  surface2: "#f8fafc",
  surface3: "#e2e8f0",
  border: "#e2e8f0",
  fg: "#0f172a",
  fg2: "#334155",
  muted: "#64748b",
  accent: "#2563eb",
  accentSoft: "#dbeafe",
  critical: "#dc2626",
  high: "#ea580c",
  normal: "#2563eb",
  resolved: "#16a34a",
  recurring: "#9333ea",
  warning: "#d97706",
};
const dark: typeof light = {
  bg: "#020617",
  surface: "#0f172a",
  surface2: "#111c33",
  surface3: "#1e293b",
  border: "#1e293b",
  fg: "#f1f5f9",
  fg2: "#cbd5e1",
  muted: "#94a3b8",
  accent: "#3b82f6",
  accentSoft: "#1e3a8a",
  critical: "#ef4444",
  high: "#f97316",
  normal: "#3b82f6",
  resolved: "#22c55e",
  recurring: "#a855f7",
  warning: "#f59e0b",
};
export type Palette = typeof light;

export function useTheme(): { c: Palette; dark: boolean } {
  const scheme = useColorScheme();
  return scheme === "dark" ? { c: dark, dark: true } : { c: light, dark: false };
}

/** Erzurum merkezi */
export const CITY = { latitude: 39.9055, longitude: 41.2715, latitudeDelta: 0.09, longitudeDelta: 0.09 };
