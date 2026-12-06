import { useEffect, useRef } from "react";
import { useBoardStore } from "../../stores/boardStore";
import { useViewStore } from "../../stores/viewStore";
import styles from "./RemoteCursors.module.css";

type CursorSource = (listener: (sessionId: string, x: number, y: number) => void) => () => void;

type RemoteCursorsProps = {
  /** Subscribes to collaborators' cursor positions, in board coordinates. */
  onCursor: CursorSource;
};

type Cursor = { x: number; y: number; targetX: number; targetY: number };

// Positions arrive about 30 times a second. Easing toward the latest one over
// roughly this long turns those steps into continuous motion.
const SMOOTHING_MS = 45;

export const RemoteCursors = ({ onCursor }: RemoteCursorsProps) => {
  const users = useBoardStore((state) => state.users);
  const selfId = useBoardStore((state) => state.selfId);
  const elements = useRef(new Map<string, HTMLDivElement>());

  useEffect(() => {
    const cursors = new Map<string, Cursor>();
    let frame = 0;
    let previous = 0;

    // Moves the cursor elements directly. Cursor traffic never re-renders React.
    const step = (now: number) => {
      frame = 0;
      const blend = previous ? 1 - Math.exp(-(now - previous) / SMOOTHING_MS) : 1;
      previous = now;
      const { scale, offsetX, offsetY } = useViewStore.getState().transform;
      let moving = false;
      for (const [sessionId, cursor] of cursors) {
        const element = elements.current.get(sessionId);
        if (!element) {
          cursors.delete(sessionId);
          continue;
        }
        const dx = cursor.targetX - cursor.x;
        const dy = cursor.targetY - cursor.y;
        if (Math.hypot(dx, dy) * scale < 0.5) {
          cursor.x = cursor.targetX;
          cursor.y = cursor.targetY;
        } else {
          cursor.x += dx * blend;
          cursor.y += dy * blend;
          moving = true;
        }
        element.style.transform = `translate(${cursor.x * scale + offsetX}px, ${cursor.y * scale + offsetY}px)`;
        element.style.visibility = "visible";
      }
      if (moving) frame = requestAnimationFrame(step);
      else previous = 0;
    };
    const schedule = () => {
      if (!frame) frame = requestAnimationFrame(step);
    };

    const unsubscribeCursor = onCursor((sessionId, x, y) => {
      const cursor = cursors.get(sessionId);
      if (cursor) {
        cursor.targetX = x;
        cursor.targetY = y;
      } else {
        cursors.set(sessionId, { x, y, targetX: x, targetY: y });
      }
      schedule();
    });
    const unsubscribeView = useViewStore.subscribe(schedule);

    return () => {
      if (frame) cancelAnimationFrame(frame);
      unsubscribeCursor();
      unsubscribeView();
    };
  }, [onCursor]);

  return (
    <div className={styles.layer}>
      {users.filter((user) => user.sessionId !== selfId).map((user) => (
        <div
          key={user.sessionId}
          className={styles.cursor}
          style={{ "--c": user.color } as React.CSSProperties}
          ref={(element) => {
            if (element) elements.current.set(user.sessionId, element);
            else elements.current.delete(user.sessionId);
          }}
        >
          <svg className={styles.arrow} viewBox="0 0 18 18" aria-hidden="true">
            <path d="M2 2l5.6 13.6 2.1-5.7 5.7-2.1z" />
          </svg>
          <span className={styles.label}>{user.name}</span>
        </div>
      ))}
    </div>
  );
};
