import { Tabs } from "expo-router/js-tabs";
import type { LucideIcon } from "lucide-react-native";
import { Redirect } from "expo-router";
import { useSession } from "@/lib/session";
import { useTheme } from "@/lib/theme";
import type { UserRole } from "@/lib/types";

/** Rol korumalı alt sekme çubuğu */
export function RoleTabs({ roles, tabs }: { roles: UserRole[]; tabs: { name: string; title: string; icon: LucideIcon }[] }) {
  const { c } = useTheme();
  const session = useSession();
  if (!session) return <Redirect href="/giris" />;
  if (!roles.includes(session.user.role)) return <Redirect href="/" />;
  return (
    <Tabs
      screenOptions={{
        headerShown: false,
        tabBarActiveTintColor: c.accent,
        tabBarInactiveTintColor: c.muted,
        tabBarStyle: { backgroundColor: c.surface, borderTopColor: c.border },
        tabBarLabelStyle: { fontSize: 11, fontWeight: "600" },
      }}
    >
      {tabs.map((t) => (
        <Tabs.Screen key={t.name} name={t.name} options={{ title: t.title, tabBarIcon: ({ color, size }) => <t.icon color={color} size={size} /> }} />
      ))}
    </Tabs>
  );
}
