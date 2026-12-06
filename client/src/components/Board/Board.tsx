import { useEffect, useMemo, useRef } from "react";
import type { Primitive } from "shared/primitives";
import { Canvas } from "../Canvas/Canvas";
import { BoardChrome } from "../Chrome/BoardChrome";
import { RemoteCursors } from "../RemoteCursors/RemoteCursors";
import { useSocket } from "../../hooks/useSocket";
import { useExport } from "../../hooks/useExport";
import type { BoardActions } from "../../lib/actions";
import { boardBounds } from "../../lib/geometry";
import { uploadImage } from "../../lib/imageUpload";
import { isTyping, toolKeyMap } from "../../lib/keyboard";
import { INKS, stepWidth } from "../../lib/tools";
import { createId } from "../../lib/uuid";
import { useBoardStore } from "../../stores/boardStore";
import { useToolStore } from "../../stores/toolStore";
import { useUIStore } from "../../stores/uiStore";
import { useUserStore } from "../../stores/userStore";
import { fitTo, resetZoom, useViewStore, viewCenter, zoomBy } from "../../stores/viewStore";
import styles from "./Board.module.css";

type BoardProps = {
  boardId: string;
};

const serverUrl = import.meta.env.VITE_SERVER_URL || "http://localhost:3001";
const MAX_IMAGE_WIDTH = 800;
const ZOOM_STEP = 1.2;

const toast = (message: string, tone?: "info" | "error") => useUIStore.getState().toast(message, tone);

