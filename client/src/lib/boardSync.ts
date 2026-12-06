import { io, type Socket } from "socket.io-client";
import type {
  AckResult,
  BoardSyncPayload,
  BoardTitlePayload,
  DraftEvent,
  PrimitiveDeletePayload,
  PrimitiveUpdatedPayload,
  UserUpdatePayload,
} from "shared/events";
import type { Primitive } from "shared/primitives";
import type { UserPresence } from "shared/user";
import { useBoardStore, type SyncStatus } from "../stores/boardStore";
import { useUserStore } from "../stores/userStore";
import { SOCKET_EVENTS } from "./constants";

type Changes = Record<string, unknown>;

type Op =
  | { kind: "create"; primitive: Primitive }
  | { kind: "update"; id: string; changes: Changes; transient: boolean }
  | { kind: "delete"; id: string };

type CursorListener = (sessionId: string, x: number, y: number) => void;

// Edits apply locally at once. These cap how often they go on the wire.
const UPDATE_INTERVAL_MS = 16;
const DRAFT_INTERVAL_MS = 33;

const board = () => useBoardStore.getState();
const find = (id: string) => board().primitives.find((primitive) => primitive.id === id);

/**
 * Keeps the local board and the server in step.
 *
 * Every edit is applied to the local store first, so nothing waits on the
 * network. The server confirms each edit with an acknowledgement instead of
 * echoing it back, and until that arrives the fields we wrote stay ours: a
 * remote update that lands in between cannot snap them back. Edits made while
 * the connection is down, or sent but never acknowledged, are replayed over
 * the server's state after the next join.
 */
export class BoardSync {
  private readonly socket: Socket;
  private readonly boardId: string;
  private readonly cursorListeners = new Set<CursorListener>();
  private cleanups: (() => void)[] = [];
  private onError: (message: string) => void = () => {};
  private reachable = true;
  private joined = false;
  private seq = 0;
  /** Sent and waiting for the server's acknowledgement. */
  private unacked = new Map<number, Op>();
  /** Made while not joined. */
  private outbox: Op[] = [];
  /** Updates merged per primitive until the next network flush. */
  private queued = new Map<string, { changes: Changes; transient: boolean }>();
  /** Primitives with transient updates that still need a closing commit. */
  private open = new Set<string>();
  /** Per primitive, the fields we wrote and the seq of the last unacknowledged write. */
  private owned = new Map<string, Map<string, number>>();
  private flushTimer = 0;
  private lastFlush = 0;
  private draft: Primitive | null = null;
  private draftSent: { id: string; points: number } | null = null;
  private draftTimer = 0;
  private lastDraft = 0;
  /** A rename made while offline. */
  private pendingTitle: string | null = null;

  constructor(boardId: string, serverUrl: string) {
    this.boardId = boardId;
    // WebSocket first skips the long-polling handshake. Polling stays as the fallback.
    this.socket = io(serverUrl, {
      autoConnect: false,
      transports: ["websocket", "polling"],
      tryAllTransports: true,
    });
  }

  /**
   * Joins the board. Whether it is in step with the server is published as
   * the board store's `status`; `onError` hears refusals worth telling the user about.
   */
  connect(onError: (message: string) => void) {
    this.onError = onError;
    const socket = this.socket;
    const listen = <T,>(event: string, handler: (payload: T) => void) => {
      socket.on(event, handler);
      this.cleanups.push(() => socket.off(event, handler));
    };

    listen("connect", () => {
      const { sessionId, name, color } = useUserStore.getState();
      socket.emit(SOCKET_EVENTS.JOIN, { boardId: this.boardId, user: { sessionId, name, color } });
    });
    listen("disconnect", () => {
      this.joined = false;
      this.draftSent = null;
      this.reachable = false;
      this.publishStatus();
      if (!socket.active) socket.connect();
    });
    listen("connect_error", () => {
      this.reachable = false;
      this.publishStatus();
    });
    listen("board:error", (message: string) => this.onError(message));
    listen(SOCKET_EVENTS.BOARD_SYNC, (payload: BoardSyncPayload) => this.handleSync(payload));
    listen(SOCKET_EVENTS.BOARD_TITLE, (payload: BoardTitlePayload) => board().setTitle(payload.title));

    listen(SOCKET_EVENTS.PRIMITIVE_CREATED, (primitive: Primitive) => board().addPrimitive(primitive));
    listen(SOCKET_EVENTS.PRIMITIVE_UPDATED, (payload: PrimitiveUpdatedPayload) => this.handleRemoteUpdate(payload));
    listen(SOCKET_EVENTS.PRIMITIVE_DELETED, (payload: PrimitiveDeletePayload) => {
      this.forget(payload.id);
      board().removePrimitive(payload.id);
    });
    listen(SOCKET_EVENTS.DRAFT, (payload: DraftEvent) => board().applyDraft(payload));

    listen(SOCKET_EVENTS.USER_JOINED, (user: UserPresence) => board().upsertUser(user));
    listen(SOCKET_EVENTS.USER_RENAMED, (payload: { sessionId: string; name: string }) => {
      const existing = board().users.find((user) => user.sessionId === payload.sessionId);
      if (existing) board().upsertUser({ ...existing, name: payload.name });
    });
    listen(SOCKET_EVENTS.USER_UPDATED, (payload: { sessionId: string; name?: string; color?: string }) => {
      const existing = board().users.find((user) => user.sessionId === payload.sessionId);
      if (existing) board().upsertUser({ ...existing, ...payload });
    });
    listen(SOCKET_EVENTS.USER_LEFT, (payload: { sessionId: string }) => board().removeUser(payload.sessionId));
    listen(SOCKET_EVENTS.CURSOR_MOVED, (payload: { sessionId: string; x: number; y: number }) => {
      this.cursorListeners.forEach((listener) => listener(payload.sessionId, payload.x, payload.y));
    });

    socket.connect();
  }

