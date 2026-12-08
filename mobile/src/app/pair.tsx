import { Redirect, useLocalSearchParams, useRouter } from "expo-router";
import { useEffect, useRef } from "react";
import { StyleSheet, Text, View } from "react-native";
import { Button } from "../components/Button.tsx";
import { usePairing } from "../components/PairForm.tsx";
import { colors, space, ui } from "../components/theme.ts";
import { pairingUri, parsePairing } from "../lib/pairing.ts";
import { useApp } from "../state/app.tsx";

export default function PairLinkScreen() {
  const params = useLocalSearchParams<{ relay?: string; code?: string }>();
  const app = useApp();
  const router = useRouter();
  const target = params.relay && params.code ? parsePairing(pairingUri({ relay: params.relay, code: params.code })) : undefined;
  const { busy, error, pair } = usePairing(() => router.replace("/"));
  const started = useRef(false);

  useEffect(() => {
    if (!target || app.credentials || started.current) return;
    started.current = true;
    void pair(target);
  }, [target, app.credentials, pair]);

  if (app.credentials && !started.current) {
    return (
      <View style={[ui.screen, styles.center]}>
        <Text style={[ui.body, styles.text]}>This phone is already paired with {app.credentials.relay}. Unpair it in Settings, Devices first.</Text>
        <Button label="Back" onPress={() => router.replace("/")} />
      </View>
    );
  }
  if (!target) return <Redirect href="/setup" />;
  return (
    <View style={[ui.screen, styles.center]}>
      <Text style={[ui.body, styles.text, error ? { color: colors.urgent } : null]}>{error ?? `Pairing with ${target.relay}`}</Text>
      {error ? <Button label="Back" onPress={() => router.replace("/setup")} /> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  center: { alignItems: "center", justifyContent: "center", padding: space.xl, gap: space.lg },
  text: { textAlign: "center" },
});
