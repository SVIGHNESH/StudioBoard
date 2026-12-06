import { create } from "zustand";
import type { DraftEvent } from "shared/events";
import type { Primitive } from "shared/primitives";
import type { UserPresence } from "shared/user";

/** A primitive a collaborator is still drawing. */
export type RemoteDraft = { primitive: Primitive; sessionId: string };

const MAX_STROKE_POINTS = 8192;

/**
 * Whether the board matches the server.
 * `connecting` before the first sync, `saving` while edits wait for the server, `offline` while it can't be reached.
 */
export type SyncStatus = "connecting" | "saving" | "saved" | "offline";

type BoardState = {
  primitives: Primitive[];
  users: UserPresence[];
  remoteDrafts: Record<string, RemoteDraft>;
  title: string;
  /** This tab's id on the server, which names it in `users`. Null until joined. */
  selfId: string | null;
  status: SyncStatus;
  /** True once the board has arrived from the server at least once. */
  loaded: boolean;
  setBoard: (primitives: Primitive[], users: UserPresence[], title: string, selfId: string | null) => void;
  setTitle: (title: string) => void;
  setStatus: (status: SyncStatus) => void;
  addPrimitive: (primitive: Primitive) => void;
  updatePrimitive: (id: string, changes: Partial<Primitive>) => void;
  replacePrimitive: (primitive: Primitive) => void;
  removePrimitive: (id: string) => void;
  applyDraft: (draft: DraftEvent) => void;
  upsertUser: (user: UserPresence) => void;
  removeUser: (sessionId: string) => void;
};

const without = <T,>(record: Record<string, T>, key: string) => {
  if (!(key in record)) return record;
  const next = { ...record };
  delete next[key];
  return next;
};

export const useBoardStore = create<BoardState>((set) => ({
  primitives: [],
  users: [],
  remoteDrafts: {},
  title: "",
  selfId: null,
  status: "connecting",
  loaded: false,
  setBoard: (primitives, users, title, selfId) => set({ primitives, users, title, selfId, remoteDrafts: {}, loaded: true }),
  setTitle: (title) => set({ title }),
  setStatus: (status) => set((state) => (state.status === status ? state : { status })),
  addPrimitive: (primitive) =>
    set((state) => {
      // The finished primitive takes over from the draft that announced it.
      const remoteDrafts = without(state.remoteDrafts, primitive.id);
      if (state.primitives.some((item) => item.id === primitive.id)) {
        return remoteDrafts === state.remoteDrafts ? state : { remoteDrafts };
      }
      return { primitives: [...state.primitives, primitive], remoteDrafts };
    }),
  updatePrimitive: (id, changes) =>
    set((state) => {
      const index = state.primitives.findIndex((primitive) => primitive.id === id);
      if (index === -1) return state;
      const primitives = state.primitives.slice();
      primitives[index] = { ...primitives[index], ...changes } as Primitive;
      return { primitives };
    }),
  replacePrimitive: (primitive) =>
    set((state) => {
      const index = state.primitives.findIndex((item) => item.id === primitive.id);
      if (index === -1) return state;
      const primitives = state.primitives.slice();
      primitives[index] = primitive;
      return { primitives };
    }),
  removePrimitive: (id) =>
    set((state) => {
      const index = state.primitives.findIndex((primitive) => primitive.id === id);
      if (index === -1) return state;
      const primitives = state.primitives.slice();
      primitives.splice(index, 1);
      return { primitives };
    }),
  applyDraft: (draft) =>
    set((state) => {
      if ("primitive" in draft) {
        const { primitive, sessionId } = draft;
        if (state.primitives.some((item) => item.id === primitive.id)) return state;
        return { remoteDrafts: { ...state.remoteDrafts, [primitive.id]: { primitive, sessionId } } };
      }
      const existing = state.remoteDrafts[draft.id];
      if (!existing || existing.sessionId !== draft.sessionId) return state;
      if ("clear" in draft) return { remoteDrafts: without(state.remoteDrafts, draft.id) };
      const stroke = existing.primitive;
      if (stroke.type !== "pen" && stroke.type !== "eraser") return state;
      if (stroke.points.length + draft.points.length > MAX_STROKE_POINTS) return state;
      const primitive = { ...stroke, points: [...stroke.points, ...draft.points] };
      return { remoteDrafts: { ...state.remoteDrafts, [draft.id]: { primitive, sessionId: draft.sessionId } } };
    }),
  upsertUser: (user) =>
    set((state) => {
      const existing = state.users.find((item) => item.sessionId === user.sessionId);
      if (existing) {
        return {
          users: state.users.map((item) =>
            item.sessionId === user.sessionId ? user : item
          ),
        };
      }
      return { users: [...state.users, user] };
    }),
  removeUser: (sessionId) =>
    set((state) => {
      const drafts = Object.entries(state.remoteDrafts).filter(([, draft]) => draft.sessionId !== sessionId);
      return {
        users: state.users.filter((user) => user.sessionId !== sessionId),
        remoteDrafts:
          drafts.length === Object.keys(state.remoteDrafts).length ? state.remoteDrafts : Object.fromEntries(drafts),
      };
    }),
}));
