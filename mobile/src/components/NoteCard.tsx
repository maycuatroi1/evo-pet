import { useRouter } from "expo-router";
import * as WebBrowser from "expo-web-browser";
import { useState } from "react";
import { Platform, Pressable, StyleSheet, Text, TextInput, View } from "react-native";
import { liveActivities } from "../../modules/live-activity/index.ts";
import { answerLabel, stepProgress, type CardStatus } from "../lib/lifecycle.ts";
import { liveKind } from "../lib/surfaces.ts";
import type { NoteView } from "../lib/types.ts";
import { useDictation } from "../native/dictation.ts";
import { useApp } from "../state/app.tsx";
import { Button } from "./Button.tsx";
import { Icon } from "./Icon.tsx";
import { colors, fontSize, radius, space, ui } from "./theme.ts";
import { VisualFrame } from "./VisualFrame.tsx";

const KIND_LABEL = { decide: "Decide", do: "Do", step: "Step", visual: "Visual", fyi: "FYI" } as const;
const STEP_MARK = { pending: "○", running: "◐", done: "●", failed: "✕", skipped: "–" } as const;

function minutesToTomorrowMorning(now: number): number {
  const d = new Date(now);
  d.setDate(d.getDate() + 1);
  d.setHours(9, 0, 0, 0);
  return Math.round((d.getTime() - now) / 60_000);
}

function StatusLine({ view, status, onUndo, onDismiss }: { view: NoteView; status: CardStatus; onUndo: () => void; onDismiss: () => void }) {
  switch (status.kind) {
    case "open":
      return null;
    case "undo":
      return (
        <View style={[styles.status, styles.statusSending]}>
          <Text style={styles.statusText}>
            Sending "{answerLabel(view, status.answer)}" in {Math.ceil(status.remainingMs / 1000)}s
          </Text>
          <Button label="Undo" onPress={onUndo} />
        </View>
      );
    case "queued":
      return (
        <View style={[styles.status, styles.statusQueued]}>
          <Text style={styles.statusText}>Offline: "{answerLabel(view, status.answer)}" goes when you are back online</Text>
        </View>
      );
    case "sending":
      return (
        <View style={[styles.status, styles.statusSending]}>
          <Text style={styles.statusText}>Sending "{answerLabel(view, status.answer)}"</Text>
        </View>
      );
    case "sent":
      return (
        <View style={[styles.status, styles.statusSent]}>
          <Text style={styles.statusText}>Sent: {answerLabel(view, status.answer)}</Text>
        </View>
      );
    case "failed":
      return (
        <View style={[styles.status, styles.statusClosed]}>
          <Text style={styles.statusText}>Could not deliver "{answerLabel(view, status.answer)}" to the source</Text>
        </View>
      );
    case "answered_elsewhere":
      return (
        <View style={[styles.status, styles.statusClosed]}>
          <Text style={styles.statusText}>Answered elsewhere{status.text ? `: ${status.text}` : ""}</Text>
          <Button label="Dismiss" onPress={onDismiss} />
        </View>
      );
    case "closed_by_hub":
      return (
        <View style={[styles.status, styles.statusClosed]}>
          <Text style={styles.statusText}>
            {status.reason === "expired" ? "Expired" : status.reason === "cancelled" ? "Cancelled" : "Closed by the hub"}
            {status.text ? `: ${status.text}` : ""}
          </Text>
          <Button label="Dismiss" onPress={onDismiss} />
        </View>
      );
  }
}

function ReplyBox({ onSend }: { onSend: (text: string) => void }) {
  const [text, setText] = useState("");
  const dictation = useDictation((heard) => setText(heard));
  const send = () => {
    const t = text.trim();
    if (!t) return;
    onSend(t);
    setText("");
  };
  return (
    <View style={styles.reply}>
      <TextInput
        style={[ui.input, styles.replyInput]}
        value={text}
        onChangeText={setText}
        placeholder="Reply in words"
        placeholderTextColor={colors.inkMuted}
        multiline
        accessibilityLabel="Reply in words"
      />
      <Pressable accessibilityRole="button" accessibilityLabel={dictation.listening ? "Stop dictation" : "Dictate"} onPress={dictation.toggle} style={styles.iconButton}>
        <Icon name="mic" color={dictation.listening ? colors.urgent : colors.inkMuted} />
      </Pressable>
      <Pressable accessibilityRole="button" accessibilityLabel="Send reply" onPress={send} style={styles.iconButton}>
        <Icon name="send" color={colors.accent} />
      </Pressable>
    </View>
  );
}

