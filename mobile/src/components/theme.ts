import { colors, fontSize, radius, space } from "@evo-pet/tokens";
import { StyleSheet } from "react-native";

export { colors, fontSize, radius, space };

export const ui = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.paper },
  pad: { padding: space.lg },
  row: { flexDirection: "row", alignItems: "center" },
  wrap: { flexDirection: "row", flexWrap: "wrap", gap: space.sm },
  title: { fontSize: fontSize.title, fontWeight: "600", color: colors.ink },
  heading: { fontSize: fontSize.heading, fontWeight: "700", color: colors.ink },
  body: { fontSize: fontSize.body, color: colors.ink, lineHeight: 19 },
  muted: { fontSize: fontSize.caption, color: colors.inkMuted },
  section: { fontSize: fontSize.caption, fontWeight: "600", color: colors.inkMuted, textTransform: "uppercase", marginTop: space.xl, marginBottom: space.sm },
  card: { backgroundColor: "#ffffff", borderRadius: radius.note, borderWidth: StyleSheet.hairlineWidth, borderColor: colors.line, padding: space.lg },
  input: {
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.line,
    borderRadius: radius.button,
    paddingHorizontal: space.md,
    paddingVertical: space.sm,
    fontSize: fontSize.body,
    color: colors.ink,
    backgroundColor: "#ffffff",
  },
  listItem: {
    flexDirection: "row",
    alignItems: "center",
    paddingVertical: space.md,
    paddingHorizontal: space.lg,
    backgroundColor: "#ffffff",
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderColor: colors.line,
  },
});
