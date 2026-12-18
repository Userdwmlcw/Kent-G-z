import { FileText, Megaphone, Search, UserRound } from "lucide-react-native";
import { RoleTabs } from "@/components/tabs";

export default function CitizenLayout() {
  return (
    <RoleTabs
      roles={["CITIZEN", "OPERATOR", "DEPT_MANAGER", "ADMIN"]}
      tabs={[
        { name: "index", title: "Bildir", icon: Megaphone },
        { name: "takip", title: "Takip", icon: Search },
        { name: "bildirimlerim", title: "Bildirimlerim", icon: FileText },
        { name: "hesap", title: "Hesap", icon: UserRound },
      ]}
    />
  );
}
