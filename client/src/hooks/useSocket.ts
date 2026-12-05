import { useEffect, useMemo, useState } from "react";
import { BoardSync } from "../lib/boardSync";

const serverUrl = import.meta.env.VITE_SERVER_URL || "http://localhost:3001";

/** Connects the board to the server for as long as the component is mounted. */
export const useSocket = (boardId: string) => {
  const sync = useMemo(() => new BoardSync(boardId, serverUrl), [boardId]);
  const [socketError, setSocketError] = useState<string | null>(null);

  useEffect(() => {
    sync.connect(setSocketError);
    return () => sync.disconnect();
  }, [sync]);

  return { sync, socketError };
};
