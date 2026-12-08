import type { NoteKind } from "@evo-pet/protocol";
import { useEffect, useState } from "react";
import { AppState, Platform, ScrollView, StyleSheet, Switch, Text, View } from "react-native";
import { overlay } from "../../../modules/overlay/index.ts";
import { space, ui } from "../../components/theme.ts";
import { useApp } from "../../state/app.tsx";

const KINDS: { kind: NoteKind; label: string; detail: string }[] = [
  { kind: "decide", label: "Decide", detail: "choices someone needs from you" },
  { kind: "do", label: "Do", detail: "tasks only you can do" },
  { kind: "step", label: "Step", detail: "plan and pipeline progress" },
  { kind: "visual", label: "Visual", detail: "charts and small pages" },
  { kind: "fyi", label: "FYI", detail: "news" },
];

function useOverlayPermission(): boolean {
  const [granted, setGranted] = useState(() => overlay.canDrawOverlays());
  useEffect(() => {
    const sub = AppState.addEventListener("change", (s) => {
      if (s === "active") setGranted(overlay.canDrawOverlays());
    });
    return () => sub.remove();
  }, []);
  return granted;
}

function OutsideTheApp() {
  const app = useApp();
  const overlayAllowed = useOverlayPermission();
  if (Platform.OS === "ios") {
    return (
      <View style={ui.listItem}>
        <View style={styles.flex}>
          <Text style={ui.body}>Decisions on the Lock Screen</Text>
          <Text style={ui.muted}>A new Decide note opens a Live Activity with its options. Step notes show their progress there too.</Text>
        </View>
        <Switch
          accessibilityLabel="Decisions on the Lock Screen"
          value={app.settings.liveDecisions}
          onValueChange={(on) => app.updateSettings({ liveDecisions: on })}
        />
      </View>
    );
  }
  if (!overlay.isAvailable()) return null;
  return (
    <View style={ui.listItem}>
      <View style={styles.flex}>
        <Text style={ui.body}>Pip bubble over other apps</Text>
        <Text style={ui.muted}>
          {app.settings.bubble && !overlayAllowed
            ? "Allow evo-pet to display over other apps, then come back."
            : "Pip floats with the number of open notes while you use other apps. Tap it to open the top note."}
        </Text>
      </View>
      <Switch
        accessibilityLabel="Pip bubble over other apps"
        value={app.settings.bubble}
        onValueChange={(on) => {
          app.updateSettings({ bubble: on });
          if (on && !overlay.canDrawOverlays()) overlay.requestPermission();
        }}
      />
    </View>
  );
}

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
      <Text style={[ui.section, styles.heading]}>Outside the app</Text>
      <OutsideTheApp />
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  intro: { padding: space.lg },
  heading: { paddingHorizontal: space.lg },
});
