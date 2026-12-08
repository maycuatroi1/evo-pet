import AsyncStorage from "@react-native-async-storage/async-storage";
import * as SecureStore from "expo-secure-store";
import { defaultSettings, type Settings, type Store } from "../lib/store.ts";

export type Credentials = { relay: string; token: string; deviceId: string; deviceName: string };

const CREDENTIALS = "evo-pet.credentials";
const SETTINGS = "evo-pet.settings";
const SNAPSHOT = "evo-pet.snapshot";

export async function loadCredentials(): Promise<Credentials | null> {
  const raw = await SecureStore.getItemAsync(CREDENTIALS);
  return raw ? (JSON.parse(raw) as Credentials) : null;
}

export async function saveCredentials(c: Credentials | null): Promise<void> {
  if (c) await SecureStore.setItemAsync(CREDENTIALS, JSON.stringify(c));
  else await SecureStore.deleteItemAsync(CREDENTIALS);
}

export async function loadSettings(): Promise<Settings> {
  const raw = await AsyncStorage.getItem(SETTINGS);
  if (!raw) return defaultSettings;
  const saved = JSON.parse(raw) as Partial<Settings>;
  return {
    ...defaultSettings,
    ...saved,
    onScreen: { ...defaultSettings.onScreen, ...saved.onScreen },
    quietHours: { ...defaultSettings.quietHours, ...saved.quietHours },
  };
}

export function saveSettings(s: Settings): Promise<void> {
  return AsyncStorage.setItem(SETTINGS, JSON.stringify(s));
}

export async function loadSnapshot(): Promise<Partial<Store> | null> {
  const raw = await AsyncStorage.getItem(SNAPSHOT);
  return raw ? (JSON.parse(raw) as Partial<Store>) : null;
}

export async function saveSnapshot(snapshot: Partial<Store> | null): Promise<void> {
  if (snapshot) await AsyncStorage.setItem(SNAPSHOT, JSON.stringify(snapshot));
  else await AsyncStorage.removeItem(SNAPSHOT);
}
