import { Pressable, StyleSheet, Text, type StyleProp, type ViewStyle } from "react-native";
import { colors, fontSize, radius, space } from "./theme.ts";

export type ButtonTone = "primary" | "plain" | "danger" | "recommended";

export function Button({
  label,
  onPress,
  tone = "plain",
  disabled,
  style,
  accessibilityHint,
}: {
  label: string;
  onPress: () => void;
  tone?: ButtonTone;
  disabled?: boolean;
  style?: StyleProp<ViewStyle>;
  accessibilityHint?: string;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityHint={accessibilityHint}
      accessibilityState={{ disabled }}
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => [styles.base, styles[tone], pressed && styles.pressed, disabled && styles.disabled, style]}
    >
      <Text style={[styles.label, (tone === "primary" || tone === "recommended" || tone === "danger") && styles.inverse]}>{label}</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  base: { borderRadius: radius.button, paddingHorizontal: space.md, paddingVertical: space.sm, minHeight: 36, justifyContent: "center" },
  plain: { backgroundColor: "#ffffff", borderWidth: StyleSheet.hairlineWidth, borderColor: colors.line },
  primary: { backgroundColor: colors.accent },
  recommended: { backgroundColor: colors.ink },
  danger: { backgroundColor: colors.urgent },
  pressed: { opacity: 0.7 },
  disabled: { opacity: 0.4 },
  label: { fontSize: fontSize.body, fontWeight: "600", color: colors.ink, textAlign: "center" },
  inverse: { color: "#ffffff" },
});