  disconnect() {
    this.onError = () => {};
    this.cleanups.forEach((cleanup) => cleanup());
    this.cleanups = [];
    window.clearTimeout(this.flushTimer);
    window.clearTimeout(this.draftTimer);
    this.flushTimer = 0;
    this.draftTimer = 0;
    this.joined = false;
    this.draftSent = null;
    this.socket.disconnect();
  }

  onCursor = (listener: CursorListener) => {
    this.cursorListeners.add(listener);
    return () => {
      this.cursorListeners.delete(listener);
    };
  };

  create = (primitive: Primitive) => {
    board().addPrimitive(primitive);
    this.dispatch({ kind: "create", primitive });
  };

  /**
   * `transient` marks a step inside a gesture (a drag, a resize, typing).
   * Close the gesture with a final call where it is false, so the server
   * stores the whole gesture as one undo step.
   */
  update = (id: string, changes: Partial<Primitive>, transient = false) => {
    const current = find(id) as Changes | undefined;
    if (!current) return;
    const changed: Changes = {};
    let hasChanges = false;
    for (const [key, value] of Object.entries(changes)) {
      if (current[key] !== value) {
        changed[key] = value;
        hasChanges = true;
      }
    }
    if (hasChanges) board().updatePrimitive(id, changed as Partial<Primitive>);
    if (!hasChanges && (transient || !this.open.has(id))) return;

    const pending = this.queued.get(id);
    if (pending) {
      Object.assign(pending.changes, changed);
      pending.transient = transient;
    } else {
      this.queued.set(id, { changes: changed, transient });
    }
    if (transient) {
      this.open.add(id);
      this.scheduleFlush();
      this.publishStatus();
    } else {
      this.open.delete(id);
      this.flush();
    }
  };

  remove = (id: string) => {
    if (!find(id)) return;
    this.forget(id);
    board().removePrimitive(id);
    this.dispatch({ kind: "delete", id });
  };

  /** Renames the board for everyone. Kept locally and sent again after a reconnect if the server missed it. */
  setTitle = (title: string) => {
    const next = title.trim().slice(0, 80);
    if (next === board().title) return;
    board().setTitle(next);
    this.pendingTitle = next;
    this.sendTitle();
  };

  undo = () => this.history(SOCKET_EVENTS.UNDO);
  redo = () => this.history(SOCKET_EVENTS.REDO);

  cursor = (x: number, y: number) => {
    if (this.joined) this.socket.volatile.emit(SOCKET_EVENTS.CURSOR_MOVE, { x, y });
  };

  rename = (name: string) => {
    if (this.joined) this.socket.emit(SOCKET_EVENTS.USER_RENAME, { name });
  };

  updateUser = (payload: UserUpdatePayload) => {
    if (this.joined) this.socket.emit(SOCKET_EVENTS.USER_UPDATE, payload);
  };

  /** Streams the primitive being drawn so collaborators see it take shape. The object may be mutated in place. */
  showDraft = (draft: Primitive) => {
    this.draft = draft;
    if (this.draftTimer) return;
    const wait = Math.max(0, DRAFT_INTERVAL_MS - (performance.now() - this.lastDraft));
    this.draftTimer = window.setTimeout(this.flushDraft, wait);
  };

  /** Ends a draft. Collaborators drop a cancelled one, and swap a committed one for the real primitive when it arrives. */
  endDraft = (id: string, committed: boolean) => {
    if (this.draft?.id === id) {
      window.clearTimeout(this.draftTimer);
      this.draftTimer = 0;
      this.draft = null;
    }
    if (this.draftSent?.id !== id) return;
    if (!committed && this.joined) this.socket.emit(SOCKET_EVENTS.DRAFT, { id, clear: true });
    this.draftSent = null;
  };

  private flushDraft = () => {
    this.draftTimer = 0;
    this.lastDraft = performance.now();
    const draft = this.draft;
    if (!draft || !this.joined) return;
    const isStroke = draft.type === "pen" || draft.type === "eraser";
    if (isStroke && this.draftSent?.id === draft.id) {
      if (draft.points.length <= this.draftSent.points) return;
      this.socket.emit(SOCKET_EVENTS.DRAFT, { id: draft.id, points: draft.points.slice(this.draftSent.points) });
      this.draftSent.points = draft.points.length;
      return;
    }
    const primitive = isStroke ? { ...draft, points: draft.points.slice() } : draft;
    this.socket.emit(SOCKET_EVENTS.DRAFT, { primitive });
    this.draftSent = { id: draft.id, points: isStroke ? draft.points.length : 0 };
  };

