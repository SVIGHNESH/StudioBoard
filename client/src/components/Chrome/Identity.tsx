import { useEffect, useRef, useState } from "react";
import { useBoardStore, type SyncStatus } from "../../stores/boardStore";
import styles from "./Chrome.module.css";

const LABELS: Record<SyncStatus, string> = {
  connecting: "Connecting",
  saving: "Saving",
  saved: "Saved",
  offline: "Offline",
};

const DETAILS: Record<SyncStatus, string> = {
  connecting: "Joining the board",
  saving: "Sending your latest changes",
  saved: "Every change is on the server",
  offline: "Can't reach the board server. Your changes are kept and sync when it's back.",
};

// Most edits are confirmed within a frame or two. Only a wait this long is worth showing.
const SAVING_DELAY_MS = 700;

/** The sync status, held back while saving so a quick round trip never flickers the label. */
const useShownStatus = () => {
  const [shown, setShown] = useState<SyncStatus>(() => useBoardStore.getState().status);
  useEffect(() => {
    let timer = 0;
    const apply = (status: SyncStatus) => {
      window.clearTimeout(timer);
      if (status === "saving") timer = window.setTimeout(() => setShown("saving"), SAVING_DELAY_MS);
      else setShown(status);
    };
    apply(useBoardStore.getState().status);
    const unsubscribe = useBoardStore.subscribe((state, previous) => {
      if (state.status !== previous.status) apply(state.status);
    });
    return () => {
      window.clearTimeout(timer);
      unsubscribe();
    };
  }, []);
  return shown;
};

type IdentityProps = { onRename: (title: string) => void };

/** The product, whether the board is saved, and the board's shared name. */
export const Identity = ({ onRename }: IdentityProps) => {
  const title = useBoardStore((state) => state.title);
  const status = useShownStatus();
  const [draft, setDraft] = useState<string | null>(null);
  const cancelled = useRef(false);

  useEffect(() => {
    document.title = title ? `${title} - Studio Board` : "Studio Board";
  }, [title]);

  const commit = () => {
    if (draft !== null && !cancelled.current) onRename(draft);
    cancelled.current = false;
    setDraft(null);
  };

  return (
    <header className={`${styles.q} ${styles.id}`}>
      <p>
        Studio Board
        <span className={styles.status} data-status={status} title={DETAILS[status]} role="status">
          {status === "offline" && <i aria-hidden="true" />}
          {LABELS[status]}
        </span>
      </p>
      <input
        className={styles.title}
        value={draft ?? title}
        placeholder="Untitled board"
        aria-label="Board name, shared with everyone on the board"
        spellCheck={false}
        maxLength={80}
        onFocus={(event) => {
          setDraft(title);
          event.currentTarget.select();
        }}
        onChange={(event) => setDraft(event.target.value)}
        onBlur={commit}
        onKeyDown={(event) => {
          if (event.key === "Enter") event.currentTarget.blur();
          else if (event.key === "Escape") {
            cancelled.current = true;
            event.currentTarget.blur();
          }
        }}
      />
    </header>
  );
};
