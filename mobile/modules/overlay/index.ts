import { requireOptionalNativeModule } from "expo";
import type { SurfaceSnapshot } from "../../src/lib/surfaces.ts";

type OverlayModule = {
  canDrawOverlays(): boolean;
  requestPermission(): void;
  setBubbleEnabled(enabled: boolean): void;
  setSnapshot(snapshot: SurfaceSnapshot): void;
};

const native = requireOptionalNativeModule<OverlayModule>("EvoPetOverlay");

export const overlay = {
  isAvailable: (): boolean => native !== null,
  canDrawOverlays: (): boolean => native?.canDrawOverlays() ?? false,
  requestPermission: (): void => native?.requestPermission(),
  setBubbleEnabled: (enabled: boolean): void => native?.setBubbleEnabled(enabled),
  setSnapshot: (snapshot: SurfaceSnapshot): void => native?.setSnapshot(snapshot),
};
