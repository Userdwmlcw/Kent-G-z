import { ClipboardList, Map, UserRound } from "lucide-react-native";
import { LocationBeacon } from "@/components/location-beacon";
import { RoleTabs } from "@/components/tabs";

export default function FieldLayout() {
  return (
    <>
      <LocationBeacon />
      <RoleTabs
        roles={["FIELD_AGENT"]}
        tabs={[
          { name: "index", title: "Görevler", icon: ClipboardList },
          { name: "harita", title: "Harita", icon: Map },
          { name: "hesap", title: "Hesap", icon: UserRound },
        ]}
      />
    </>
  );
}
