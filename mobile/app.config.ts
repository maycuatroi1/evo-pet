import type { ConfigContext, ExpoConfig } from "expo/config";

const BUNDLE_ID = process.env.EVO_PET_BUNDLE_ID ?? "dev.evopet.app";
const APP_GROUP = `group.${BUNDLE_ID}`;

export default ({ config }: ConfigContext): ExpoConfig => ({
  ...config,
  name: "Evo Pet",
  slug: "evo-pet",
  owner: "maycuatroi",
  version: "0.1.0",
  scheme: "evopet",
  orientation: "portrait",
  userInterfaceStyle: "light",
  ios: {
    bundleIdentifier: BUNDLE_ID,
    supportsTablet: true,
    config: { usesNonExemptEncryption: false },
    infoPlist: {
      NSSupportsLiveActivities: true,
      NSSupportsLiveActivitiesFrequentUpdates: true,
      NSCameraUsageDescription: "Evo Pet reads the pairing QR code on the Devices page.",
      NSMicrophoneUsageDescription: "Evo Pet listens while you dictate a reply.",
      NSSpeechRecognitionUsageDescription: "Evo Pet turns your dictated reply into text.",
      NSPhotoLibraryUsageDescription: "Evo Pet lets a visual in a note take a photo you pick from your library.",
      UIBackgroundModes: ["remote-notification"],
    },
    entitlements: { "aps-environment": process.env.EVO_PET_APS_ENVIRONMENT ?? "production" },
  },
  android: {
    package: BUNDLE_ID,
    googleServicesFile: process.env.EVO_PET_GOOGLE_SERVICES_FILE,
    permissions: ["CAMERA", "RECORD_AUDIO", "POST_NOTIFICATIONS", "SYSTEM_ALERT_WINDOW", "FOREGROUND_SERVICE", "FOREGROUND_SERVICE_SPECIAL_USE"],
    blockedPermissions: ["ACCESS_FINE_LOCATION", "ACCESS_COARSE_LOCATION"],
  },
  plugins: [
    "expo-router",
    "expo-secure-store",
    ["expo-camera", { cameraPermission: "Evo Pet reads the pairing QR code on the Devices page.", recordAudioAndroid: false }],
    ["expo-notifications", { defaultChannel: "notes" }],
    [
      "expo-speech-recognition",
      {
        microphonePermission: "Evo Pet listens while you dictate a reply.",
        speechRecognitionPermission: "Evo Pet turns your dictated reply into text.",
      },
    ],
    "./plugins/withEvoPetSurfaces.js",
  ],
  extra: {
    eas: {
      projectId: "9a0ab8ee-a8d3-4655-9520-5d60a108f0e1",
      build: {
        experimental: {
          ios: {
            appExtensions: [
              {
                targetName: "EvoPetWidgets",
                bundleIdentifier: `${BUNDLE_ID}.widgets`,
                entitlements: { "com.apple.security.application-groups": [APP_GROUP] },
              },
            ],
          },
        },
      },
    },
  },
  experiments: { typedRoutes: false },
});
