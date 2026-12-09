import type { ColorValue } from "react-native";
import Svg, { Path } from "react-native-svg";

const PATHS = {
  notes: "M5 4h10l4 4v12H5z M15 4v4h4",
  chats: "M4 5h16v11H9l-5 4z",
  done: "M5 12l4 4 10-10",
  settings: "M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8z M12 2v3 M12 19v3 M2 12h3 M19 12h3 M4.9 4.9l2.1 2.1 M17 17l2.1 2.1 M4.9 19.1L7 17 M17 7l2.1-2.1",
  mic: "M12 3a3 3 0 0 0-3 3v6a3 3 0 0 0 6 0V6a3 3 0 0 0-3-3z M5 11a7 7 0 0 0 14 0 M12 18v3",
  send: "M4 12l16-8-6 16-2-6z",
  file: "M6 3h8l4 4v14H6z M14 3v4h4",
} as const;

export type IconName = keyof typeof PATHS;

export function Icon({ name, color, size = 22 }: { name: IconName; color: ColorValue; size?: number }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Path d={PATHS[name]} stroke={color} strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round" />
    </Svg>
  );
}
