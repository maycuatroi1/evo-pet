import * as Notifications from "expo-notifications";
import { Platform } from "react-native";
import type { PushTokens } from "../lib/types.ts";

export type PushPayload =
  | { type: "note"; key: string; kind?: string; urgent: boolean }
  | { type: "message"; chat: string; id?: string };

export const ACTION_DONE = "done";
export const ACTION_REPLY = "reply";
export const ACTION_OPEN = "open";

export function payloadOf(request: Notifications.NotificationRequest): PushPayload | undefined {
  const data = (request.content.data ?? {}) as Record<string, unknown>;
  const trigger = request.trigger as { payload?: Record<string, unknown> } | null;
  const raw = (data.evo_pet ?? trigger?.payload?.evo_pet ?? data) as Record<string, unknown>;
  if (raw.type === "note" && typeof raw.key === "string") {
    return { type: "note", key: raw.key, kind: typeof raw.kind === "string" ? raw.kind : undefined, urgent: raw.urgent === true || raw.urgent === "true" };
  }
  if (raw.type === "message" && typeof raw.chat === "string") {
    return { type: "message", chat: raw.chat, id: typeof raw.id === "string" ? raw.id : undefined };
  }
  return undefined;
}

export async function setupNotificationKinds(): Promise<void> {
  if (Platform.OS === "android") {
    await Notifications.setNotificationChannelAsync("urgent", {
      name: "Urgent notes",
      importance: Notifications.AndroidImportance.MAX,
      bypassDnd: false,
    });
    await Notifications.setNotificationChannelAsync("notes", { name: "Notes", importance: Notifications.AndroidImportance.DEFAULT });
    await Notifications.setNotificationChannelAsync("chat", { name: "Chats", importance: Notifications.AndroidImportance.HIGH });
  }
  const reply: Notifications.NotificationAction = {
    identifier: ACTION_REPLY,
    buttonTitle: "Reply",
    textInput: { submitButtonTitle: "Send", placeholder: "Reply" },
    options: { opensAppToForeground: false },
  };
  const open: Notifications.NotificationAction = { identifier: ACTION_OPEN, buttonTitle: "Open", options: { opensAppToForeground: true } };
  await Promise.all([
    Notifications.setNotificationCategoryAsync("note.decide", [open, reply]),
    Notifications.setNotificationCategoryAsync("note.do", [{ identifier: ACTION_DONE, buttonTitle: "Done", options: { opensAppToForeground: false } }, open]),
    Notifications.setNotificationCategoryAsync("note.step", [open]),
    Notifications.setNotificationCategoryAsync("note.visual", [open]),
    Notifications.setNotificationCategoryAsync("note.fyi", [open]),
    Notifications.setNotificationCategoryAsync("chat", [reply, open]),
  ]);
}

export async function registerPush(): Promise<PushTokens | undefined> {
  const current = await Notifications.getPermissionsAsync();
  const status = current.granted ? current : await Notifications.requestPermissionsAsync();
  if (!status.granted) return undefined;
  const token = await Notifications.getDevicePushTokenAsync();
  if (typeof token.data !== "string") return undefined;
  return token.type === "ios" ? { apns: token.data } : token.type === "android" ? { fcm: token.data } : undefined;
}
