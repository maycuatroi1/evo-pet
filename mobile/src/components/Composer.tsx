import { useState } from "react";
import { Pressable, StyleSheet, Text, TextInput, View } from "react-native";
import { insertMention, mentionQuery } from "../lib/chat.ts";
import { useDictation } from "../native/dictation.ts";
import { Icon } from "./Icon.tsx";
import { colors, space, ui } from "./theme.ts";

export function Composer({ people, onSend }: { people: readonly string[]; onSend: (text: string) => void }) {
  const [text, setText] = useState("");
  const [cursor, setCursor] = useState(0);
  const [base, setBase] = useState("");
  const dictation = useDictation((heard, final) => {
    const next = base ? `${base} ${heard}` : heard;
    setText(next);
    if (final) setBase(next);
  });
  const query = mentionQuery(text, cursor);
  const suggestions = query === undefined ? [] : people.filter((p) => p.toLowerCase().startsWith(query.toLowerCase())).slice(0, 5);

  const send = () => {
    const t = text.trim();
    if (!t) return;
    onSend(t);
    setText("");
    setBase("");
  };

  return (
    <View style={styles.wrap}>
      {suggestions.length > 0 ? (
        <View style={[ui.wrap, styles.suggestions]}>
          {suggestions.map((p) => (
            <Pressable
              key={p}
              accessibilityRole="button"
              accessibilityLabel={`Mention ${p}`}
              style={styles.suggestion}
              onPress={() => {
                const r = insertMention(text, cursor, p);
                setText(r.text);
                setBase(r.text);
                setCursor(r.cursor);
              }}
            >
              <Text style={ui.body}>@{p}</Text>
            </Pressable>
          ))}
        </View>
      ) : null}
      {dictation.error ? <Text style={[ui.muted, { color: colors.urgent }]}>{dictation.error}</Text> : null}
      <View style={[ui.row, styles.row]}>
        <TextInput
          style={[ui.input, styles.input]}
          value={text}
          onChangeText={(t) => {
            setText(t);
            setBase(t);
          }}
          onSelectionChange={(e) => setCursor(e.nativeEvent.selection.end)}
          placeholder="Message"
          placeholderTextColor={colors.inkMuted}
          multiline
          accessibilityLabel="Message"
        />
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={dictation.listening ? "Stop dictation" : "Dictate"}
          onPress={() => void dictation.toggle()}
          style={styles.icon}
        >
          <Icon name="mic" color={dictation.listening ? colors.urgent : colors.inkMuted} />
        </Pressable>
        <Pressable accessibilityRole="button" accessibilityLabel="Send" onPress={send} style={styles.icon}>
          <Icon name="send" color={colors.accent} />
        </Pressable>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { borderTopWidth: StyleSheet.hairlineWidth, borderColor: colors.line, backgroundColor: colors.paper, padding: space.sm },
  row: { gap: space.xs, alignItems: "flex-end" },
  input: { flex: 1, minHeight: 40, maxHeight: 140 },
  icon: { padding: space.sm },
  suggestions: { paddingBottom: space.sm },
  suggestion: { paddingHorizontal: space.md, paddingVertical: space.xs, borderRadius: 999, backgroundColor: "#ffffff", borderWidth: StyleSheet.hairlineWidth, borderColor: colors.line },
});
