import type { Server } from "socket.io";
import type { AckResult } from "../../../shared/types/events";
import type { Primitive } from "../../../shared/types/primitives";
import type { UserPresence } from "../../../shared/types/user";
import { UndoManager, type Edit, type Gesture } from "../undo/manager";
import { SOCKET_EVENTS as events } from "./events";
import * as validate from "./validation";

// Primitives are never mutated, so each one is measured once.
const sizes = new WeakMap<Primitive, number>();
const sizeOf = (primitive: Primitive | undefined) => {
  if (!primitive) return 0;
  let size = sizes.get(primitive);
  if (size === undefined) {
    size = Buffer.byteLength(JSON.stringify(primitive));
    sizes.set(primitive, size);
  }
  return size;
};

class Board {
  users = new Map<string, UserPresence>();
  primitives = new Map<string, Primitive>();
  history = new UndoManager();
  title = "";
  private bytes = 0;

  apply(before: Primitive | undefined, after: Primitive | undefined, record: boolean, gesture?: Gesture) {
    const oldBytes = sizeOf(before);
    const newBytes = sizeOf(after);
    const total = this.bytes - oldBytes + newBytes;
    if (record && (total > 4 * 1024 * 1024 || (!before && this.primitives.size >= 4096))) return false;
    if (after) this.primitives.set(after.id, after);
    else if (before) this.primitives.delete(before.id);
    this.bytes = total;
    if (record) {
      const edit: Edit = {};
      if (before) edit.before = before;
      if (after) edit.after = after;
      this.history.record(edit, oldBytes, newBytes, gesture);
    }
    return true;
  }
}

const reply = (ack: unknown, result: AckResult) => {
  if (typeof ack === "function") ack(result);
};

