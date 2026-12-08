import { useState } from "react";
import { Pressable, ScrollView, StyleSheet, Switch, Text, TextInput, View } from "react-native";
import { colors, space, ui } from "../../components/theme.ts";
import { parseClock, type QuietHours } from "../../lib/quiet.ts";
import { useApp } from "../../state/app.tsx";

const DAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

function ClockField({ label, value, onChange }: { label: string; value: string; onChange: (v: string) => void }) {
  const [draft, setDraft] = useState(value);
  const valid = parseClock(draft) !== undefined;
  return (
    <View style={ui.listItem}>
      <Text style={[ui.body, styles.flex]}>{label}</Text>
      <TextInput
        accessibilityLabel={label}
        style={[ui.input, styles.clock, !valid && { borderColor: colors.urgent }]}
        value={draft}
        onChangeText={setDraft}
        onEndEditing={() => valid && onChange(draft.trim())}
        placeholder="22:00"
        keyboardType="numbers-and-punctuation"
        maxLength={5}
      />
    </View>
  );
}

export default function QuietHoursSettings() {
  const app = useApp();
  const q = app.settings.quietHours;
  const set = (patch: Partial<QuietHours>) => app.updateSettings({ quietHours: { ...q, ...patch } });
  return (
    <ScrollView style={ui.screen}>
      <Text style={[ui.muted, styles.intro]}>During quiet hours Pip dims its lamp and notes arrive without a banner or sound.</Text>
      <View style={ui.listItem}>
        <Text style={[ui.body, styles.flex]}>Quiet hours</Text>
        <Switch value={q.enabled} onValueChange={(enabled) => set({ enabled })} />
      </View>
      <ClockField label="From" value={q.start} onChange={(start) => set({ start })} />
      <ClockField label="Until" value={q.end} onChange={(end) => set({ end })} />
      <View style={[ui.listItem, styles.days]}>
        {DAYS.map((d, i) => {
          const on = q.days.includes(i);
          return (
            <Pressable
              key={d}
              accessibilityRole="checkbox"
              accessibilityState={{ checked: on }}
              accessibilityLabel={d}
              onPress={() => set({ days: on ? q.days.filter((x) => x !== i) : [...q.days, i].sort() })}
              style={[styles.day, on && styles.dayOn]}
            >
              <Text style={[ui.muted, on && { color: "#ffffff" }]}>{d}</Text>
            </Pressable>
          );
        })}
      </View>
      <View style={ui.listItem}>
        <View style={styles.flex}>
          <Text style={ui.body}>Let urgent notes through</Text>
          <Text style={ui.muted}>Urgent notes still alert during quiet hours</Text>
        </View>
        <Switch value={q.allowUrgent} onValueChange={(allowUrgent) => set({ allowUrgent })} />
      </View>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  intro: { padding: space.lg },
  clock: { width: 80, textAlign: "center" },
  days: { justifyContent: "space-between" },
  day: { paddingHorizontal: space.sm, paddingVertical: space.xs, borderRadius: 6 },
  dayOn: { backgroundColor: colors.accent },
});
