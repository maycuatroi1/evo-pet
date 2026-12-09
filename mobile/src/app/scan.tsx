import { CameraView, useCameraPermissions } from "expo-camera";
import { useRouter } from "expo-router";
import { useRef } from "react";
import { StyleSheet, Text, View } from "react-native";
import { Button } from "../components/Button.tsx";
import { usePairing } from "../components/PairForm.tsx";
import { colors, space, ui } from "../components/theme.ts";
import { parsePairing } from "../lib/pairing.ts";

export default function ScanScreen() {
  const router = useRouter();
  const [permission, requestPermission] = useCameraPermissions();
  const { busy, error, pair } = usePairing(() => router.dismissTo("/"));
  const seen = useRef<string | undefined>(undefined);

  if (!permission) return <View style={ui.screen} />;
  if (!permission.granted) {
    return (
      <View style={[ui.screen, styles.center]}>
        <Text style={[ui.body, styles.text]}>evo-pet needs the camera to read the pairing QR code.</Text>
        <Button label="Allow camera" tone="primary" onPress={() => void requestPermission()} />
      </View>
    );
  }
  return (
    <View style={ui.screen}>
      <CameraView
        style={StyleSheet.absoluteFill}
        facing="back"
        barcodeScannerSettings={{ barcodeTypes: ["qr"] }}
        onBarcodeScanned={
          busy
            ? undefined
            : ({ data }) => {
                if (seen.current === data) return;
                seen.current = data;
                const target = parsePairing(data);
                if (target) void pair(target);
              }
        }
      />
      <View style={styles.overlay}>
        <Text style={styles.hint}>
          {busy ? "Pairing" : error ? error : seen.current && !parsePairing(seen.current) ? "This is not an evo-pet pairing code" : "Point at the QR on the Devices page"}
        </Text>
        {error ? <Button label="Try again" onPress={() => (seen.current = undefined)} /> : null}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  center: { alignItems: "center", justifyContent: "center", padding: space.xl, gap: space.lg },
  text: { textAlign: "center" },
  overlay: { position: "absolute", left: 0, right: 0, bottom: 0, padding: space.xl, gap: space.md, backgroundColor: "#000000aa" },
  hint: { color: "#ffffff", textAlign: "center", fontSize: 15 },
});
