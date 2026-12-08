import { useRouter } from "expo-router";
import { useCallback, useEffect, useState } from "react";
import { Alert, ScrollView, StyleSheet, Text, View } from "react-native";
import QRCode from "react-native-qrcode-svg";
import { Button } from "../../components/Button.tsx";
import { colors, space, ui } from "../../components/theme.ts";
import { pairingUri } from "../../lib/pairing.ts";
import type { Device, PairingCode } from "../../lib/types.ts";
import { useApp } from "../../state/app.tsx";

export default function DevicesSettings() {
  const app = useApp();
  const router = useRouter();
  const { client, credentials } = app;
  const [devices, setDevices] = useState<Device[]>([]);
  const [code, setCode] = useState<PairingCode>();
  const [error, setError] = useState<string>();

  const load = useCallback(async () => {
    if (!client) return;
    try {
      setDevices(await client.devices());
      setError(undefined);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  }, [client]);

  useEffect(() => {
    void load();
  }, [load]);

  const newCode = async () => {
    if (!client) return;
    try {
      setCode(await client.pairingCode());
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  };

  const remove = (d: Device) =>
    Alert.alert(`Remove ${d.name}?`, "It stops getting notes until it is paired again.", [
      { text: "Cancel", style: "cancel" },
      { text: "Remove", style: "destructive", onPress: () => void client?.deleteDevice(d.id).then(load, (e: Error) => setError(e.message)) },
    ]);

  const unpair = () =>
    Alert.alert("Unpair this phone?", "Notes and chats leave this phone. Pair again with a new QR code.", [
      { text: "Cancel", style: "cancel" },
      {
        text: "Unpair",
        style: "destructive",
        onPress: () =>
          void app.unpair().then(
            () => router.replace("/setup"),
            (e: Error) => setError(e.message),
          ),
      },
    ]);

  return (
    <ScrollView style={ui.screen}>
      {error ? <Text style={[ui.body, styles.error]}>{error}</Text> : null}
      <Text style={[ui.section, styles.inset]}>Paired devices</Text>
      {devices.map((d) => {
        const me = d.id === credentials?.deviceId;
        return (
          <View key={d.id} style={ui.listItem}>
            <View style={styles.flex}>
              <Text style={ui.body}>
                {d.name}
                {me ? " (this phone)" : ""}
              </Text>
              <Text style={ui.muted}>
                {d.platform}
                {d.push ? ", push on" : ""}
                {d.last_seen_at ? `, seen ${new Date(d.last_seen_at).toLocaleString()}` : ""}
              </Text>
            </View>
            {me ? null : <Button label="Remove" onPress={() => remove(d)} />}
          </View>
        );
      })}

      <Text style={[ui.section, styles.inset]}>Pair another device</Text>
      <View style={[styles.inset, styles.pair]}>
        {code && credentials ? (
          <>
            <View style={styles.qr}>
              <QRCode value={pairingUri({ relay: credentials.relay, code: code.code })} size={200} backgroundColor="#ffffff" color={colors.ink} />
            </View>
            <Text style={[ui.heading, styles.code]} selectable>
              {code.code}
            </Text>
            <Text style={[ui.muted, styles.center]}>Works once, until {new Date(code.expires_at).toLocaleTimeString()}.</Text>
          </>
        ) : null}
        <Button label={code ? "New code" : "Show a pairing QR"} tone="primary" onPress={() => void newCode()} />
      </View>

      <Text style={[ui.section, styles.inset]}>This phone</Text>
      <View style={[styles.inset, styles.pair]}>
        <Button label="Unpair this phone" tone="danger" onPress={unpair} />
      </View>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  inset: { marginHorizontal: space.lg },
  pair: { gap: space.md, alignItems: "stretch", marginBottom: space.lg },
  qr: { alignSelf: "center", padding: space.md, backgroundColor: "#ffffff", borderRadius: 8 },
  code: { textAlign: "center", letterSpacing: 4 },
  center: { textAlign: "center" },
  error: { color: colors.urgent, padding: space.lg },
});
