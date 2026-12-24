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
        tabBarStyle: { backgroundColor: c.surface, borderTopColor: c.border, borderTopWidth: 1, elevation: 8, shadowColor: "#0B2A5B", shadowOpacity: 0.08, shadowRadius: 8, shadowOffset: { width: 0, height: -2 } },
        tabBarLabelStyle: { fontSize: 11, fontWeight: "600", letterSpacing: 0.2 },
      }}
    >
      {tabs.map((t) => (
        <Tabs.Screen key={t.name} name={t.name} options={{ title: t.title, tabBarIcon: ({ color, size, focused }) => <t.icon color={color} size={size - 2} strokeWidth={focused ? 2.4 : 1.9} /> }} />
      ))}
    </Tabs>
  );
}
