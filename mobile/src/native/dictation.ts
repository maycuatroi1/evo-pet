import { ExpoSpeechRecognitionModule, useSpeechRecognitionEvent } from "expo-speech-recognition";
import { useCallback, useRef, useState } from "react";

export function useDictation(onText: (text: string, final: boolean) => void) {
  const [listening, setListening] = useState(false);
  const [error, setError] = useState<string>();
  const active = useRef(false);

  useSpeechRecognitionEvent("start", () => setListening(true));
  useSpeechRecognitionEvent("end", () => {
    active.current = false;
    setListening(false);
  });
  useSpeechRecognitionEvent("result", (e) => {
    if (!active.current) return;
    const text = e.results[0]?.transcript;
    if (text) onText(text, e.isFinal);
  });
  useSpeechRecognitionEvent("error", (e) => {
    active.current = false;
    setListening(false);
    setError(e.message);
  });

  const toggle = useCallback(async () => {
    if (active.current) {
      ExpoSpeechRecognitionModule.stop();
      return;
    }
    setError(undefined);
    const perm = await ExpoSpeechRecognitionModule.requestPermissionsAsync();
    if (!perm.granted) {
      setError("Microphone or speech permission was denied");
      return;
    }
    active.current = true;
    ExpoSpeechRecognitionModule.start({ interimResults: true, continuous: false, addsPunctuation: true });
  }, []);

  return { listening, error, toggle };
}
