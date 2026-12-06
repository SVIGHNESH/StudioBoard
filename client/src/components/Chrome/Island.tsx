import { useToolStore } from "../../stores/toolStore";
import { usePopover } from "../../hooks/usePopover";
import { INKS, sameColor, TOOLS, WIDTHS } from "../../lib/tools";
import { MOD } from "../../lib/keyboard";
import { Icon } from "./Icons";
import styles from "./Chrome.module.css";

type IslandProps = {
  onUndo: () => void;
  onRedo: () => void;
  onOpenPalette: () => void;
};

/** The one dark pill: tools, ink, history, and the way into everything else. */
export const Island = ({ onUndo, onRedo, onOpenPalette }: IslandProps) => {
  const activeTool = useToolStore((state) => state.activeTool);
  const setActiveTool = useToolStore((state) => state.setActiveTool);
  const color = useToolStore((state) => state.strokeColor);
  const width = useToolStore((state) => state.strokeWidth);
  const setColor = useToolStore((state) => state.setStrokeColor);
  const setWidth = useToolStore((state) => state.setStrokeWidth);
  const { open: inkOpen, setOpen: setInkOpen, ref: inkRef } = usePopover<HTMLDivElement>();
  const isCustom = !INKS.some((swatch) => sameColor(swatch.hex, color));

  return (
    <nav
      className={`${styles.q} ${styles.island}`}
      aria-label="Tools"
      style={{ "--sb-color": color, "--sb-width": `${width}px` } as React.CSSProperties}
    >
      {TOOLS.map((tool) => (
        <button
          key={tool.id}
          type="button"
          className={styles.ib}
          aria-label={tool.label}
          aria-pressed={activeTool === tool.id}
          onClick={() => setActiveTool(tool.id)}
        >
          <Icon name={tool.id} />
          <span className={styles.tip}>
            {tool.label}
            <kbd>{tool.key}</kbd>
          </span>
        </button>
      ))}
      <span className={styles.sep} />
      <div className={`${styles.pop} ${styles.inkpop}`} ref={inkRef} data-open={inkOpen}>
        <button
          type="button"
          className={styles.ib}
          aria-label="Ink colour and stroke width"
          aria-expanded={inkOpen}
          aria-haspopup="dialog"
          onClick={() => setInkOpen(!inkOpen)}
        >
          <span className={styles.inkchip}>
            <span className={styles.inkdot} />
          </span>
          <span className={styles.tip}>
            Ink and stroke<kbd>1-8</kbd>
            <kbd>[ ]</kbd>
          </span>
        </button>
        {inkOpen && (
          <div className={styles.sheet} role="dialog" aria-label="Ink and stroke">
            <div className={styles.inkrow} role="group" aria-label="Ink colour">
              {INKS.map((swatch) => (
                <button
                  key={swatch.hex}
                  type="button"
                  className={styles.sw}
                  style={{ "--c": swatch.hex } as React.CSSProperties}
                  aria-label={swatch.name}
                  aria-pressed={sameColor(swatch.hex, color)}
                  onClick={() => setColor(swatch.hex)}
                />
              ))}
              <label
                className={`${styles.sw} ${styles.custom}`}
                data-active={isCustom}
                aria-label="Custom colour"
                title="Custom colour"
              >
                <input
                  type="color"
                  value={color.length === 7 ? color.toLowerCase() : "#111111"}
                  onChange={(event) => setColor(event.target.value)}
                  aria-label="Custom colour"
                />
              </label>
            </div>
            <div className={styles.inkrow} role="group" aria-label="Stroke width">
              {WIDTHS.map((step) => (
                <button
                  key={step.width}
                  type="button"
                  className={styles.wt}
                  style={{ "--w": `${step.width}px` } as React.CSSProperties}
                  aria-pressed={width === step.width}
                  onClick={() => setWidth(step.width)}
                >
                  {step.name}
                </button>
              ))}
            </div>
          </div>
        )}
      </div>
      <span className={styles.sep} />
      <button type="button" className={`${styles.ib} ${styles.history}`} aria-label="Undo" onClick={onUndo}>
        <Icon name="undo" />
        <span className={styles.tip}>
          Undo<kbd>{MOD} Z</kbd>
        </span>
      </button>
      <button type="button" className={`${styles.ib} ${styles.history}`} aria-label="Redo" onClick={onRedo}>
        <Icon name="redo" />
        <span className={styles.tip}>
          Redo<kbd>{MOD} Shift Z</kbd>
        </span>
      </button>
      <span className={styles.sep} />
      <button
        type="button"
        className={styles.find}
        aria-label="Open command palette"
        aria-haspopup="dialog"
        onClick={onOpenPalette}
      >
        <Icon name="search" />
        <span>Search</span>
        <kbd>{MOD} K</kbd>
        <span className={styles.tip}>Everything else lives here</span>
      </button>
    </nav>
  );
};