  private sendTitle() {
    if (!this.joined || this.pendingTitle === null) return;
    this.socket.emit(SOCKET_EVENTS.BOARD_TITLE, { title: this.pendingTitle });
    this.pendingTitle = null;
  }

  /** Works out whether every edit has reached the server, and tells the board store. */
  private publishStatus() {
    let status: SyncStatus;
    if (!this.joined) status = this.reachable && !board().loaded ? "connecting" : "offline";
    else if (this.unacked.size > 0 || this.queued.size > 0 || this.outbox.length > 0) status = "saving";
    else status = "saved";
    board().setStatus(status);
  }

  private history(event: string) {
    if (!this.joined) return;
    this.flush();
    this.socket.emit(event);
  }

  private scheduleFlush() {
    if (this.flushTimer) return;
    const wait = Math.max(0, UPDATE_INTERVAL_MS - (performance.now() - this.lastFlush));
    this.flushTimer = window.setTimeout(this.flush, wait);
  }

  private flush = () => {
    window.clearTimeout(this.flushTimer);
    this.flushTimer = 0;
    this.lastFlush = performance.now();
    const queued = [...this.queued];
    this.queued.clear();
    for (const [id, { changes, transient }] of queued) {
      this.dispatch({ kind: "update", id, changes, transient });
    }
  };

  private dispatch(op: Op) {
    if (this.joined) {
      this.send(op);
      this.publishStatus();
      return;
    }
    const last = this.outbox[this.outbox.length - 1];
    if (op.kind === "update" && last?.kind === "update" && last.id === op.id) {
      Object.assign(last.changes, op.changes);
      last.transient = op.transient;
    } else {
      this.outbox.push(op);
    }
  }

  private send(op: Op) {
    const seq = (this.seq += 1);
    const id = op.kind === "create" ? op.primitive.id : op.id;
    this.unacked.set(seq, op);
    if (op.kind === "update") {
      let fields = this.owned.get(id);
      if (!fields) this.owned.set(id, (fields = new Map()));
      for (const key of Object.keys(op.changes)) fields.set(key, seq);
    }
    const done = (result?: AckResult) => {
      this.unacked.delete(seq);
      const fields = this.owned.get(id);
      if (fields && op.kind === "update") {
        for (const key of Object.keys(op.changes)) {
          if (fields.get(key) === seq) fields.delete(key);
        }
        if (fields.size === 0) this.owned.delete(id);
      }
      if (result && !result.ok) this.adopt(id, result.primitive);
      this.publishStatus();
    };
    if (op.kind === "create") this.socket.emit(SOCKET_EVENTS.PRIMITIVE_CREATE, op.primitive, done);
    else if (op.kind === "update") {
      this.socket.emit(SOCKET_EVENTS.PRIMITIVE_UPDATE, { id, changes: op.changes, transient: op.transient }, done);
    } else this.socket.emit(SOCKET_EVENTS.PRIMITIVE_DELETE, { id }, done);
  }

  /** The server refused an edit and sent its own version of the primitive. */
  private adopt(id: string, primitive: Primitive | null) {
    this.forget(id);
    if (primitive) board().replacePrimitive(primitive);
    else board().removePrimitive(id);
  }

  private forget(id: string) {
    this.queued.delete(id);
    this.open.delete(id);
    this.owned.delete(id);
  }

  private handleRemoteUpdate(payload: PrimitiveUpdatedPayload) {
    const current = find(payload.id) as Changes | undefined;
    if (!current) return;
    const next: Changes = payload.primitive ? { ...payload.primitive } : { ...current, ...payload.changes };
    // Our unconfirmed writes reach the server after this update, so they still win.
    const ours = [...(this.owned.get(payload.id)?.keys() ?? []), ...Object.keys(this.queued.get(payload.id)?.changes ?? {})];
    for (const key of ours) next[key] = current[key];
    board().replacePrimitive(next as unknown as Primitive);
  }

  private handleSync(payload: BoardSyncPayload) {
    const replay = [...this.unacked.values()];
    for (const [id, { changes, transient }] of this.queued) replay.push({ kind: "update", id, changes, transient });
    replay.push(...this.outbox);
    this.unacked.clear();
    this.queued.clear();
    this.owned.clear();
    this.outbox = [];
    this.joined = true;
    this.reachable = true;
    // A rename made while offline wins over the name the server still has.
    const title = this.pendingTitle ?? payload.title ?? "";
    board().setBoard(payload.primitives, payload.users, title, this.socket.id ?? null);
    this.sendTitle();

    for (const op of replay) {
      if (op.kind === "create") {
        if (find(op.primitive.id)) continue;
        board().addPrimitive(op.primitive);
      } else if (!find(op.id)) {
        continue;
      } else if (op.kind === "update") {
        board().updatePrimitive(op.id, op.changes as Partial<Primitive>);
      } else {
        board().removePrimitive(op.id);
      }
      this.send(op);
    }
    this.publishStatus();
  }
}
