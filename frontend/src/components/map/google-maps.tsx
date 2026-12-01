"use client";

import { APIProvider, ColorScheme } from "@vis.gl/react-google-maps";
import type { ReactNode } from "react";
import { useTheme } from "../theme-toggle";

export const GOOGLE_MAPS_API_KEY = process.env.NEXT_PUBLIC_GOOGLE_MAPS_API_KEY ?? "";
/** Advanced Marker için Map ID — tanımlı değilse Google'ın test kimliği */
export const GOOGLE_MAP_ID = process.env.NEXT_PUBLIC_GOOGLE_MAPS_MAP_ID || "DEMO_MAP_ID";
export const HAS_MAPS_KEY = GOOGLE_MAPS_API_KEY.length > 0;

export function MapsProvider({ children }: { children: ReactNode }) {
  return (
    <APIProvider apiKey={GOOGLE_MAPS_API_KEY} language="tr" region="TR">
      {children}
    </APIProvider>
  );
}

/** Uygulama temasına göre Google Maps renk şeması (harita yeniden oluşturulurken uygulanır) */
export function useMapColorScheme(): ColorScheme {
  return useTheme() === "dark" ? ColorScheme.DARK : ColorScheme.LIGHT;
}

/** Anahtar yoksa haritanın üzerinde küçük bir bilgilendirme etiketi */
export function DevKeyBadge({ className = "" }: { className?: string }) {
  if (HAS_MAPS_KEY) return null;
  return (
    <div
      className={`pointer-events-none rounded-md bg-[color-mix(in_oklab,var(--warning)_92%,black)] px-2 py-1 text-[11px] font-medium text-white shadow ${className}`}
    >
      Geliştirme modu · Google Maps API anahtarı tanımlı değil
    </div>
  );
}
