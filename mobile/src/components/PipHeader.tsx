import { Pip } from "@evo-pet/pip/native";
import { moodSpecs } from "@evo-pet/pip";
import { StyleSheet, Text, View } from "react-native";
import { useApp } from "../state/app.tsx";
import { colors, space, ui } from "./theme.ts";

export function PipHeader({ size = 72 }: { size?: number }) {
  const app = useApp();
  const waiting = app.stack.filter((v) => v.state === "open").length;
  const reduceMotion = app.settings.reduceMotion === "system" ? undefined : app.settings.reduceMotion === "on";
  const line = !app.online
    ? "Offline: answers wait and go when you are back"
    : !app.store.connected
      ? "Connecting to the relay"
      : app.quiet
        ? "Quiet hours"
        : waiting > 0
          ? `${waiting} waiting on you`
          : "All clear";
  return (
    <View style={[ui.row, styles.header]}>
      <Pip mood={app.mood} notes={app.stack.map((v) => v.note)} size={size} reduceMotion={reduceMotion} />
      <View style={styles.text}>
        <Text style={ui.heading}>{moodSpecs[app.mood].label}</Text>
        <Text style={[ui.muted, !app.online && { color: colors.urgent }]}>{line}</Text>
        {app.store.outbox.length > 0 ? <Text style={ui.muted}>{app.store.outbox.length} waiting to send</Text> : null}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  header: { gap: space.lg, paddingHorizontal: space.lg, paddingTop: space.lg, paddingBottom: space.md },
  text: { flex: 1 },
});
