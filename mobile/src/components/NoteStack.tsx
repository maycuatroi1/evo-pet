import { useState } from "react";
import { StyleSheet, Text, View } from "react-native";
import type { NoteView } from "../lib/types.ts";
import { Button } from "./Button.tsx";
import { NoteCard } from "./NoteCard.tsx";
import { colors, radius, space, ui } from "./theme.ts";

const PEEK = 2;
const PEEK_OFFSET = 8;

export function NoteStack({ notes }: { notes: NoteView[] }) {
  const [index, setIndex] = useState(0);
  if (notes.length === 0) return null;
  const at = Math.min(index, notes.length - 1);
  const top = notes[at]!;
  const behind = Math.min(PEEK, notes.length - at - 1);
  return (
    <View>
      <View style={{ paddingBottom: behind * PEEK_OFFSET }}>
        {Array.from({ length: behind }, (_, i) => {
          const depth = behind - i;
          const view = notes[at + depth]!;
          return (
            <View
              key={view.note.key}
              style={[
                styles.ghost,
                { backgroundColor: colors.note[view.note.kind], top: depth * PEEK_OFFSET, left: depth * 6, right: depth * 6, opacity: 1 - depth * 0.2 },
              ]}
            />
          );
        })}
        <NoteCard key={top.note.key} view={top} />
      </View>
      {notes.length > 1 ? (
        <View style={[ui.row, styles.pager]}>
          <Button label="Previous" disabled={at === 0} onPress={() => setIndex(at - 1)} />
          <Text style={ui.muted} accessibilityLiveRegion="polite">
            {at + 1} of {notes.length}
          </Text>
          <Button label="Next" disabled={at >= notes.length - 1} onPress={() => setIndex(at + 1)} />
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  ghost: { position: "absolute", bottom: 0, borderRadius: radius.note, borderWidth: StyleSheet.hairlineWidth, borderColor: colors.line },
  pager: { justifyContent: "space-between", marginTop: space.md },
});
