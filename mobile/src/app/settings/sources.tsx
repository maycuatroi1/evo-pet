import * as Clipboard from "expo-clipboard";
import { useCallback, useEffect, useState } from "react";
import { Alert, ScrollView, StyleSheet, Switch, Text, TextInput, View } from "react-native";
import { Button } from "../../components/Button.tsx";
import { colors, space, ui } from "../../components/theme.ts";
import type { CreatedSource, Source } from "../../lib/types.ts";
import { useApp } from "../../state/app.tsx";

function Secret({ label, value }: { label: string; value: string }) {
  return (
    <View style={styles.secret}>
      <Text style={ui.muted}>{label}</Text>
      <Text style={[ui.body, styles.mono]} selectable>
        {value}
      </Text>
      <Button label={`Copy ${label.toLowerCase()}`} onPress={() => void Clipboard.setStringAsync(value)} />
    </View>
  );
}

export default function SourcesSettings() {
  const app = useApp();
  const { client } = app;
  const [sources, setSources] = useState<Source[]>([]);
  const [error, setError] = useState<string>();
  const [name, setName] = useState("");
  const [inbound, setInbound] = useState("");
  const [created, setCreated] = useState<CreatedSource>();

  const load = useCallback(async () => {
    if (!client) return;
    try {
      setSources(await client.sources());
      setError(undefined);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  }, [client]);

  useEffect(() => {
    void load();
  }, [load]);

  const muted = new Set(app.settings.mutedSources);
  const toggle = (id: string, on: boolean) =>
    app.updateSettings({ mutedSources: on ? app.settings.mutedSources.filter((s) => s !== id) : [...app.settings.mutedSources, id] });

  const add = async () => {
    if (!client || !name.trim()) return;
    try {
      setCreated(await client.createSource(name.trim(), inbound.trim() || undefined));
      setName("");
      setInbound("");
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  };

  const remove = (s: Source) =>
    Alert.alert(`Remove ${s.name}?`, "Its token stops working and its notes stay.", [
      { text: "Cancel", style: "cancel" },
      { text: "Remove", style: "destructive", onPress: () => void client?.deleteSource(s.id).then(load, (e: Error) => setError(e.message)) },
    ]);

  return (
    <ScrollView style={ui.screen} keyboardShouldPersistTaps="handled">
      {error ? <Text style={[ui.body, styles.error]}>{error}</Text> : null}
      <Text style={[ui.section, styles.inset]}>Sources</Text>
      {sources.map((s) => (
        <View key={s.id} style={ui.listItem}>
          <View style={styles.flex}>
            <Text style={ui.body}>{s.name}</Text>
            <Text style={ui.muted}>{s.kind}{s.inbound_url ? `, chat to ${new URL(s.inbound_url).host}` : ""}</Text>
          </View>
          <Switch accessibilityLabel={`Notes from ${s.name} on screen`} value={!muted.has(s.id)} onValueChange={(on) => toggle(s.id, on)} />
          <Button label="Remove" onPress={() => remove(s)} style={styles.remove} />
        </View>
      ))}
      {sources.length === 0 && !error ? <Text style={[ui.muted, styles.inset]}>No sources yet.</Text> : null}

      <Text style={[ui.section, styles.inset]}>Add a source</Text>
      <View style={[styles.inset, styles.form]}>
        <TextInput style={ui.input} value={name} onChangeText={setName} placeholder="Name" />
        <TextInput style={ui.input} value={inbound} onChangeText={setInbound} placeholder="Chat webhook URL (optional)" autoCapitalize="none" keyboardType="url" />
        <Button label="Add" tone="primary" disabled={!name.trim()} onPress={() => void add()} />
      </View>

      {created ? (
        <View style={[ui.card, styles.inset, styles.created]}>
          <Text style={ui.title}>{created.source.name} is ready</Text>
          <Text style={ui.muted}>These are shown once. The token sends notes; the secret checks the signature of answers.</Text>
          <Secret label="Token" value={created.token} />
          <Secret label="Secret" value={created.secret} />
          <Button label="Hide" onPress={() => setCreated(undefined)} />
        </View>
      ) : null}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  inset: { marginHorizontal: space.lg },
  form: { gap: space.sm },
  remove: { marginLeft: space.sm },
  error: { color: colors.urgent, padding: space.lg },
  created: { marginVertical: space.lg, gap: space.sm },
  secret: { gap: space.xs },
  mono: { fontFamily: "Courier" },
});
