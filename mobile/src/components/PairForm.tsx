import { useState } from "react";
import { StyleSheet, Text, TextInput, View } from "react-native";
import { RelayError, normalizeRelayUrl } from "../lib/api.ts";
import { isPairingCode, normalizeCode, type PairingTarget } from "../lib/pairing.ts";
import { defaultDeviceName, useApp } from "../state/app.tsx";
import { Button } from "./Button.tsx";
import { colors, space, ui } from "./theme.ts";

export function pairingError(e: unknown): string {
  if (e instanceof RelayError) return e.status === 404 ? "This code is unknown, used or expired. Make a new one on the Devices page." : e.message;
  return e instanceof Error ? e.message : String(e);
}

export function usePairing(onDone: () => void) {
  const app = useApp();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  const pair = async (target: PairingTarget, name = defaultDeviceName()) => {
    setBusy(true);
    setError(undefined);
    try {
      await app.pair(target, name);
      onDone();
    } catch (e) {
      setError(pairingError(e));
    } finally {
      setBusy(false);
    }
  };
  return { busy, error, pair };
}

export function PairForm({ onDone }: { onDone: () => void }) {
  const [relay, setRelay] = useState("");
  const [code, setCode] = useState("");
  const [name, setName] = useState(defaultDeviceName());
  const { busy, error, pair } = usePairing(onDone);
  const ready = relay.trim().length > 0 && isPairingCode(code) && name.trim().length > 0;
  const submit = () => {
    let url: string;
    try {
      url = normalizeRelayUrl(relay);
    } catch {
      return;
    }
    void pair({ relay: url, code: normalizeCode(code) }, name.trim());
  };
  return (
    <View style={styles.form}>
      <Text style={ui.muted}>Relay address</Text>
      <TextInput style={ui.input} value={relay} onChangeText={setRelay} placeholder="https://pet.example.com" autoCapitalize="none" autoCorrect={false} keyboardType="url" />
      <Text style={ui.muted}>Pairing code</Text>
      <TextInput style={ui.input} value={code} onChangeText={setCode} placeholder="8 characters" autoCapitalize="characters" autoCorrect={false} maxLength={10} />
      <Text style={ui.muted}>This device's name</Text>
      <TextInput style={ui.input} value={name} onChangeText={setName} />
      {error ? <Text style={[ui.body, { color: colors.urgent }]}>{error}</Text> : null}
      <Button label={busy ? "Pairing" : "Pair"} tone="primary" disabled={!ready || busy} onPress={submit} />
    </View>
  );
}

const styles = StyleSheet.create({
  form: { gap: space.sm },
});
