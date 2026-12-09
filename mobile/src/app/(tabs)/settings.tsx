import { useRouter, type Href } from "expo-router";
import { Pressable, ScrollView, StyleSheet, Switch, Text, View } from "react-native";
import { colors, space, ui } from "../../components/theme.ts";
import type { ReduceMotion } from "../../lib/store.ts";
import { useApp } from "../../state/app.tsx";

function Row({ label, detail, href }: { label: string; detail?: string; href: Href }) {
  const router = useRouter();
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={label} style={ui.listItem} onPress={() => router.push(href)}>
      <Text style={[ui.body, styles.flex]}>{label}</Text>
      {detail ? <Text style={ui.muted}>{detail}</Text> : null}
      <Text style={[ui.muted, styles.chevron]}>›</Text>
    </Pressable>
  );
}

const MOTION: { value: ReduceMotion; label: string }[] = [
  { value: "system", label: "System" },
  { value: "on", label: "Reduce" },
  { value: "off", label: "Full" },
];

export default function SettingsScreen() {
  const app = useApp();
  const q = app.settings.quietHours;
  const onScreen = Object.entries(app.settings.onScreen).filter(([, on]) => on).length;
  return (
    <ScrollView style={ui.screen}>
      <Text style={[ui.section, styles.inset]}>Setup</Text>
      <View style={ui.listItem}>
        <View style={styles.flex}>
          <Text style={ui.body}>Relay</Text>
          <Text style={ui.muted}>{app.credentials?.relay}</Text>
        </View>
        <Text style={[ui.muted, { color: app.store.connected ? colors.calm : colors.urgent }]}>{app.store.connected ? "Connected" : "Not connected"}</Text>
      </View>
      <View style={ui.listItem}>
        <Text style={[ui.body, styles.flex]}>This device</Text>
        <Text style={ui.muted}>{app.credentials?.deviceName}</Text>
      </View>

      <Text style={[ui.section, styles.inset]}>Notes</Text>
      <Row label="Sources" detail={app.settings.mutedSources.length ? `${app.settings.mutedSources.length} muted` : undefined} href="/settings/sources" />
      <Row label="On screen" detail={`${onScreen} of 5 kinds`} href="/settings/on-screen" />
      <Row label="Quiet hours" detail={q.enabled ? `${q.start} to ${q.end}` : "Off"} href="/settings/quiet-hours" />
      <Row label="Devices" href="/settings/devices" />

      <Text style={[ui.section, styles.inset]}>Pip</Text>
      <View style={ui.listItem}>
        <Text style={[ui.body, styles.flex]}>Motion</Text>
        <View style={[ui.row, styles.segment]}>
          {MOTION.map((m) => (
            <Pressable
              key={m.value}
              accessibilityRole="radio"
              accessibilityState={{ selected: app.settings.reduceMotion === m.value }}
              onPress={() => app.updateSettings({ reduceMotion: m.value })}
              style={[styles.segmentItem, app.settings.reduceMotion === m.value && styles.segmentOn]}
            >
              <Text style={[ui.muted, app.settings.reduceMotion === m.value && { color: "#ffffff" }]}>{m.label}</Text>
            </Pressable>
          ))}
        </View>
      </View>
      <View style={ui.listItem}>
        <Text style={[ui.body, styles.flex]}>Haptics</Text>
        <Switch value={app.settings.haptics} onValueChange={(haptics) => app.updateSettings({ haptics })} />
      </View>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  inset: { marginHorizontal: space.lg },
  chevron: { fontSize: 20, marginLeft: space.sm },
  segment: { gap: 2 },
  segmentItem: { paddingHorizontal: space.sm, paddingVertical: space.xs, borderRadius: 6 },
  segmentOn: { backgroundColor: colors.accent },
});
