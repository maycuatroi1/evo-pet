import { api } from "../bridge.ts";
import { visualDocument } from "../model/visual.ts";
import type { NoteView } from "../model/types.ts";

export function expandVisual(view: NoteView): Promise<void> {
  return api.openVisual(view.note.key, visualDocument(view.note));
}
