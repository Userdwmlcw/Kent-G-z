"use client";

/**
 * Harita bileşenleri yalnızca tarayıcıda çalışır (window/google nesneleri, WebGL).
 * Bu yüzden `next/dynamic` ile `ssr: false` olarak yüklenir; yüklenirken iskelet gösterilir.
 */
import dynamic from "next/dynamic";
import { MapSkeleton } from "../ui/skeleton";

export const CommandMap = dynamic(() => import("./command-map"), {
  ssr: false,
  loading: () => <MapSkeleton label="Komuta haritası yükleniyor…" />,
});

export const LocationPickerMap = dynamic(() => import("./location-picker-map"), {
  ssr: false,
  loading: () => <MapSkeleton label="Harita yükleniyor…" />,
});

export const TaskMap = dynamic(() => import("./task-map"), {
  ssr: false,
  loading: () => <MapSkeleton label="Görev haritası yükleniyor…" />,
});

export const WasteMap = dynamic(() => import("./waste-map"), {
  ssr: false,
  loading: () => <MapSkeleton label="Konteyner haritası yükleniyor…" />,
});

export const DroneMap = dynamic(() => import("./drone-map"), {
  ssr: false,
  loading: () => <MapSkeleton label="Drone haritası yükleniyor…" />,
});
