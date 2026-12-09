import type { ChatMessage } from "@evo-pet/protocol";
import * as WebBrowser from "expo-web-browser";
import { Pressable, StyleSheet, Text, View } from "react-native";
import { parseMessage } from "../lib/chat.ts";
import { Button } from "./Button.tsx";
import { Icon } from "./Icon.tsx";
import { colors, fontSize, radius, space, ui } from "./theme.ts";

export function ChatBubble({
  message,
  me,
  pending,
  answered,
  onChoice,
}: {
  message: ChatMessage;
  me: readonly string[];
  pending: boolean;
  answered: boolean;
  onChoice: (choice: string) => void;
}) {
  const mine = message.from === "owner";
  const { segments, choices } = parseMessage(message.text, me);
  const files = segments.filter((s) => s.type === "file");
  return (
    <View style={[styles.wrap, mine ? styles.mineWrap : styles.theirsWrap]}>
      {!mine && message.name ? <Text style={[ui.muted, styles.name]}>{message.name}</Text> : null}
      <View style={[styles.bubble, mine ? styles.mine : styles.theirs]}>
        <Text style={[ui.body, mine && styles.mineText]}>
          {segments.map((s, i) => {
            if (s.type === "text") return s.text;
            if (s.type === "mention") {
              return (
                <Text key={i} style={[styles.mention, s.me && styles.mentionMe]}>
                  @{s.name}
                </Text>
              );
            }
            if (s.type === "link") {
              return (
                <Text key={i} style={styles.link} onPress={() => void WebBrowser.openBrowserAsync(s.url)} accessibilityRole="link">
                  {s.label}
                </Text>
              );
            }
            return (
              <Text key={i} style={styles.link} onPress={() => void WebBrowser.openBrowserAsync(s.url)} accessibilityRole="link">
                {s.name}
              </Text>
            );
          })}
        </Text>
        {files.map((f, i) =>
          f.type === "file" ? (
            <Pressable
              key={`f${i}`}
              accessibilityRole="link"
              accessibilityLabel={`Open file ${f.name}`}
              onPress={() => void WebBrowser.openBrowserAsync(f.url)}
              style={[ui.row, styles.file]}
            >
              <Icon name="file" color={colors.ink} size={18} />
              <Text style={[ui.body, styles.fileName]} numberOfLines={1}>
                {f.name}
              </Text>
            </Pressable>
          ) : null,
        )}
      </View>
      {choices.length > 0 ? (
        <View style={[ui.wrap, styles.choices]}>
          {choices.map((c) => (
            <Button key={c} label={c} disabled={answered} onPress={() => onChoice(c)} />
          ))}
        </View>
      ) : null}
      <Text style={[ui.muted, styles.time]}>
        {pending ? "Waiting to send" : new Date(message.sent_at).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { marginVertical: space.xs, maxWidth: "85%" },
  mineWrap: { alignSelf: "flex-end", alignItems: "flex-end" },
  theirsWrap: { alignSelf: "flex-start", alignItems: "flex-start" },
  name: { marginBottom: 2, marginLeft: space.sm },
  bubble: { borderRadius: radius.note + 4, paddingHorizontal: space.md, paddingVertical: space.sm },
  mine: { backgroundColor: colors.accent },
  theirs: { backgroundColor: "#ffffff", borderWidth: StyleSheet.hairlineWidth, borderColor: colors.line },
  mineText: { color: "#ffffff" },
  mention: { fontWeight: "700", color: colors.accent },
  mentionMe: { backgroundColor: colors.note.decide, color: colors.ink },
  link: { textDecorationLine: "underline" },
  file: { gap: space.sm, marginTop: space.sm, padding: space.sm, borderRadius: radius.button, backgroundColor: colors.paper },
  fileName: { flexShrink: 1 },
  choices: { marginTop: space.sm },
  time: { marginTop: 2, fontSize: fontSize.caption },
});
