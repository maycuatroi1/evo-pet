export type KeyCommand =
  | { type: "option"; index: number }
  | { type: "reply" }
  | { type: "done" }
  | { type: "snooze" }
  | { type: "undo" }
  | { type: "move"; by: number }
  | { type: "release" };

export type KeyPress = {
  key: string;
  altKey?: boolean;
  ctrlKey?: boolean;
  metaKey?: boolean;
  shiftKey?: boolean;
  inField?: boolean;
};

const OPTION_KEYS = 3;

export function keyCommand(press: KeyPress): KeyCommand | undefined {
  if (press.key === "Escape") return { type: "release" };
  if (press.inField) return undefined;
  if ((press.ctrlKey || press.metaKey) && press.key.toLowerCase() === "z") return { type: "undo" };
  if (press.altKey || press.ctrlKey || press.metaKey) return undefined;
  if (/^[1-9]$/.test(press.key)) {
    const index = Number(press.key) - 1;
    return index < OPTION_KEYS ? { type: "option", index } : undefined;
  }
  switch (press.key.toLowerCase()) {
    case "r":
      return { type: "reply" };
    case "c":
      return { type: "done" };
    case "z":
      return { type: "snooze" };
    case "u":
      return { type: "undo" };
    case "arrowdown":
    case "j":
      return { type: "move", by: 1 };
    case "arrowup":
    case "k":
      return { type: "move", by: -1 };
    default:
      return undefined;
  }
}

export function moveSelection(current: number, by: number, count: number): number {
  if (count <= 0) return 0;
  return (((current + by) % count) + count) % count;
}
