import { LocateFixed } from "lucide-react-native";
import * as Location from "expo-location";
import { forwardRef, type ComponentType, type Ref, useCallback, useEffect, useImperativeHandle, useMemo, useRef, useState } from "react";
import { Pressable, Text, View, type StyleProp, type ViewStyle } from "react-native";
import { WebView as RNWebView } from "react-native-webview";
import { LIFECYCLE, URGENCY } from "@/lib/style";
import { CITY, useTheme } from "@/lib/theme";
import { mapPage, type MapMarker } from "./map-page";

export { containerMarker, issueMarker, pickMarker, type MapMarker } from "./map-page";

/**
 * Kent haritası — Leaflet + OpenStreetMap altlığı, WebView içinde.
 *
 * Google Maps SDK yerine bu yol seçildi çünkü bağımsız APK'da Google Maps bir API anahtarı ve faturalı
 * proje ister; Leaflet ve OSM/CARTO altlığı anahtarsız çalışır, iOS ve Android'de birebir aynı görünür
 * ve web paneldeki haritayla aynı sembolojiyi kullanır. Leaflet uygulamanın içine gömülüdür; internetten
 * yalnızca harita karoları iner (bağlantı yoksa işaretler gri zemin üzerinde yine görünür).
 */

export interface CityMapHandle {
  flyTo: (latitude: number, longitude: number, zoom?: number) => void;
}

interface Props {
  markers?: MapMarker[];
  onMarkerPress?: (id: string) => void;
  onMapPress?: (latitude: number, longitude: number) => void;
  onMarkerDrag?: (id: string, latitude: number, longitude: number) => void;
  /** Kullanıcının konumunu mavi nokta olarak gösterir ve "konumum" düğmesi ekler */
  showUser?: boolean;
  style?: StyleProp<ViewStyle>;
}

// Paketin birleşik (iOS & Android & Windows) prop tipi TS 6 altında `never`a indirgeniyor; kullandığımız
// prop'ları açıkça tanımlıyoruz.
interface WebViewHandle {
  injectJavaScript: (script: string) => void;
}
const WebView = RNWebView as unknown as ComponentType<Record<string, unknown> & { ref?: Ref<WebViewHandle> }>;
type WebViewMessageEvent = { nativeEvent: { data: string } };

type Inbound =
  | { t: "ready" }
  | { t: "press"; lat: number; lng: number }
  | { t: "marker"; id: string }
  | { t: "drag"; id: string; lat: number; lng: number };

export const CityMap = forwardRef<CityMapHandle, Props>(function CityMap({ markers = [], onMarkerPress, onMapPress, onMarkerDrag, showUser = false, style }, ref) {
  const { dark } = useTheme();
  const web = useRef<WebViewHandle>(null);
  const [ready, setReady] = useState(false);
  const [me, setMe] = useState<{ latitude: number; longitude: number } | null>(null);
  const html = useMemo(() => mapPage(dark, CITY), [dark]);

  const run = useCallback((js: string) => web.current?.injectJavaScript(`try{${js}}catch(e){}true;`), []);

  useImperativeHandle(ref, () => ({ flyTo: (lat, lng, zoom = 16) => run(`window.__fly(${lat},${lng},${zoom})`) }), [run]);

  useEffect(() => {
    if (ready) run(`window.__set(${JSON.stringify(markers)})`);
  }, [ready, markers, run]);

  useEffect(() => {
    if (ready && me) run(`window.__me(${me.latitude},${me.longitude})`);
  }, [ready, me, run]);

  useEffect(() => {
    if (!showUser) return;
    let sub: Location.LocationSubscription | null = null;
    let cancelled = false;
    void (async () => {
      const perm = await Location.getForegroundPermissionsAsync();
      const granted = perm.granted || (perm.canAskAgain && (await Location.requestForegroundPermissionsAsync()).granted);
      if (!granted || cancelled) return;
      sub = await Location.watchPositionAsync({ accuracy: Location.Accuracy.Balanced, distanceInterval: 20 }, (p) =>
        setMe({ latitude: p.coords.latitude, longitude: p.coords.longitude }),
      );
    })().catch(() => undefined);
    return () => {
      cancelled = true;
      sub?.remove();
    };
  }, [showUser]);

  const onMessage = (e: WebViewMessageEvent) => {
    let msg: Inbound;
    try {
      msg = JSON.parse(e.nativeEvent.data) as Inbound;
    } catch {
      return;
    }
    if (msg.t === "ready") setReady(true);
    else if (msg.t === "press") onMapPress?.(msg.lat, msg.lng);
    else if (msg.t === "marker") onMarkerPress?.(msg.id);
    else onMarkerDrag?.(msg.id, msg.lat, msg.lng);
  };

  return (
    <View style={[{ flex: 1, overflow: "hidden" }, style]}>
      <WebView
        key={dark ? "d" : "l"}
        ref={web}
        source={{ html, baseUrl: "https://kentgoz.app/" }}
        originWhitelist={["*"]}
        onMessage={onMessage}
        onLoadStart={() => setReady(false)}
        javaScriptEnabled
        domStorageEnabled
        nestedScrollEnabled
        scrollEnabled={false}
        overScrollMode="never"
        setBuiltInZoomControls={false}
        style={{ flex: 1, backgroundColor: dark ? "#0b1220" : "#e5e7eb" }}
      />
      {showUser && me ? (
        <Pressable
          onPress={() => run(`window.__fly(${me.latitude},${me.longitude},16)`)}
          style={{ position: "absolute", right: 10, bottom: 10, width: 42, height: 42, borderRadius: 21, backgroundColor: "#fff", alignItems: "center", justifyContent: "center", elevation: 4, shadowColor: "#000", shadowOpacity: 0.25, shadowRadius: 3 }}
        >
          <LocateFixed size={20} color="#1F4FD1" />
        </Pressable>
      ) : null}
    </View>
  );
});

export function Legend() {
  return (
    <View style={{ position: "absolute", left: 10, bottom: 10, backgroundColor: "rgba(255,255,255,0.92)", borderRadius: 10, padding: 8, gap: 3 }}>
      {(["FIRST_TIME", "RECURRING", "RESOLVED"] as const).map((k) => (
        <View key={k} style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
          <View style={{ width: 10, height: 10, borderRadius: 5, backgroundColor: LIFECYCLE[k].color }} />
          <Text style={{ fontSize: 11, color: "#0f172a" }}>{LIFECYCLE[k].label}</Text>
        </View>
      ))}
      <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
        <View style={{ width: 10, height: 10, borderRadius: 5, borderWidth: 2, borderColor: URGENCY.CRITICAL.color }} />
        <Text style={{ fontSize: 11, color: "#0f172a" }}>Kritik halka</Text>
      </View>
    </View>
  );
}
