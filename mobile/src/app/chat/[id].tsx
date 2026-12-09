import { Stack, useLocalSearchParams } from "expo-router";
import { useEffect, useMemo, useRef } from "react";
import { FlatList, KeyboardAvoidingView, Platform, StyleSheet, Text } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { ChatBubble } from "../../components/ChatBubble.tsx";
import { Composer } from "../../components/Composer.tsx";
import { space, ui } from "../../components/theme.ts";
import { useApp } from "../../state/app.tsx";

const LOCAL_SEQ = Number.MAX_SAFE_INTEGER;

export default function ChatScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const app = useApp();
  const insets = useSafeAreaInsets();
  const list = useRef<FlatList>(null);
  const log = app.store.chats[id];
  const messages = useMemo(() => log?.messages ?? [], [log]);
  const people = useMemo(
    () => [...new Set(messages.flatMap((m) => (m.message.from === "source" && m.message.name ? [m.message.name.replace(/\s+/g, "")] : [])))],
    [messages],
  );
  const lastOwnerIndex = messages.findLastIndex((m) => m.message.from === "owner");
  const { loadChat, markRead } = app;

  useEffect(() => {
    void loadChat(id).catch(() => undefined);
  }, [id, loadChat]);

  useEffect(() => {
    markRead(id);
  }, [id, messages.length, markRead]);

  return (
    <KeyboardAvoidingView style={ui.screen} behavior={Platform.OS === "ios" ? "padding" : undefined} keyboardVerticalOffset={insets.top + 44}>
      <Stack.Screen options={{ title: log?.title ?? id }} />
      <FlatList
        ref={list}
        data={messages}
        keyExtractor={(m) => m.message.id}
        contentContainerStyle={styles.list}
        onContentSizeChange={() => list.current?.scrollToEnd({ animated: false })}
        ListEmptyComponent={<Text style={[ui.muted, styles.empty]}>No messages yet.</Text>}
        renderItem={({ item, index }) => (
          <ChatBubble
            message={item.message}
            me={app.settings.myNames}
            pending={item.seq === LOCAL_SEQ}
            answered={index < lastOwnerIndex}
            onChoice={(choice) => app.send(id, choice)}
          />
        )}
      />
      <Composer people={people} onSend={(text) => app.send(id, text)} />
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  list: { padding: space.md, paddingBottom: space.lg },
  empty: { textAlign: "center", marginTop: space.xl },
});
