import { Eye, EyeOff } from "lucide-react-native";
import { router } from "expo-router";
import { useMemo, useState } from "react";
import { Pressable, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { CityMap, issueMarker, Legend } from "@/components/map";
import { Muted, Row, T } from "@/components/ui";
import { useIssues } from "@/lib/queries";
import { useTheme } from "@/lib/theme";

export default function IssueMap() {
  const { c } = useTheme();
  const q = useIssues();
  const [showResolved, setShowResolved] = useState(false);
  const items = useMemo(() => (q.data?.items ?? []).filter((i) => showResolved || i.urgency !== "RESOLVED"), [q.data, showResolved]);
  const markers = useMemo(() => items.map((i) => issueMarker({ ...i, group: i.category.group })), [items]);
  return (
    <SafeAreaView edges={["top"]} style={{ flex: 1, backgroundColor: c.bg }}>
      <View style={{ flex: 1 }}>
        <CityMap showUser markers={markers} onMarkerPress={(id) => router.push(`/is/${id}`)} />
        <Pressable onPress={() => setShowResolved(!showResolved)} style={{ position: "absolute", top: 10, right: 10, backgroundColor: c.surface, borderRadius: 12, paddingHorizontal: 12, paddingVertical: 8, borderWidth: 1, borderColor: c.border }}>
          <Row gap={6}>{showResolved ? <Eye size={15} color={c.accent} /> : <EyeOff size={15} color={c.muted} />}<T size={13} weight="600">{showResolved ? "Çözülenler görünüyor" : "Çözülenleri göster"}</T></Row>
        </Pressable>
        <View style={{ position: "absolute", top: 10, left: 10, backgroundColor: c.surface, borderRadius: 12, paddingHorizontal: 12, paddingVertical: 8 }}>
          <Muted>{items.length} kayıt</Muted>
        </View>
        <Legend />
      </View>
    </SafeAreaView>
  );
}
