import type { Note } from "@evo-pet/protocol";
import { useMemo } from "react";
import { WebView } from "react-native-webview";
import { allowNavigation, visualDocument } from "../lib/visual.ts";

export function VisualFrame({ note, interactive = true }: { note: Pick<Note, "body" | "content">; interactive?: boolean }) {
  const html = useMemo(() => visualDocument(note), [note]);
  return (
    <WebView
      source={{ html, baseUrl: "about:blank" }}
      originWhitelist={["about:*"]}
      onShouldStartLoadWithRequest={(req) => allowNavigation(req.url)}
      javaScriptEnabled
      javaScriptCanOpenWindowsAutomatically={false}
      setSupportMultipleWindows={false}
      domStorageEnabled={false}
      cacheEnabled={false}
      incognito
      allowFileAccess={false}
      allowFileAccessFromFileURLs={false}
      allowUniversalAccessFromFileURLs={false}
      allowsLinkPreview={false}
      geolocationEnabled={false}
      mediaCapturePermissionGrantType="deny"
      mixedContentMode="never"
      dataDetectorTypes="none"
      sharedCookiesEnabled={false}
      thirdPartyCookiesEnabled={false}
      scrollEnabled={interactive}
      pointerEvents={interactive ? "auto" : "none"}
      style={{ flex: 1, backgroundColor: "transparent" }}
    />
  );
}
