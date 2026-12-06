import { useViewStore } from "../../stores/viewStore";
import styles from "./Chrome.module.css";

type ZoomProps = {
  onReset: () => void;
  onZoomIn: () => void;
  onZoomOut: () => void;
  onFit: () => void;
};

/** The zoom level. Hovering reveals the controls. Re-renders only when the rounded percentage changes. */
export const Zoom = ({ onReset, onZoomIn, onZoomOut, onFit }: ZoomProps) => {
  const percent = useViewStore((state) => Math.round(state.transform.scale * 100));
  return (
    <div className={`${styles.q} ${styles.zoom}`} role="group" aria-label="Zoom">
      <button type="button" className={styles.t} onClick={onReset} aria-label={`Zoom ${percent}%. Reset to 100%`}>
        {percent}%
      </button>
      <button type="button" className={`${styles.t} ${styles.aux}`} onClick={onZoomOut} aria-label="Zoom out">
        &minus;
      </button>
      <button type="button" className={`${styles.t} ${styles.aux}`} onClick={onZoomIn} aria-label="Zoom in">
        +
      </button>
      <button type="button" className={`${styles.t} ${styles.aux}`} onClick={onFit}>
        Fit
      </button>
    </div>
  );
};
