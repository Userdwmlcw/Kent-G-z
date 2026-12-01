"use client";

import type { Layer } from "@deck.gl/core";
import { GoogleMapsOverlay } from "@deck.gl/google-maps";
import { useMap } from "@vis.gl/react-google-maps";
import { useEffect, useRef } from "react";

/** deck.gl katmanlarını Google Maps üzerine (aynı WebGL bağlamında) çizer */
export function DeckOverlay({ layers }: { layers: Layer[] }) {
  const map = useMap();
  const overlayRef = useRef<GoogleMapsOverlay | null>(null);
  const layersRef = useRef<Layer[]>(layers);

  // Katman kaplaması her bağlanmada yeniden oluşturulur, ayrılırken serbest bırakılır
  useEffect(() => {
    if (!map) return;
    const overlay = new GoogleMapsOverlay({ interleaved: true, layers: layersRef.current });
    overlay.setMap(map);
    overlayRef.current = overlay;
    return () => {
      overlay.setMap(null);
      overlay.finalize();
      overlayRef.current = null;
    };
  }, [map]);

  useEffect(() => {
    layersRef.current = layers;
    overlayRef.current?.setProps({ layers });
  }, [layers]);

  return null;
}
