import type { Server } from "socket.io";
import type { Primitive } from "../../../shared/types/primitives";
import type { UserPresence } from "../../../shared/types/user";
import { UndoManager, type Edit } from "../undo/manager";
import { SOCKET_EVENTS as events } from "./events";
import * as validate from "./validation";

class Board {
  users = new Map<string, UserPresence>();
  primitives = new Map<string, Primitive>();
  history = new UndoManager();
  private bytes = 0;

  apply(before: Primitive | undefined, after: Primitive | undefined, record: boolean) {
    const oldBytes = before ? Buffer.byteLength(JSON.stringify(before)) : 0;
    const newBytes = after ? Buffer.byteLength(JSON.stringify(after)) : 0;
    const total = this.bytes - oldBytes + newBytes;
    if (record && (total > 4 * 1024 * 1024 || (!before && this.primitives.size >= 4096))) return false;
    if (after) this.primitives.set(after.id, after);
    else if (before) this.primitives.delete(before.id);
    this.bytes = total;
    if (record) {
      const edit: Edit = {};
      if (before) edit.before = before;
      if (after) edit.after = after;
      this.history.record(edit, oldBytes + newBytes);
    }
    return true;
  }
}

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
      socket.emit(events.BOARD_SYNC, { primitives: [...board.primitives.values()], users: [...board.users.values()] });
      socket.to(room).emit(events.USER_JOINED, user);
    });

    const apply = (before: Primitive | undefined, after: Primitive | undefined, record = true) => {
      if (!board) return;
      if (!board.apply(before, after, record)) {
        socket.emit("board:error", "The board is full. Remove some drawings to continue.");
        if (before) socket.emit(events.PRIMITIVE_UPDATED, { id: before.id, changes: before });
        else if (after) socket.emit(events.PRIMITIVE_DELETED, { id: after.id });
        return;
      }
      if (after && before) {
        io.to(room).emit(events.PRIMITIVE_UPDATED, {
          id: after.id, changes: after, ...(record && { sessionId: socket.id }),
        });
      } else if (after) io.to(room).emit(events.PRIMITIVE_CREATED, after);
      else if (before) io.to(room).emit(events.PRIMITIVE_DELETED, { id: before.id });
    };

    socket.on(events.PRIMITIVE_CREATE, input => {
      if (!board) return;
      if (!validate.validPrimitive(input) || board.primitives.has(input.id)) {
        socket.emit("board:error", "The drawing could not be saved.");
        const parsed = validate.remove.safeParse({ id: input?.id });
        if (parsed.success) {
          const existing = board.primitives.get(parsed.data.id);
          if (existing) socket.emit(events.PRIMITIVE_UPDATED, { id: existing.id, changes: existing });
          else socket.emit(events.PRIMITIVE_DELETED, parsed.data);
        }
        return;
      }
      apply(undefined, { ...input, createdBy: socket.id });
    });

    socket.on(events.PRIMITIVE_UPDATE, input => {
      const parsed = validate.update.safeParse(input);
      if (!board || !parsed.success) return;
      const { id, changes } = parsed.data;
      const before = board.primitives.get(id);
      if (!before) return;
      const after = { ...before, ...changes };
      if (["id", "type", "createdBy"].some(key => key in changes)
          || !validate.validPrimitive(after)) {
        socket.emit("board:error", "The drawing change could not be saved.");
        socket.emit(events.PRIMITIVE_UPDATED, { id, changes: before });
        return;
      }
      apply(before, after);
    });

    socket.on(events.PRIMITIVE_DELETE, input => {
      const parsed = validate.remove.safeParse(input);
      if (!board || !parsed.success) return;
      const before = board.primitives.get(parsed.data.id);
      if (before) apply(before, undefined);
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

    socket.on(events.UNDO, () => {
      const edit = board?.history.undo();
      if (edit) apply(edit.after, edit.before, false);
    });
    socket.on(events.REDO, () => {
      const edit = board?.history.redo();
      if (edit) apply(edit.before, edit.after, false);
    });

    socket.on("disconnect", () => {
      if (!board) return;
      board.users.delete(socket.id);
      socket.to(room).emit(events.USER_LEFT, { sessionId: socket.id });
      if (!board.users.size && !board.primitives.size) boards.delete(boardId);
    });
  });
};
