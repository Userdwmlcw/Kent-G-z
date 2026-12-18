import { router } from "expo-router";
import { View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { CityMap, IssueMarker, Legend } from "@/components/map";
import { useMyTasks } from "@/lib/queries";
import { useTheme } from "@/lib/theme";

export default function TaskMapScreen() {
  const { c } = useTheme();
  const tasks = useMyTasks();
  return (
    <SafeAreaView edges={["top"]} style={{ flex: 1, backgroundColor: c.bg }}>
      <View style={{ flex: 1 }}>
        <CityMap showsUserLocation showsMyLocationButton>
          {(tasks.data ?? []).map((t) => (
            <IssueMarker key={t.id} id={t.id} latitude={t.latitude} longitude={t.longitude} lifecycle={t.lifecycle} urgency={t.urgency} group={t.category.group} title={t.title} onPress={(id) => router.push(`/gorev/${id}`)} />
          ))}
        </CityMap>
        <Legend />
      </View>
    </SafeAreaView>
  );
}
