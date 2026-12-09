import { requireOptionalNativeModule, type EventSubscription } from "expo";
import type { LiveOption, SurfaceSnapshot, WidgetAnswer } from "../../src/lib/surfaces.ts";

export type LiveContentState = {
  title: string;
  kind: string;
  state: string;
  urgent: boolean;
  done: number;
  total: number;
  current?: string;
  failed: boolean;
};

type Events = {
  onPushToStartToken: (e: { token: string }) => void;
  onActivityToken: (e: { key: string; token: string }) => void;
  onActivityEnd: (e: { key: string }) => void;
};

type LiveActivityModule = {
  isSupported(): boolean;
  activeKeys(): string[];
  start(key: string, source: string | null, options: LiveOption[], state: LiveContentState): Promise<void>;
  end(key: string): Promise<void>;
  setRelay(relay: string | null, token: string | null): void;
  setWidgetSnapshot(snapshot: SurfaceSnapshot): void;
  takeWidgetAnswers(): WidgetAnswer[];
  addListener<E extends keyof Events>(event: E, listener: Events[E]): EventSubscription;
};

const native = requireOptionalNativeModule<LiveActivityModule>("EvoPetLiveActivity");

export const liveActivities = {
  isSupported: (): boolean => native?.isSupported() ?? false,
  activeKeys: (): string[] => native?.activeKeys() ?? [],
  start: (key: string, source: string | undefined, state: LiveContentState, options: LiveOption[] = []): Promise<void> =>
    native ? native.start(key, source ?? null, options, state) : Promise.resolve(),
  end: (key: string): Promise<void> => (native ? native.end(key) : Promise.resolve()),
  setRelay: (relay: string | null, token: string | null): void => native?.setRelay(relay, token),
  setWidgetSnapshot: (snapshot: SurfaceSnapshot): void => native?.setWidgetSnapshot(snapshot),
  takeWidgetAnswers: (): WidgetAnswer[] => native?.takeWidgetAnswers() ?? [],
  addListener<E extends keyof Events>(event: E, listener: Events[E]): EventSubscription | undefined {
    return native?.addListener(event, listener);
  },
};
