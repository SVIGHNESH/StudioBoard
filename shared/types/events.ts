import type { Point, Primitive } from "./primitives";
import type { UserPresence } from "./user";

export type JoinPayload = {
  boardId: string;
  user: UserPresence;
};

export type BoardSyncPayload = {
  primitives: Primitive[];
  users: UserPresence[];
  /** The board's shared name. Empty until someone names it. */
  title: string;
};

/** Client to server, and relayed to everyone else on the board. */
export type BoardTitlePayload = {
  title: string;
};

/** Client to server. `transient` marks a step inside a gesture; the closing update leaves it out. */
export type PrimitiveUpdatePayload = {
  id: string;
  changes: Partial<Primitive>;
  transient?: boolean;
};

/** Server to clients. `primitive` replaces the whole object (undo and redo); otherwise `changes` is merged. */
export type PrimitiveUpdatedPayload = {
  id: string;
  changes?: Partial<Primitive>;
  primitive?: Primitive;
  sessionId?: string;
};

/** The server's answer to an edit. A refusal carries its own version of the primitive, or null if it has none. */
export type AckResult = { ok: true } | { ok: false; primitive: Primitive | null };

/** A primitive that is still being drawn: the whole thing, more points for a stroke, or a cancellation. */
export type DraftPayload =
  | { primitive: Primitive }
  | { id: string; points: Point[] }
  | { id: string; clear: true };

export type DraftEvent = DraftPayload & { sessionId: string };

export type PrimitiveDeletePayload = {
  id: string;
};

export type CursorMovePayload = {
  x: number;
  y: number;
};

export type UserRenamePayload = {
  name: string;
};

export type UserUpdatePayload = {
  name?: string;
  color?: string;
};
