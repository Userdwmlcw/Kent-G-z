import { forwardRef, type ReactNode } from "react";
import { Text, View } from "react-native";
import MapView, { Marker, type MapViewProps } from "react-native-maps";
import { GROUP_EMOJI, LIFECYCLE, URGENCY } from "@/lib/style";
import { CITY } from "@/lib/theme";
import type { CategoryGroup, IssueLifecycle, IssueUrgency } from "@/lib/types";

/** Kent haritası: Android'de Google Maps, iOS'ta Apple Haritalar (Expo Go'da anahtar gerekmez) */
export const CityMap = forwardRef<MapView, MapViewProps & { children?: ReactNode }>(function CityMap({ children, style, ...rest }, ref) {
  return (
    <MapView ref={ref} style={[{ flex: 1 }, style]} initialRegion={CITY} showsCompass={false} toolbarEnabled={false} {...rest}>
      {children}
    </MapView>
  );
});

/** Pin: dolgu = yaşam döngüsü (ilk kez mavi, tekrar mor, çözüldü yeşil), halka = aciliyet */
export function IssuePin({ lifecycle, urgency, group, selected = false }: { lifecycle: IssueLifecycle; urgency: IssueUrgency; group: CategoryGroup; selected?: boolean }) {
  const fill = LIFECYCLE[lifecycle].color;
  const ring = urgency === "CRITICAL" || urgency === "HIGH" ? URGENCY[urgency].color : "#ffffff";
  const size = selected ? 38 : 30;
  return (
    <View style={{ alignItems: "center" }}>
      <View
        style={{
          width: size, height: size, borderRadius: size / 2, backgroundColor: fill, borderWidth: 3, borderColor: ring,
          alignItems: "center", justifyContent: "center", shadowColor: "#000", shadowOpacity: 0.3, shadowRadius: 3, shadowOffset: { width: 0, height: 2 }, elevation: 4,
        }}
      >
        <Text style={{ fontSize: size * 0.42 }}>{lifecycle === "RECURRING" ? "↻" : lifecycle === "RESOLVED" ? "✓" : GROUP_EMOJI[group]}</Text>
      </View>
      <View style={{ width: 0, height: 0, borderLeftWidth: 5, borderRightWidth: 5, borderTopWidth: 7, borderLeftColor: "transparent", borderRightColor: "transparent", borderTopColor: ring === "#ffffff" ? fill : ring }} />
    </View>
  );
}

export function IssueMarker(props: {
  id: string; latitude: number; longitude: number; lifecycle: IssueLifecycle; urgency: IssueUrgency; group: CategoryGroup; title: string; selected?: boolean; onPress?: (id: string) => void;
}) {
  return (
    <Marker
      coordinate={{ latitude: props.latitude, longitude: props.longitude }}
      anchor={{ x: 0.5, y: 1 }}
      tracksViewChanges={false}
      title={props.title}
      onPress={() => props.onPress?.(props.id)}
      zIndex={props.selected ? 100 : 10 - URGENCY[props.urgency].rank}
    >
      <IssuePin lifecycle={props.lifecycle} urgency={props.urgency} group={props.group} selected={props.selected} />
    </Marker>
  );
}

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
