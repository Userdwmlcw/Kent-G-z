/**
 * Harita bileşenleri ayrı bir paket parçasına (chunk) bölünür ve yalnızca gerektiğinde yüklenir;
 * yüklenirken iskelet gösterilir.
 */
import { lazy, Suspense, type ComponentProps, type ComponentType } from "react";
import { MapSkeleton } from "../ui/skeleton";

// eslint-disable-next-line @typescript-eslint/no-explicit-any -- genel bileşen sarmalayıcı
function lazyMap<C extends ComponentType<any>>(load: () => Promise<{ default: C }>, label: string) {
  const Inner = lazy(load);
  return function LazyMap(props: ComponentProps<C>) {
    return (
      <Suspense fallback={<MapSkeleton label={label} />}>
        <Inner {...props} />
      </Suspense>
    );
  };
}

export const CommandMap = lazyMap(() => import("./command-map"), "Komuta haritası yükleniyor…");
export const LocationPickerMap = lazyMap(() => import("./location-picker-map"), "Harita yükleniyor…");
export const TaskMap = lazyMap(() => import("./task-map"), "Görev haritası yükleniyor…");
export const WasteMap = lazyMap(() => import("./waste-map"), "Konteyner haritası yükleniyor…");
export const DroneMap = lazyMap(() => import("./drone-map"), "Drone haritası yükleniyor…");
