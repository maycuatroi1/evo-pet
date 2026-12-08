import { useRouter } from "expo-router";
import { FlatList, Pressable, StyleSheet, Text, View } from "react-native";
import { colors, radius, space, ui } from "../../components/theme.ts";
import { unread } from "../../lib/store.ts";
import { useApp } from "../../state/app.tsx";

export default function ChatsScreen() {
  const app = useApp();
  const router = useRouter();
  const chats = Object.entries(app.store.chats)
    .map(([id, log]) => ({ id, log, last: log.messages.at(-1) }))
    .sort((a, b) => (b.last?.message.sent_at ?? "").localeCompare(a.last?.message.sent_at ?? ""));
  return (
    <FlatList
      style={ui.screen}
      data={chats}
      keyExtractor={(c) => c.id}
      ListEmptyComponent={<Text style={[ui.body, styles.empty]}>Chats from your sources show up here.</Text>}
      renderItem={({ item }) => {
        const count = unread(item.log);
        const name = item.log.title ?? item.id;
        return (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={`Chat ${name}${count ? `, ${count} unread` : ""}`}
            onPress={() => router.push({ pathname: "/chat/[id]", params: { id: item.id } })}
            style={ui.listItem}
          >
            <View style={styles.text}>
              <Text style={ui.title} numberOfLines={1}>
                {name}
              </Text>
              <Text style={ui.muted} numberOfLines={1}>
                {item.last ? `${item.last.message.from === "owner" ? "You" : (item.last.message.name ?? "Source")}: ${item.last.message.text}` : ""}
              </Text>
            </View>
            {count > 0 ? <Text style={styles.badge}>{count}</Text> : null}
          </Pressable>
        );
      }}
    />
  );
}

const styles = StyleSheet.create({
  empty: { textAlign: "center", marginTop: space.xl },
  text: { flex: 1 },
  badge: { color: "#ffffff", backgroundColor: colors.accent, borderRadius: radius.pill, paddingHorizontal: space.sm, overflow: "hidden", fontWeight: "700" },
});
