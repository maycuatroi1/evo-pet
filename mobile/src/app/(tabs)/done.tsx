import { FlatList, StyleSheet, Text, View } from "react-native";
import { Button } from "../../components/Button.tsx";
import { space, ui } from "../../components/theme.ts";
import { answerLabel } from "../../lib/lifecycle.ts";
import type { NoteView } from "../../lib/types.ts";
import { useApp } from "../../state/app.tsx";

function outcome(v: NoteView): string {
  if (v.closed?.reason === "answered_elsewhere") return "Answered elsewhere";
  if (v.closed) return v.closed.reason === "expired" ? "Expired" : v.closed.reason === "cancelled" ? "Cancelled" : "Closed by the hub";
  if (v.answer) return `Answered: ${answerLabel(v, v.answer)}`;
  return "Done";
}

export default function DoneScreen() {
  const app = useApp();
  return (
    <FlatList
      style={ui.screen}
      data={app.done}
      keyExtractor={(v) => v.note.key}
      ListEmptyComponent={<Text style={[ui.body, styles.empty]}>Done notes land here.</Text>}
      renderItem={({ item }) => (
        <View style={[ui.listItem, styles.item]}>
          <View style={styles.text}>
            <Text style={ui.title} numberOfLines={2}>
              {item.note.title}
            </Text>
            <Text style={ui.muted}>
              {outcome(item)}, {new Date(item.updated_at).toLocaleString()}
            </Text>
          </View>
          {item.state === "done" ? <Button label="Reopen" onPress={() => app.reopen(item.note.key)} /> : null}
        </View>
      )}
    />
  );
}

const styles = StyleSheet.create({
  empty: { textAlign: "center", marginTop: space.xl },
  item: { gap: space.md },
  text: { flex: 1 },
});
