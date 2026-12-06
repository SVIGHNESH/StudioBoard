import type { BoardActions } from "../../lib/actions";
import { useUIStore } from "../../stores/uiStore";
import { CommandPalette } from "../Overlays/CommandPalette";
import { KeysDialog } from "../Overlays/KeysDialog";
import { Hint } from "./Hint";
import { IconSprite } from "./Icons";
import { Identity } from "./Identity";
import { Island } from "./Island";
import { Meta } from "./Meta";
import { Toasts } from "./Toasts";
import { Zoom } from "./Zoom";
import styles from "./Chrome.module.css";

/**
 * Everything drawn over the board. The order matters: the hint and the zoom
 * group follow the island so they can step aside while it is in use.
 */
export const BoardChrome = ({ actions }: { actions: BoardActions }) => {
  const overlay = useUIStore((state) => state.overlay);
  const openOverlay = useUIStore((state) => state.openOverlay);
  const close = () => openOverlay(null);

  return (
    <>
      <IconSprite />
      <Identity onRename={actions.setTitle} />
      <Meta onRename={actions.rename} onColor={actions.setPresenceColor} onShare={actions.share} />
      <Island onUndo={actions.undo} onRedo={actions.redo} onOpenPalette={() => openOverlay("palette")} />
      <Hint />
      <Zoom onReset={actions.resetZoom} onZoomIn={actions.zoomIn} onZoomOut={actions.zoomOut} onFit={actions.fit} />
      <div className={`${styles.q} ${styles.mhist}`} role="group" aria-label="History">
        <button type="button" className={styles.t} onClick={actions.undo}>
          Undo
        </button>
        <button type="button" className={styles.t} onClick={actions.redo}>
          Redo
        </button>
      </div>
      <button
        type="button"
        className={`${styles.q} ${styles.help}`}
        onClick={() => openOverlay("keys")}
        aria-label="Keyboard shortcuts"
        aria-haspopup="dialog"
      >
        ?
      </button>
      <Toasts />
      {overlay === "palette" && (
        <CommandPalette actions={actions} onClose={close} onOpenKeys={() => openOverlay("keys")} />
      )}
      {overlay === "keys" && <KeysDialog onClose={close} />}
    </>
  );
};
