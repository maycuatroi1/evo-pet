import type { NoteKind } from "@evo-pet/protocol";
import { ScrollView, StyleSheet, Switch, Text, View } from "react-native";
import { space, ui } from "../../components/theme.ts";
import { useApp } from "../../state/app.tsx";

const KINDS: { kind: NoteKind; label: string; detail: string }[] = [
  { kind: "decide", label: "Decide", detail: "choices someone needs from you" },
  { kind: "do", label: "Do", detail: "tasks only you can do" },
  { kind: "step", label: "Step", detail: "plan and pipeline progress" },
  { kind: "visual", label: "Visual", detail: "charts and small pages" },
  { kind: "fyi", label: "FYI", detail: "news" },
];

export default function OnScreenSettings() {
  const app = useApp();
  return (
    <ScrollView style={ui.screen}>
      <Text style={[ui.muted, styles.intro]}>
        Kinds turned on go to the note stack. The others wait in the tray under it. Urgent notes always go to the stack.
      </Text>
      {KINDS.map((k) => (
        <View key={k.kind} style={ui.listItem}>
          <View style={styles.flex}>
            <Text style={ui.body}>{k.label}</Text>
            <Text style={ui.muted}>{k.detail}</Text>
          </View>
          <Switch
            accessibilityLabel={`${k.label} on screen`}
            value={app.settings.onScreen[k.kind]}
            onValueChange={(on) => app.updateSettings({ onScreen: { ...app.settings.onScreen, [k.kind]: on } })}
          />
        </View>
      ))}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  intro: { padding: space.lg },
});
