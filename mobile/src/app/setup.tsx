import { Pip } from "@evo-pet/pip/native";
import { Redirect, useRouter } from "expo-router";
import { useState } from "react";
import { ScrollView, StyleSheet, Text, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { Button } from "../components/Button.tsx";
import { PairForm } from "../components/PairForm.tsx";
import { space, ui } from "../components/theme.ts";
import { useApp } from "../state/app.tsx";

export default function SetupScreen() {
  const app = useApp();
  const router = useRouter();
  const [manual, setManual] = useState(false);
  if (app.credentials) return <Redirect href="/" />;
  return (
    <SafeAreaView style={ui.screen}>
      <ScrollView contentContainerStyle={styles.body} keyboardShouldPersistTaps="handled">
        <View style={styles.hero}>
          <Pip mood="allClear" size={120} />
          <Text style={[ui.heading, styles.center]}>Hi, I'm Pip.</Text>
          <Text style={[ui.body, styles.center]}>
            I keep what your agents and services need from you until it is done. Open Settings, then Devices, in evo-pet on your
            computer and scan the QR code there.
          </Text>
        </View>
        <Button label="Scan the QR code" tone="primary" onPress={() => router.push("/scan")} />
        <Button label={manual ? "Hide" : "Enter the code by hand"} onPress={() => setManual((m) => !m)} style={styles.gap} />
        {manual ? (
          <View style={styles.gap}>
            <PairForm onDone={() => router.replace("/")} />
          </View>
        ) : null}
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  body: { padding: space.xl, gap: space.md },
  hero: { alignItems: "center", gap: space.md, marginVertical: space.xl },
  center: { textAlign: "center" },
  gap: { marginTop: space.sm },
});
