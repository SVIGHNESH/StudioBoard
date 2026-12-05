import type { Primitive } from "../../../shared/types/primitives";

export type Edit = { before?: Primitive; after?: Primitive };
type Entry = { edit: Edit; bytes: number };

export class UndoManager {
  private past: Entry[] = [];
  private future: Entry[] = [];
  private bytes = 0;

  record(edit: Edit, bytes: number) {
    for (const entry of this.future) this.bytes -= entry.bytes;
    this.future.length = 0;
    this.past.push({ edit, bytes });
    this.bytes += bytes;
    while (this.past.length > 256 || this.bytes > 2 * 1024 * 1024) {
      this.bytes -= this.past.shift()!.bytes;
    }
  }

  undo() {
    const entry = this.past.pop();
    if (!entry) return;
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
