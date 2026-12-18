import { focusManager, QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { Stack } from "expo-router";
import { StatusBar } from "expo-status-bar";
import { useEffect } from "react";
import { AppState } from "react-native";
import { SafeAreaProvider } from "react-native-safe-area-context";
import { ApiError } from "@/lib/api";
import { useTheme } from "@/lib/theme";

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 10_000,
      retry: (count, error) => !(error instanceof ApiError && error.status >= 400 && error.status < 500) && count < 2,
    },
  },
});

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
            headerStyle: { backgroundColor: c.surface },
            headerTintColor: c.fg,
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
