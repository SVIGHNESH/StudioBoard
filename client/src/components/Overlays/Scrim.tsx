import { useEffect, useRef, useState } from "react";
import styles from "./Overlays.module.css";

/** Where focus goes when the most recent dialog closes. */
let openerOfLast: HTMLElement | null = null;

type ScrimProps = {
  onClose: () => void;
  children: React.ReactNode;
};

/**
 * Dims the board behind a dialog. A press on the scrim closes it, and focus
 * goes back to wherever it was when the dialog opened.
 */
export const Scrim = ({ onClose, children }: ScrimProps) => {
  const ref = useRef<HTMLDivElement | null>(null);
  // Read during the first render, before anything inside the dialog takes focus. A dialog
  // opened from another one returns to wherever the first one would have.
  const [returnTo] = useState(() => {
    const active = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    return active?.closest("[data-scrim]") ? openerOfLast : active;
  });

  useEffect(() => {
    openerOfLast = returnTo;
  }, [returnTo]);

  useEffect(() => {
    const node = ref.current;
    return () => {
      // Only a real close hands focus back. A cleanup that leaves the dialog on the page,
      // as React's development double run does, must not pull focus out of it.
      if (node?.isConnected) return;
      const focused = document.activeElement;
      if (focused && focused !== document.body) return;
      if (returnTo && document.contains(returnTo)) returnTo.focus({ preventScroll: true });
    };
  }, [returnTo]);

  return (
    <div
      ref={ref}
      className={styles.scrim}
      data-scrim
      onPointerDown={(event) => {
        if (event.target === ref.current) onClose();
      }}
      onKeyDown={(event) => {
        if (event.key === "Escape") {
          event.preventDefault();
          onClose();
        } else if (event.key === "Tab") {
          // Each dialog holds a single focus stop, so focus stays inside.
          event.preventDefault();
        }
      }}
    >
      {children}
    </div>
  );
};
