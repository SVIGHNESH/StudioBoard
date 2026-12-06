import { useEffect, useMemo, useRef } from "react";
import { BoardSync } from "../lib/boardSync";

const serverUrl = import.meta.env.VITE_SERVER_URL || "http://localhost:3001";

/**
 * Connects the board to the server for as long as the component is mounted.
 * Sync state is published on the board store; `onError` hears refusals.
 */
export const useSocket = (boardId: string, onError: (message: string) => void) => {
  const sync = useMemo(() => new BoardSync(boardId, serverUrl), [boardId]);
  const onErrorRef = useRef(onError);

  useEffect(() => {
    onErrorRef.current = onError;
  }, [onError]);

  useEffect(() => {
    sync.connect((message) => onErrorRef.current(message));
    return () => sync.disconnect();
  }, [sync]);

  return { sync };
};
