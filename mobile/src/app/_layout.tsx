import { focusManager, QueryClientProvider } from "@tanstack/react-query";
import { Stack } from "expo-router";
import { StatusBar } from "expo-status-bar";
import { useEffect } from "react";
import { AppState } from "react-native";
import { SafeAreaProvider } from "react-native-safe-area-context";
import { queryClient } from "@/lib/query-client";
import { useTheme } from "@/lib/theme";

export default function RootLayout() {
  const { c, dark } = useTheme();
  // Uygulama ön plana gelince verileri tazele
  useEffect(() => {
    const sub = AppState.addEventListener("change", (s) => focusManager.setFocused(s === "active"));
    return () => sub.remove();
  }, []);
  return (
    <SafeAreaProvider>
      <QueryClientProvider client={queryClient}>
        <StatusBar style={dark ? "light" : "dark"} />
        <Stack
          screenOptions={{
            headerShown: false,
            contentStyle: { backgroundColor: c.bg },
            headerStyle: { backgroundColor: c.brand },
            headerTintColor: c.brandFg,
            headerTitleStyle: { fontWeight: "600", fontSize: 17 },
            headerShadowVisible: false,
            headerBackTitle: "Geri",
          }}
        >
          <Stack.Screen name="is/[id]" options={{ headerShown: true, title: "İş ayrıntısı" }} />
          <Stack.Screen name="gorev/[id]" options={{ headerShown: true, title: "Görev" }} />
        </Stack>
      </QueryClientProvider>
    </SafeAreaProvider>
  );
}
