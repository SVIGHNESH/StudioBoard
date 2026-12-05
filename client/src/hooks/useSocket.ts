import { useEffect, useMemo, useRef, useState } from "react";
import { io, Socket } from "socket.io-client";
import type {
  BoardSyncPayload,
  CursorMovePayload,
  PrimitiveDeletePayload,
  PrimitiveUpdatePayload,
  UserRenamePayload,
  UserUpdatePayload,
} from "shared/events";
import type { Primitive } from "shared/primitives";
import type { UserPresence } from "shared/user";
import { useBoardStore } from "../stores/boardStore";
import { useUserStore } from "../stores/userStore";
import { SOCKET_EVENTS } from "../lib/constants";

const serverUrl = import.meta.env.VITE_SERVER_URL || "http://localhost:3001";

export const useSocket = (boardId: string) => {
  const { setPrimitives, addPrimitive, updatePrimitive, removePrimitive, setUsers, upsertUser, removeUser } =
    useBoardStore();
  const joined = useRef(false);
  const [socketError, setSocketError] = useState<string | null>(null);

  const socket: Socket = useMemo(() => io(serverUrl, { autoConnect: false }), []);

  useEffect(() => {
    const cleanups: (() => void)[] = [];
    const listen = <T,>(event: string, handler: (payload: T) => void) => {
      socket.on(event, handler);
      cleanups.push(() => socket.off(event, handler));
    };
    listen("connect", () => {
      const { sessionId, name, color } = useUserStore.getState();
      socket.emit(SOCKET_EVENTS.JOIN, { boardId, user: { sessionId, name, color } });
    });
    listen("disconnect", () => {
      joined.current = false;
      setSocketError("Connection lost. Reconnecting to the board…");
      if (!socket.active) socket.connect();
    });
    listen("connect_error", () => setSocketError("Unable to connect to the board."));
    listen("board:error", (message: string) => setSocketError(message));
    listen(SOCKET_EVENTS.BOARD_SYNC, (payload: BoardSyncPayload) => {
      joined.current = true;
      setSocketError(null);
      setPrimitives(payload.primitives);
      setUsers(payload.users);
    });

    listen(SOCKET_EVENTS.PRIMITIVE_CREATED, (primitive: Primitive) => {
      addPrimitive(primitive);
    });

    listen(SOCKET_EVENTS.PRIMITIVE_UPDATED, (payload: PrimitiveUpdatePayload) => {
      updatePrimitive(payload.id, payload.changes);
    });

    listen(SOCKET_EVENTS.PRIMITIVE_DELETED, (payload: PrimitiveDeletePayload) => {
      removePrimitive(payload.id);
    });

    listen(SOCKET_EVENTS.USER_JOINED, (user: UserPresence) => {
      upsertUser(user);
    });

    listen(SOCKET_EVENTS.USER_RENAMED, (payload: { sessionId: string; name: string }) => {
      const existing = useBoardStore.getState().users.find((u) => u.sessionId === payload.sessionId);
      if (!existing) return;
      upsertUser({ ...existing, name: payload.name });
    });

    listen(SOCKET_EVENTS.USER_UPDATED, (payload: { sessionId: string; name?: string; color?: string }) => {
      const existing = useBoardStore.getState().users.find((u) => u.sessionId === payload.sessionId);
      if (!existing) return;
      upsertUser({ ...existing, ...payload });
    });

    listen(SOCKET_EVENTS.USER_LEFT, (payload: { sessionId: string }) => {
      removeUser(payload.sessionId);
    });

    socket.connect();
    return () => {
      cleanups.forEach(cleanup => cleanup());
      joined.current = false;
      socket.disconnect();
    };
  }, [boardId, socket, setPrimitives, addPrimitive, updatePrimitive, removePrimitive, setUsers, upsertUser, removeUser]);

  const canEdit = () => {
    if (!joined.current) {
      setSocketError("Connect to the board before editing.");
      return false;
    }
    setSocketError(null);
    return true;
  };

  const emitPrimitive = (primitive: Primitive) => {
    if (!canEdit()) return;
    addPrimitive({ ...primitive, createdBy: socket.id! });
    socket.emit(SOCKET_EVENTS.PRIMITIVE_CREATE, primitive);
  };

  const emitPrimitiveUpdate = (payload: PrimitiveUpdatePayload) => {
    if (!canEdit()) return;
    updatePrimitive(payload.id, payload.changes);
    socket.emit(SOCKET_EVENTS.PRIMITIVE_UPDATE, payload);
  };

  const emitPrimitiveDelete = (payload: PrimitiveDeletePayload) => {
    if (!canEdit()) return;
    socket.emit(SOCKET_EVENTS.PRIMITIVE_DELETE, payload);
  };

  const emitCursorMove = (payload: CursorMovePayload) => {
    if (joined.current) socket.volatile.emit(SOCKET_EVENTS.CURSOR_MOVE, payload);
  };

  const emitRename = (payload: UserRenamePayload) => {
    if (!canEdit()) return;
    socket.emit(SOCKET_EVENTS.USER_RENAME, payload);
  };

  const emitUserUpdate = (payload: UserUpdatePayload) => {
    if (!canEdit()) return;
    socket.emit(SOCKET_EVENTS.USER_UPDATE, payload);
  };

  const emitUndo = () => canEdit() && socket.emit(SOCKET_EVENTS.UNDO);
  const emitRedo = () => canEdit() && socket.emit(SOCKET_EVENTS.REDO);

  return {
    socket,
    socketError,
    emitPrimitive,
    emitPrimitiveUpdate,
    emitPrimitiveDelete,
    emitCursorMove,
    emitRename,
    emitUserUpdate,
    emitUndo,
    emitRedo,
  };
};