export function NoteCard({ view, compact }: { view: NoteView; compact?: boolean }) {
  const app = useApp();
  const router = useRouter();
  const [snoozing, setSnoozing] = useState(false);
  const [replying, setReplying] = useState(false);
  const { note } = view;
  const status = app.statusOf(view);
  const settled = status.kind !== "open";
  const closed = status.kind === "answered_elsewhere" || status.kind === "closed_by_hub";
  const sourceName = note.source ?? view.source?.name;
  const sourceId = view.source?.id;
  const muted = sourceId ? app.settings.mutedSources.includes(sourceId) : false;
  const progress = note.kind === "step" ? stepProgress(view) : undefined;

  const toggleMute = () => {
    if (!sourceId) return;
    app.updateSettings({ mutedSources: muted ? app.settings.mutedSources.filter((s) => s !== sourceId) : [...app.settings.mutedSources, sourceId] });
  };

  return (
    <View
      style={[styles.card, { backgroundColor: colors.note[note.kind] }, note.urgent && styles.urgent]}
      accessibilityLabel={`${KIND_LABEL[note.kind]} note${note.urgent ? ", urgent" : ""}: ${note.title}`}
    >
      <View style={[ui.row, styles.meta]}>
        <Text style={styles.kind}>{KIND_LABEL[note.kind]}</Text>
        {note.urgent ? <Text style={styles.urgentBadge}>Urgent</Text> : null}
        {sourceName ? (
          <Text style={[ui.muted, styles.source]} numberOfLines={1}>
            {sourceName}
          </Text>
        ) : null}
        {note.due ? <Text style={ui.muted}>due {new Date(note.due).toLocaleString()}</Text> : null}
      </View>
      <Text style={styles.title}>{note.title}</Text>
      {note.body && note.kind !== "visual" && !compact ? <Text style={[ui.body, styles.body]}>{note.body}</Text> : null}

      {note.kind === "decide" && note.options && !settled ? (
        <View style={[ui.wrap, styles.block]}>
          {note.options.map((o) => (
            <Button
              key={o.id}
              label={o.id === note.recommended ? `${o.label} (recommended)` : o.label}
              tone={o.id === note.recommended ? "recommended" : "plain"}
              onPress={() => app.answer(note.key, { option: o.id })}
            />
          ))}
        </View>
      ) : null}

      {progress && note.steps ? (
        <View style={styles.block}>
          <Text style={ui.muted}>
            {progress.done}/{progress.total}
            {progress.current ? `: ${progress.current}` : ""}
          </Text>
          {!compact
            ? note.steps.map((s) => (
                <View key={s.id} style={[ui.row, styles.step]}>
                  <Text style={[styles.stepMark, s.status === "failed" && { color: colors.urgent }]}>{STEP_MARK[s.status]}</Text>
                  <Text style={ui.body}>{s.label}</Text>
                  {view.step_details?.[s.id] ? <Text style={[ui.muted, styles.stepDetail]}>{view.step_details[s.id]}</Text> : null}
                </View>
              ))
            : null}
        </View>
      ) : null}

      {note.kind === "visual" && !compact ? (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Expand visual"
          onPress={() => router.push({ pathname: "/visual/[key]", params: { key: note.key } })}
          style={styles.preview}
        >
          <VisualFrame note={note} interactive={false} />
        </Pressable>
      ) : null}

      {replying && !settled ? (
        <ReplyBox
          onSend={(text) => {
            app.answer(note.key, { text });
            setReplying(false);
          }}
        />
      ) : null}

      <StatusLine view={view} status={status} onUndo={() => app.undo(note.key)} onDismiss={() => app.dismiss(note.key)} />

      {!closed ? (
        <View style={[ui.wrap, styles.block]}>
          {note.kind === "do" && !settled ? <Button label="Done" tone="primary" onPress={() => app.markDone(note.key)} /> : null}
          {note.kind !== "do" && note.kind !== "decide" ? <Button label="Done" onPress={() => app.markDone(note.key)} /> : null}
          {note.kind === "decide" && status.kind === "sent" ? <Button label="Done" onPress={() => app.markDone(note.key)} /> : null}
          {note.reply && !settled && note.kind !== "do" ? <Button label={replying ? "Cancel" : "Reply"} onPress={() => setReplying((r) => !r)} /> : null}
          {note.kind === "visual" ? (
            <Button label="Expand" onPress={() => router.push({ pathname: "/visual/[key]", params: { key: note.key } })} />
          ) : null}
          {liveKind(view) && !settled && Platform.OS === "ios" && liveActivities.isSupported() ? (
            <Button
              label="Lock Screen"
              onPress={() => void app.startLiveActivity(note.key)}
              accessibilityHint={note.kind === "step" ? "Shows this plan's progress as a Live Activity" : "Shows this choice with its options on the Lock Screen"}
            />
          ) : null}
          {note.link ? (
            <Button label={note.kind === "step" ? "Open run" : note.kind === "visual" ? "Open in browser" : "Open link"} onPress={() => void WebBrowser.openBrowserAsync(note.link!)} />
          ) : null}
          {view.state !== "snoozed" ? <Button label="Snooze" onPress={() => setSnoozing((s) => !s)} /> : null}
          {sourceId ? <Button label={muted ? "Unmute source" : "Mute source"} onPress={toggleMute} /> : null}
        </View>
      ) : null}

      {snoozing ? (
        <View style={[ui.wrap, styles.block]}>
          {[
            { label: "15 min", minutes: 15 },
            { label: "1 hour", minutes: 60 },
            { label: "Tomorrow 9:00", minutes: minutesToTomorrowMorning(app.now) },
          ].map((o) => (
            <Button
              key={o.label}
              label={o.label}
              onPress={() => {
                app.snooze(note.key, o.minutes);
                setSnoozing(false);
              }}
            />
          ))}
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  card: { borderRadius: radius.note, padding: space.lg, borderWidth: StyleSheet.hairlineWidth, borderColor: colors.line, shadowColor: "#000", shadowOpacity: 0.08, shadowRadius: 8, shadowOffset: { width: 0, height: 3 }, elevation: 3 },
  urgent: { borderColor: colors.urgent, borderWidth: 2 },
  meta: { gap: space.sm, marginBottom: space.xs },
  kind: { fontSize: fontSize.caption, fontWeight: "700", color: colors.ink, textTransform: "uppercase" },
  urgentBadge: { fontSize: fontSize.caption, fontWeight: "700", color: "#ffffff", backgroundColor: colors.urgent, borderRadius: radius.pill, paddingHorizontal: space.sm, overflow: "hidden" },
  source: { flexShrink: 1 },
  title: { fontSize: fontSize.heading, fontWeight: "700", color: colors.ink },
  body: { marginTop: space.sm },
  block: { marginTop: space.md },
  step: { gap: space.sm, paddingVertical: 2 },
  stepMark: { width: 16, textAlign: "center", color: colors.ink },
  stepDetail: { flexShrink: 1 },
  preview: { marginTop: space.md, height: 180, borderRadius: radius.button, overflow: "hidden", backgroundColor: "#ffffff" },
  reply: { marginTop: space.md, flexDirection: "row", alignItems: "flex-end", gap: space.xs },
  replyInput: { flex: 1, minHeight: 40, maxHeight: 120 },
  iconButton: { padding: space.sm },
  status: { marginTop: space.md, borderRadius: radius.button, padding: space.sm, flexDirection: "row", alignItems: "center", gap: space.sm },
  statusText: { flex: 1, fontSize: fontSize.body, color: colors.ink },
  statusSending: { backgroundColor: "#ffffffcc" },
  statusQueued: { backgroundColor: "#fff4d6" },
  statusSent: { backgroundColor: "#e3f6ea" },
  statusClosed: { backgroundColor: "#f1f1f4" },
});
