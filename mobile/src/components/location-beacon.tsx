import * as Location from "expo-location";
import { useEffect } from "react";
import { sendLocation, useFieldStatus } from "@/lib/queries";

/**
 * Saha personeli "Sahadayım" durumundayken konumu ~1 dakikada bir (veya 25 m hareket edince) merkeze
 * gönderir. Böylece yeni işler sahadaki en yakın ekibe önerilir. Uygulama ön plandayken çalışır.
 */
export function LocationBeacon() {
  const status = useFieldStatus();
  const onDuty = (status.data?.teams ?? []).some((t) => t.dutyStatus !== "OFF_DUTY");
  useEffect(() => {
    if (!onDuty) return;
    let sub: Location.LocationSubscription | null = null;
    let cancelled = false;
    let last = 0;
    void (async () => {
      const perm = await Location.requestForegroundPermissionsAsync();
      if (!perm.granted || cancelled) return;
      sub = await Location.watchPositionAsync({ accuracy: Location.Accuracy.Balanced, timeInterval: 60_000, distanceInterval: 25 }, (pos) => {
        const now = Date.now();
        if (now - last < 20_000) return;
        last = now;
        void sendLocation(pos.coords.latitude, pos.coords.longitude, pos.coords.accuracy ?? undefined).catch(() => undefined);
      });
    })();
    return () => {
      cancelled = true;
      sub?.remove();
    };
  }, [onDuty]);
  return null;
}
