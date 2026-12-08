import { Stack } from "expo-router";
import { StatusBar } from "expo-status-bar";
import { SafeAreaProvider } from "react-native-safe-area-context";
import { colors } from "../components/theme.ts";
import { AppProvider, useApp } from "../state/app.tsx";

function Screens() {
  const app = useApp();
  if (!app.ready) return null;
  return (
    <Stack screenOptions={{ headerTintColor: colors.ink, headerStyle: { backgroundColor: colors.paper }, contentStyle: { backgroundColor: colors.paper } }}>
      <Stack.Screen name="(tabs)" options={{ headerShown: false }} />
      <Stack.Screen name="setup" options={{ headerShown: false }} />
      <Stack.Screen name="scan" options={{ title: "Scan the pairing QR", presentation: "modal" }} />
      <Stack.Screen name="pair" options={{ title: "Pairing" }} />
      <Stack.Screen name="chat/[id]" options={{ title: "Chat" }} />
      <Stack.Screen name="visual/[key]" options={{ title: "", presentation: "fullScreenModal" }} />
      <Stack.Screen name="settings/sources" options={{ title: "Sources" }} />
      <Stack.Screen name="settings/on-screen" options={{ title: "On screen" }} />
      <Stack.Screen name="settings/quiet-hours" options={{ title: "Quiet hours" }} />
      <Stack.Screen name="settings/devices" options={{ title: "Devices" }} />
    </Stack>
  );
}

export default function RootLayout() {
  return (
    <SafeAreaProvider>
      <AppProvider>
        <StatusBar style="dark" />
        <Screens />
      </AppProvider>
    </SafeAreaProvider>
  );
}
