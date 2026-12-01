"use client";

import { useEffect, useRef, useState } from "react";
import { api } from "@/lib/api";
import type { LatLng } from "@/lib/geo";

export type BeaconState = "idle" | "locating" | "active" | "denied" | "unsupported" | "error";

const SEND_INTERVAL_MS = 60_000;
const MIN_MOVE_M = 25;

function metersBetween(a: LatLng, b: LatLng): number {
  const r = 6_371_000;
  const dLat = ((b.latitude - a.latitude) * Math.PI) / 180;
  const dLng = ((b.longitude - a.longitude) * Math.PI) / 180;
  const h =
    Math.sin(dLat / 2) ** 2 +
    Math.cos((a.latitude * Math.PI) / 180) * Math.cos((b.latitude * Math.PI) / 180) * Math.sin(dLng / 2) ** 2;
  return 2 * r * Math.asin(Math.sqrt(h));
}

/**
 * Saha personelinin konumunu izler ve backend'e bildirir (saha öncelikli yönlendirme için).
 * Gönderim: ilk konumda hemen, sonra en fazla dakikada bir veya 25 m'den fazla hareket edildiğinde.
 */
export function useLocationBeacon(enabled: boolean): { state: BeaconState; position: LatLng | null; accuracy: number | null; lastSentAt: number | null } {
  const [state, setState] = useState<BeaconState>("locating");
  const [position, setPosition] = useState<LatLng | null>(null);
  const [accuracy, setAccuracy] = useState<number | null>(null);
  const [lastSentAt, setLastSentAt] = useState<number | null>(null);
  const lastSent = useRef<{ at: number; pos: LatLng } | null>(null);

  useEffect(() => {
    if (!enabled || !("geolocation" in navigator)) return;
    const send = (pos: LatLng, acc: number) => {
      const prev = lastSent.current;
      const now = Date.now();
      if (prev && now - prev.at < SEND_INTERVAL_MS && metersBetween(prev.pos, pos) < MIN_MOVE_M) return;
      lastSent.current = { at: now, pos };
      api("/field/location", { body: { latitude: pos.latitude, longitude: pos.longitude, accuracyM: Math.round(acc) } })
        .then(() => setLastSentAt(Date.now()))
        .catch(() => setState("error"));
    };
    const watchId = navigator.geolocation.watchPosition(
      (p) => {
        const pos = { latitude: p.coords.latitude, longitude: p.coords.longitude };
        setPosition(pos);
        setAccuracy(Math.round(p.coords.accuracy));
        setState("active");
        send(pos, p.coords.accuracy);
      },
      (err) => setState(err.code === err.PERMISSION_DENIED ? "denied" : "error"),
      { enableHighAccuracy: true, maximumAge: 15_000, timeout: 30_000 },
    );
    // Konum değişmese de (araç park hâlinde) dakikada bir "hâlâ sahadayım" sinyali
    const heartbeat = window.setInterval(() => {
      const prev = lastSent.current;
      if (prev) {
        lastSent.current = { at: 0, pos: prev.pos };
        send(prev.pos, 20);
      }
    }, SEND_INTERVAL_MS * 2);
    return () => {
      navigator.geolocation.clearWatch(watchId);
      window.clearInterval(heartbeat);
    };
  }, [enabled]);

  const supported = typeof navigator !== "undefined" && "geolocation" in navigator;
  return { state: !enabled ? "idle" : supported ? state : "unsupported", position, accuracy, lastSentAt };
}