export const Board = ({ boardId }: BoardProps) => {
  const { sync } = useSocket(boardId, (message) => toast(message, "error"));
  const exportCanvas = useExport();
  const fileRef = useRef<HTMLInputElement | null>(null);

  const actions = useMemo(() => {
    const addImage = async (file: File, dropPoint?: { x: number; y: number }) => {
      try {
        const result = await uploadImage(file, serverUrl);
        const scale = result.width > MAX_IMAGE_WIDTH ? MAX_IMAGE_WIDTH / result.width : 1;
        const width = result.width * scale;
        const height = result.height * scale;
        // Without a drop point the image lands in the middle of what is on screen.
        const center = viewCenter();
        const at = dropPoint ?? { x: center.x - width / 2, y: center.y - height / 2 };
        const primitive: Primitive = {
          id: createId(),
          type: "image",
          x: at.x,
          y: at.y,
          width,
          height,
          src: result.url,
          rotation: 0,
          createdBy: useUserStore.getState().sessionId,
        };
        sync.create(primitive);
        toast("Image added");
      } catch (error) {
        toast(error instanceof Error ? error.message : "The image could not be uploaded", "error");
      }
    };

    return {
      undo: sync.undo,
      redo: sync.redo,
      share: () => {
        const url = window.location.href;
        const copied = navigator.clipboard?.writeText(url) ?? Promise.reject(new Error("No clipboard"));
        copied.then(
          () => toast("Board link copied"),
          () => toast("Couldn't copy. The link is in the address bar.", "error")
        );
      },
      upload: () => fileRef.current?.click(),
      exportPNG: (withGrid) => {
        const { primitives } = useBoardStore.getState();
        if (primitives.length === 0) {
          toast("Nothing on the board to export yet");
          return;
        }
        exportCanvas(primitives, withGrid);
        toast(withGrid ? "Exported PNG with grid" : "Exported PNG");
      },
      toggleGrid: () => {
        const { grid, setGrid } = useUIStore.getState();
        setGrid(!grid);
      },
      toggle3d: () => {
        const { auto3dEnabled, setAuto3dEnabled } = useToolStore.getState();
        setAuto3dEnabled(!auto3dEnabled);
        toast(auto3dEnabled ? "Auto 3D off" : "Auto 3D on. Closed pen shapes turn 3D");
      },
      fit: () => fitTo(boardBounds(useBoardStore.getState().primitives)),
      zoomIn: () => zoomBy(ZOOM_STEP),
      zoomOut: () => zoomBy(1 / ZOOM_STEP),
      resetZoom,
      setTitle: sync.setTitle,
      rename: (name) => {
        useUserStore.getState().setName(name);
        sync.rename(name);
      },
      setPresenceColor: (color) => {
        useUserStore.getState().setColor(color);
        sync.updateUser({ color });
      },
      addImage,
    } satisfies BoardActions & { addImage: typeof addImage };
  }, [sync, exportCanvas]);

  // One listener owns the board's shortcuts. Dialogs handle their own keys while open.
  useEffect(() => {
    const handleKey = (event: KeyboardEvent) => {
      const key = event.key;
      const lower = key.toLowerCase();
      const mod = event.metaKey || event.ctrlKey;
      const ui = useUIStore.getState();

      if (mod && lower === "k") {
        event.preventDefault();
        ui.openOverlay(ui.overlay === "palette" ? null : "palette");
        return;
      }
      if (ui.overlay || event.defaultPrevented) return;
      if (mod && lower === "s") {
        event.preventDefault();
        actions.exportPNG(false);
        return;
      }
      if (isTyping(event.target)) return;
      if (mod && (lower === "z" || lower === "y")) {
        event.preventDefault();
        if (lower === "y" || event.shiftKey) actions.redo();
        else actions.undo();
        return;
      }
      if (mod || event.altKey) return;

      const tools = useToolStore.getState();
      let handled = true;
      if (key === "/") ui.openOverlay("palette");
      else if (key === "?") ui.openOverlay("keys");
      else if (/^[1-8]$/.test(key)) tools.setStrokeColor(INKS[Number(key) - 1].hex);
      else if (key === "[" || key === "]") tools.setStrokeWidth(stepWidth(tools.strokeWidth, key === "]" ? 1 : -1));
      else if (key === "=" || key === "+") actions.zoomIn();
      else if (key === "-" || key === "_") actions.zoomOut();
      else if (key === "0") actions.resetZoom();
      else if (lower === "f") actions.fit();
      else if (toolKeyMap[lower]) tools.setActiveTool(toolKeyMap[lower]);
      else handled = false;
      if (handled) event.preventDefault();
    };

    window.addEventListener("keydown", handleKey);
    return () => window.removeEventListener("keydown", handleKey);
  }, [actions]);

  // A board that already has drawings opens framed around them, unless the view has been moved.
  useEffect(() => {
    return useBoardStore.subscribe((state, previous) => {
      if (!state.loaded || previous.loaded || state.primitives.length === 0) return;
      const { scale, offsetX, offsetY } = useViewStore.getState().transform;
      if (scale === 1 && offsetX === 0 && offsetY === 0) fitTo(boardBounds(state.primitives), 1);
    });
  }, []);

  const handleDrop = (event: React.DragEvent<HTMLDivElement>) => {
    event.preventDefault();
    const file = Array.from(event.dataTransfer.files).find((item) => item.type.startsWith("image/"));
    if (!file) return;
    const { scale, offsetX, offsetY } = useViewStore.getState().transform;
    actions.addImage(file, { x: (event.clientX - offsetX) / scale, y: (event.clientY - offsetY) / scale });
  };

  return (
    <div className={styles.root} onDragOver={(event) => event.preventDefault()} onDrop={handleDrop}>
      <Canvas
        onCreatePrimitive={sync.create}
        onUpdatePrimitive={sync.update}
        onDeletePrimitive={sync.remove}
        onCursorMove={sync.cursor}
        onDraft={sync.showDraft}
        onDraftEnd={sync.endDraft}
      />
      <RemoteCursors onCursor={sync.onCursor} />
      <BoardChrome actions={actions} />
      <input
        ref={fileRef}
        type="file"
        accept="image/*"
        hidden
        onChange={(event) => {
          const file = event.target.files?.[0];
          event.currentTarget.value = "";
          if (file) actions.addImage(file);
        }}
      />
    </div>
  );
};