export const registerSocketHandlers = (io: Server) => {
  const boards = new Map<string, Board>();
  io.on("connection", socket => {
    let board: Board | undefined;
    let boardId = "";
    let room = "";
    let user: UserPresence;
    let count = 0;
    let resetAt = 0;
    socket.use((_packet, next) => {
      const now = Date.now();
      if (now >= resetAt) {
        count = 0;
        resetAt = now + 1000;
      }
      if (++count > 300) socket.disconnect(true);
      else next();
    });

    socket.on(events.JOIN, input => {
      const parsed = validate.join.safeParse(input);
      if (board) return;
      if (!parsed.success) {
        socket.emit("board:error", "Invalid board link or user profile.");
        return;
      }
      boardId = parsed.data.boardId;
      if (!boards.has(boardId) && boards.size >= 64) {
        socket.emit("board:error", "The server has reached its board limit.");
        return;
      }
      board = boards.get(boardId) ?? new Board();
      boards.set(boardId, board);
      room = `board:${boardId}`;
      user = { ...parsed.data.user, sessionId: socket.id };
      board.users.set(socket.id, user);
      socket.join(room);
      socket.emit(events.BOARD_SYNC, {
        primitives: [...board.primitives.values()],
        users: [...board.users.values()],
        title: board.title,
      });
      socket.to(room).emit(events.USER_JOINED, user);
    });

    const stored = (input: unknown) => {
      const id = (input as { id?: unknown } | null)?.id;
      return (typeof id === "string" && board?.primitives.get(id)) || null;
    };

    // An edit from this socket. Everyone else hears about it; the sender already
    // applied it and gets an acknowledgement instead of an echo.
    const edit = (
      before: Primitive | undefined,
      after: Primitive | undefined,
      changes?: Partial<Primitive>,
      gesture?: Gesture
    ) => {
      if (!board?.apply(before, after, true, gesture)) {
        socket.emit("board:error", "The board is full. Remove some drawings to continue.");
        return false;
      }
      const others = socket.to(room);
      if (after && before) others.emit(events.PRIMITIVE_UPDATED, { id: after.id, changes, sessionId: socket.id });
      else if (after) others.emit(events.PRIMITIVE_CREATED, after);
      else if (before) others.emit(events.PRIMITIVE_DELETED, { id: before.id });
      return true;
    };

    // Undo and redo put a primitive back to a recorded state, whatever it looks like now.
    const restore = (recorded: Edit | undefined, target: "before" | "after") => {
      const id = (recorded?.before ?? recorded?.after)?.id;
      if (!board || !recorded || !id) return;
      const current = board.primitives.get(id);
      const next = recorded[target];
      if (!current && !next) return;
      board.apply(current, next, false);
      if (current && next) io.to(room).emit(events.PRIMITIVE_UPDATED, { id, primitive: next });
      else if (next) io.to(room).emit(events.PRIMITIVE_CREATED, next);
      else io.to(room).emit(events.PRIMITIVE_DELETED, { id });
    };

    socket.on(events.PRIMITIVE_CREATE, (input, ack) => {
      if (!board) return;
      const existing = stored(input);
      if (existing) {
        reply(ack, { ok: false, primitive: existing });
        return;
      }
      if (!validate.validPrimitive(input)) {
        socket.emit("board:error", "The drawing could not be saved.");
        reply(ack, { ok: false, primitive: null });
        return;
      }
      const saved = edit(undefined, { ...input, createdBy: socket.id });
      reply(ack, saved ? { ok: true } : { ok: false, primitive: null });
    });

    socket.on(events.PRIMITIVE_UPDATE, (input, ack) => {
      if (!board) return;
      const parsed = validate.update.safeParse(input);
      const before = stored(input);
      if (!parsed.success || !before) {
        reply(ack, { ok: false, primitive: before });
        return;
      }
      const { id, changes, transient = false } = parsed.data;
      const gesture = { key: `${socket.id}:${id}`, open: transient };
      if (Object.keys(changes).length === 0) {
        board.history.close(gesture.key);
        reply(ack, { ok: true });
        return;
      }
      const after = { ...before, ...changes };
      if (["id", "type", "createdBy"].some(key => key in changes)
          || !validate.validPrimitive(after)) {
        socket.emit("board:error", "The drawing change could not be saved.");
        reply(ack, { ok: false, primitive: before });
        return;
      }
      const saved = edit(before, after, changes, gesture);
      reply(ack, saved ? { ok: true } : { ok: false, primitive: before });
    });

    socket.on(events.PRIMITIVE_DELETE, (input, ack) => {
      if (!board) return;
      const before = validate.remove.safeParse(input).success ? stored(input) : null;
      if (before) edit(before, undefined);
      reply(ack, { ok: true });
    });

    // Drafts are relayed, never stored: the finished primitive arrives through PRIMITIVE_CREATE.
    socket.on(events.DRAFT, input => {
      const parsed = validate.draft.safeParse(input);
      if (!board || !parsed.success) return;
      const draft = "primitive" in parsed.data
        ? { primitive: { ...parsed.data.primitive, createdBy: socket.id } }
        : parsed.data;
      socket.to(room).emit(events.DRAFT, { ...draft, sessionId: socket.id });
    });

    socket.on(events.CURSOR_MOVE, input => {
      const parsed = validate.cursor.safeParse(input);
      if (board && parsed.success) socket.to(room).volatile.emit(events.CURSOR_MOVED, { ...parsed.data, sessionId: socket.id });
    });

    socket.on(events.USER_RENAME, input => {
      const parsed = validate.rename.safeParse(input);
      if (!board || !parsed.success) return;
      user.name = parsed.data.name;
      io.to(room).emit(events.USER_RENAMED, { sessionId: socket.id, name: user.name });
    });
    socket.on(events.USER_UPDATE, input => {
      const parsed = validate.profile.safeParse(input);
      if (!board || !parsed.success) return;
      if (parsed.data.name) user.name = parsed.data.name;
      if (parsed.data.color) user.color = parsed.data.color;
      io.to(room).emit(events.USER_UPDATED, user);
    });

    // The sender already shows the new name, so only the others hear about it.
    socket.on(events.BOARD_TITLE, input => {
      const parsed = validate.title.safeParse(input);
      if (!board || !parsed.success || parsed.data.title === board.title) return;
      board.title = parsed.data.title;
      socket.to(room).emit(events.BOARD_TITLE, { title: board.title });
    });

    socket.on(events.UNDO, () => restore(board?.history.undo(), "before"));
    socket.on(events.REDO, () => restore(board?.history.redo(), "after"));

    socket.on("disconnect", () => {
      if (!board) return;
      board.users.delete(socket.id);
      socket.to(room).emit(events.USER_LEFT, { sessionId: socket.id });
      if (!board.users.size && !board.primitives.size) boards.delete(boardId);
    });
  });
};
