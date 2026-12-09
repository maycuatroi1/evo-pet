import { Redirect, Tabs } from "expo-router";
import type { ColorValue } from "react-native";
import { Icon, type IconName } from "../../components/Icon.tsx";
import { colors } from "../../components/theme.ts";
import { useApp } from "../../state/app.tsx";

function tabIcon(name: IconName) {
  return ({ color }: { color: ColorValue }) => <Icon name={name} color={color} />;
}

export default function TabsLayout() {
  const app = useApp();
  if (!app.credentials) return <Redirect href="/setup" />;
  const waiting = app.stack.filter((v) => v.state === "open").length;
  return (
    <Tabs
      screenOptions={{
        tabBarActiveTintColor: colors.accent,
        tabBarInactiveTintColor: colors.inkMuted,
        headerStyle: { backgroundColor: colors.paper },
        headerTintColor: colors.ink,
        sceneStyle: { backgroundColor: colors.paper },
      }}
    >
      <Tabs.Screen name="index" options={{ title: "Notes", tabBarIcon: tabIcon("notes"), tabBarBadge: waiting > 0 ? waiting : undefined }} />
      <Tabs.Screen name="chats" options={{ title: "Chats", tabBarIcon: tabIcon("chats"), tabBarBadge: app.unreadChats > 0 ? app.unreadChats : undefined }} />
      <Tabs.Screen name="done" options={{ title: "Done", tabBarIcon: tabIcon("done") }} />
      <Tabs.Screen name="settings" options={{ title: "Settings", tabBarIcon: tabIcon("settings") }} />
    </Tabs>
  );
}
