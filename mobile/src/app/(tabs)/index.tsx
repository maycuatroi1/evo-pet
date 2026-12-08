import { useState } from "react";
import { RefreshControl, ScrollView, StyleSheet, Text, View } from "react-native";
import { NoteCard } from "../../components/NoteCard.tsx";
import { NoteStack } from "../../components/NoteStack.tsx";
import { PipHeader } from "../../components/PipHeader.tsx";
import { space, ui } from "../../components/theme.ts";
import { useApp } from "../../state/app.tsx";

export default function NotesScreen() {
  const app = useApp();
  const [refreshing, setRefreshing] = useState(false);
  const refresh = async () => {
    setRefreshing(true);
    await app.refresh().catch(() => undefined);
    setRefreshing(false);
  };
  return (
    <ScrollView style={ui.screen} refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => void refresh()} />}>
      <PipHeader />
      <View style={styles.body}>
        {app.stack.length > 0 ? (
          <NoteStack notes={app.stack} />
        ) : (
          <Text style={[ui.body, styles.empty]}>Nothing needs you right now.</Text>
        )}
        {app.tray.length > 0 ? (
          <>
            <Text style={ui.section}>In the tray</Text>
            {app.tray.map((v) => (
              <View key={v.note.key} style={styles.item}>
                <NoteCard view={v} compact />
              </View>
            ))}
          </>
        ) : null}
        {app.snoozed.length > 0 ? (
          <>
            <Text style={ui.section}>Snoozed</Text>
            {app.snoozed.map((v) => (
              <View key={v.note.key} style={[ui.card, styles.item]}>
                <Text style={ui.title}>{v.note.title}</Text>
                <Text style={ui.muted}>until {v.snoozed_until ? new Date(v.snoozed_until).toLocaleString() : "later"}</Text>
                <Text style={[ui.body, styles.link]} onPress={() => app.reopen(v.note.key)} accessibilityRole="button">
                  Bring back now
                </Text>
              </View>
            ))}
          </>
        ) : null}
        {app.store.failures.length > 0 ? (
          <>
            <Text style={ui.section}>Not delivered</Text>
            {app.store.failures.slice(-3).map((f) => (
              <Text key={`${f.at}-${f.key ?? ""}`} style={ui.muted}>
                {f.key ? `${f.key}: ` : ""}
                {f.message}
              </Text>
            ))}
          </>
        ) : null}
      </View>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  body: { padding: space.lg, paddingTop: 0 },
  empty: { textAlign: "center", marginTop: space.xl },
  item: { marginBottom: space.md },
  link: { marginTop: space.sm, textDecorationLine: "underline" },
});
