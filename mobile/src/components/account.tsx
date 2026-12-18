import { router } from "expo-router";
import { RefreshControl, View } from "react-native";
import { logout } from "@/lib/api";
import { getServer, isDemo } from "@/lib/config";
import { resetDemo } from "@/lib/demo/server";
import { queryClient } from "@/lib/query-client";
import { useNotifications } from "@/lib/queries";
import { useSession } from "@/lib/session";
import { relativeTime } from "@/lib/style";
import { useTheme } from "@/lib/theme";
import { Button, Card, Empty, Muted, Screen, T, Title } from "./ui";

const ROLE: Record<string, string> = {
  CITIZEN: "Vatandaş", OPERATOR: "Operatör", FIELD_AGENT: "Saha personeli", DEPT_MANAGER: "Birim yöneticisi", ANALYST: "Analist", ADMIN: "Yönetici",
};

/** Hesap ve bildirimler — tüm rollerde ortak sekme */
export function AccountScreen() {
  const { c } = useTheme();
  const session = useSession();
  const notes = useNotifications();
  return (
    <Screen onRefresh={<RefreshControl refreshing={notes.isRefetching} onRefresh={() => void notes.refetch()} />}>
      <Title sub={session ? `${ROLE[session.user.role] ?? session.user.role}${session.user.department ? ` · ${session.user.department.name}` : ""}` : undefined}>
        {session?.user.fullName ?? "Hesap"}
      </Title>
      <Card>
        <Muted>E-posta</Muted>
        <T>{session?.user.email}</T>
        <Muted>Mod</Muted>
        <T>{isDemo() ? "Çevrimdışı demo (veriler telefonda)" : getServer()}</T>
      </Card>
      {isDemo() ? (
        <Button
          title="↺ Demo verisini başa al"
          variant="secondary"
          onPress={() => { resetDemo(); void queryClient.resetQueries(); }}
        />
      ) : null}
      <T weight="700">Bildirimler {notes.data?.unreadCount ? `(${notes.data.unreadCount} okunmamış)` : ""}</T>
      {notes.data && notes.data.items.length === 0 ? <Empty title="Bildirim yok" emoji="🔔" /> : null}
      {notes.data?.items.map((n) => (
        <Card key={n.id} style={!n.readAt ? { borderColor: c.accent } : undefined}>
          <T weight="700">{n.title}</T>
          <Muted size={13}>{n.body}</Muted>
          <Muted>{relativeTime(n.createdAt)}</Muted>
        </Card>
      ))}
      <View style={{ height: 8 }} />
      <Button title="Çıkış yap" variant="danger" onPress={() => void logout().then(() => router.replace("/giris"))} />
    </Screen>
  );
}
