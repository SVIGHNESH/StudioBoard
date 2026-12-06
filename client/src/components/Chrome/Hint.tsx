import { useEffect, useRef, useState } from "react";
import { useToolStore } from "../../stores/toolStore";
import { toolById } from "../../lib/tools";
import styles from "./Chrome.module.css";

const AFTER_CHANGE_MS = 2200;
const AFTER_FIRST_TOUCH_MS = 1400;

/**
 * The current tool, in plain type on the board. It shows when the tool
 * changes and then leaves. The first one orients a newcomer and stays until
 * they touch the board or press a key.
 */
export const Hint = () => {
  const activeTool = useToolStore((state) => state.activeTool);
  const [show, setShow] = useState(true);
  const timer = useRef(0);

  useEffect(() => {
    const hideIn = (ms: number) => {
      window.clearTimeout(timer.current);
      timer.current = window.setTimeout(() => setShow(false), ms);
    };
    const dismissFirst = () => {
      window.removeEventListener("pointerdown", dismissFirst, true);
      window.removeEventListener("keydown", dismissFirst, true);
      if (!timer.current) hideIn(AFTER_FIRST_TOUCH_MS);
    };
    window.addEventListener("pointerdown", dismissFirst, true);
    window.addEventListener("keydown", dismissFirst, true);
    const unsubscribe = useToolStore.subscribe((state, previous) => {
      if (state.activeTool === previous.activeTool) return;
      setShow(true);
      hideIn(AFTER_CHANGE_MS);
    });
    return () => {
      window.removeEventListener("pointerdown", dismissFirst, true);
      window.removeEventListener("keydown", dismissFirst, true);
      window.clearTimeout(timer.current);
      unsubscribe();
    };
  }, []);

  const tool = toolById[activeTool];
  return (
    <div className={`${styles.q} ${styles.hint}`} data-show={show} aria-live="polite">
      <b>{tool.label}</b>
      <span>{tool.hint}</span>
      <kbd>{tool.key}</kbd>
    </div>
  );
};
