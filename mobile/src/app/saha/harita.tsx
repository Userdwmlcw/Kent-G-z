import { router } from "expo-router";
import { View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { useMemo } from "react";
import { CityMap, issueMarker, Legend } from "@/components/map";
import { useMyTasks } from "@/lib/queries";
import { useTheme } from "@/lib/theme";

export default function TaskMapScreen() {
  const { c } = useTheme();
  const tasks = useMyTasks();
  const markers = useMemo(() => (tasks.data ?? []).map((t) => issueMarker({ ...t, group: t.category.group })), [tasks.data]);
  return (
    <SafeAreaView edges={["top"]} style={{ flex: 1, backgroundColor: c.bg }}>
      <View style={{ flex: 1 }}>
        <CityMap showUser markers={markers} onMarkerPress={(id) => router.push(`/gorev/${id}`)} />
        <Legend />
      </View>
    </SafeAreaView>
  );
}
