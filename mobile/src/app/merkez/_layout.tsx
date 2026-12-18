import { List, Map, Plane, Trash2, UserRound } from "lucide-react-native";
import { RoleTabs } from "@/components/tabs";

export default function CommandLayout() {
  return (
    <RoleTabs
      roles={["OPERATOR", "DEPT_MANAGER", "ANALYST", "ADMIN"]}
      tabs={[
        { name: "index", title: "İşler", icon: List },
        { name: "harita", title: "Harita", icon: Map },
        { name: "atik", title: "Atık", icon: Trash2 },
        { name: "drone", title: "Drone", icon: Plane },
        { name: "hesap", title: "Hesap", icon: UserRound },
      ]}
    />
  );
}
