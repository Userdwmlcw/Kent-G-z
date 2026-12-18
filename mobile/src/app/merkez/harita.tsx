import { router } from "expo-router";
import { useState } from "react";
import { Pressable, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { CityMap, IssueMarker, Legend } from "@/components/map";
import { Muted, T } from "@/components/ui";
import { useIssues } from "@/lib/queries";
import { useTheme } from "@/lib/theme";

export default function IssueMap() {
  const { c } = useTheme();
  const q = useIssues();
  const [showResolved, setShowResolved] = useState(false);
  const items = (q.data?.items ?? []).filter((i) => showResolved || i.urgency !== "RESOLVED");
  return (
    <SafeAreaView edges={["top"]} style={{ flex: 1, backgroundColor: c.bg }}>
      <View style={{ flex: 1 }}>
        <CityMap showsUserLocation>
          {items.map((i) => (
            <IssueMarker key={i.id} id={i.id} latitude={i.latitude} longitude={i.longitude} lifecycle={i.lifecycle} urgency={i.urgency} group={i.category.group} title={`${i.trackingCode} · ${i.title}`} onPress={(id) => router.push(`/is/${id}`)} />
          ))}
        </CityMap>
        <Pressable onPress={() => setShowResolved(!showResolved)} style={{ position: "absolute", top: 10, right: 10, backgroundColor: c.surface, borderRadius: 12, paddingHorizontal: 12, paddingVertical: 8, borderWidth: 1, borderColor: c.border }}>
          <T size={13} weight="600">{showResolved ? "✓ Çözülenler görünüyor" : "Çözülenleri göster"}</T>
        </Pressable>
        <View style={{ position: "absolute", top: 10, left: 10, backgroundColor: c.surface, borderRadius: 12, paddingHorizontal: 12, paddingVertical: 8 }}>
          <Muted>{items.length} kayıt</Muted>
        </View>
        <Legend />
      </View>
    </SafeAreaView>
  );
}
