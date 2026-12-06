import { useEffect, useState } from "react";
import { Board } from "./components/Board/Board";
import { createId } from "./lib/uuid";

const serverUrl = import.meta.env.VITE_SERVER_URL || "http://localhost:3001";

// The server accepts any generated board id, so a new board needs no request
// before it can be shown and drawn on.
const resolveBoardId = () => {
  const existing = window.location.pathname.split("/").filter(Boolean)[0];
  if (existing) return existing;
  const id = createId();
  window.history.replaceState({}, "", `/${id}`);
  return id;
};

function App() {
  const [boardId] = useState(resolveBoardId);

  useEffect(() => {
    const keepAlive = () => {
      fetch(`${serverUrl}/health`).catch(() => null);
    };
    keepAlive();
    const interval = window.setInterval(keepAlive, 60000);
    return () => window.clearInterval(interval);
  }, []);

  return <Board boardId={boardId} />;
}

export default App;
