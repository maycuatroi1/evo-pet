import { Stack, useLocalSearchParams, useRouter } from "expo-router";
import * as WebBrowser from "expo-web-browser";
import { StyleSheet, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Button } from "../../components/Button.tsx";
import { space, ui } from "../../components/theme.ts";
import { VisualFrame } from "../../components/VisualFrame.tsx";
import { useApp } from "../../state/app.tsx";

export default function VisualScreen() {
  const { key } = useLocalSearchParams<{ key: string }>();
  const app = useApp();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const view = app.store.notes[key];
  return (
    <View style={[ui.screen, { paddingBottom: insets.bottom }]}>
      <Stack.Screen options={{ title: view?.note.title ?? "", headerLeft: () => <Button label="Close" onPress={() => router.back()} /> }} />
      {view ? <VisualFrame note={view.note} /> : <Text style={[ui.body, styles.gone]}>This visual is no longer on the relay.</Text>}
      {view?.note.link ? (
        <View style={styles.bar}>
          <Button label="Open in browser" onPress={() => void WebBrowser.openBrowserAsync(view.note.link!)} />
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  gone: { textAlign: "center", marginTop: space.xl },
  bar: { padding: space.md },
});
