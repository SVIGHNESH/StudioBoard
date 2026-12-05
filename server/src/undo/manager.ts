import type { Primitive } from "../../../shared/types/primitives";

export type Edit = { before?: Primitive; after?: Primitive };
/** Edits that share a key while the gesture stays open collapse into one undo step. */
export type Gesture = { key: string; open: boolean };
type Entry = { edit: Edit; beforeBytes: number; afterBytes: number; gesture: string | null };

export class UndoManager {
  private past: Entry[] = [];
  private future: Entry[] = [];
  private bytes = 0;

  record(edit: Edit, beforeBytes: number, afterBytes: number, gesture?: Gesture) {
    for (const entry of this.future) this.bytes -= entry.beforeBytes + entry.afterBytes;
    this.future.length = 0;
    const last = this.past[this.past.length - 1];
    if (gesture && last && last.gesture === gesture.key && edit.after) {
      // Same drag, resize or typing run: keep where it started, move where it ends.
      this.bytes += afterBytes - last.afterBytes;
      last.edit.after = edit.after;
      last.afterBytes = afterBytes;
      last.gesture = gesture.open ? gesture.key : null;
    } else {
      this.past.push({ edit, beforeBytes, afterBytes, gesture: gesture?.open ? gesture.key : null });
      this.bytes += beforeBytes + afterBytes;
    }
    while (this.past.length > 256 || this.bytes > 2 * 1024 * 1024) {
      const dropped = this.past.shift()!;
      this.bytes -= dropped.beforeBytes + dropped.afterBytes;
    }
  }

  /** Ends a gesture so the next edit with the same key starts a new undo step. */
  close(key: string) {
    const last = this.past[this.past.length - 1];
    if (last?.gesture === key) last.gesture = null;
  }

  undo() {
    const entry = this.past.pop();
    if (!entry) return;
    entry.gesture = null;
    this.future.push(entry);
    return entry.edit;
  }

  redo() {
    const entry = this.future.pop();
    if (!entry) return;
    this.past.push(entry);
    return entry.edit;
  }
}
