import { useEffect, useState } from "react";
import { Canvas } from "../Canvas/Canvas";
import { Toolbar } from "../Toolbar/Toolbar";
import { UserPresence } from "../UserPresence/UserPresence";
import { NameEditor } from "../NameEditor/NameEditor";
import { useSocket } from "../../hooks/useSocket";
import { useExport } from "../../hooks/useExport";
import { useBoardStore } from "../../stores/boardStore";
import { RemoteCursors } from "../RemoteCursors/RemoteCursors";
import { toolKeyMap } from "../../lib/keyboard";
import { useToolStore } from "../../stores/toolStore";
import { useUserStore } from "../../stores/userStore";
import { useViewStore } from "../../stores/viewStore";
import { uploadImage } from "../../lib/imageUpload";
import type { Primitive } from "shared/primitives";
import { createId } from "../../lib/uuid";
import styles from "./Board.module.css";
import { ExportDialog } from "../ExportDialog/ExportDialog";
import { ToolHints } from "../ToolHints/ToolHints";

type BoardProps = {
  boardId: string;
};

const serverUrl = import.meta.env.VITE_SERVER_URL || "http://localhost:3001";

const isTyping = (target: EventTarget | null) =>
  target instanceof HTMLElement && (target.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName));

export const Board = ({ boardId }: BoardProps) => {
  const { sync, socketError } = useSocket(boardId);
  const exportCanvas = useExport();
  const setActiveTool = useToolStore((state) => state.setActiveTool);
  const [exportOpen, setExportOpen] = useState(false);
  const [uploadError, setUploadError] = useState<string | null>(null);

  const insertImagePrimitive = (payload: { url: string; width: number; height: number; x: number; y: number }) => {
    const maxWidth = 800;
    const scale = payload.width > maxWidth ? maxWidth / payload.width : 1;
    const primitive: Primitive = {
      id: createId(),
      type: "image",
      x: payload.x,
      y: payload.y,
      width: payload.width * scale,
      height: payload.height * scale,
      src: payload.url,
      rotation: 0,
      createdBy: useUserStore.getState().sessionId,
    };
    sync.create(primitive);
  };

  const handleUploadImage = async (file: File, dropPoint?: { x: number; y: number }) => {
    try {
      setUploadError(null);
      const result = await uploadImage(file, serverUrl);
      const point = dropPoint ?? { x: 120, y: 120 };
      insertImagePrimitive({ url: result.url, width: result.width, height: result.height, x: point.x, y: point.y });
    } catch (error) {
      const message = error instanceof Error ? error.message : "Failed to upload image";
      setUploadError(message);
    }
  };

  const handleDrop = (event: React.DragEvent<HTMLDivElement>) => {
    event.preventDefault();
    const file = Array.from(event.dataTransfer.files).find((item) => item.type.startsWith("image/"));
    if (!file) return;
    const { scale, offsetX, offsetY } = useViewStore.getState().transform;
    handleUploadImage(file, { x: (event.clientX - offsetX) / scale, y: (event.clientY - offsetY) / scale });
  };

  useEffect(() => {
    const handleKey = (event: KeyboardEvent) => {
      // Shortcuts would otherwise fire while someone types into a text box or their name.
      if (isTyping(event.target)) return;
      const key = event.key.toLowerCase();
      if ((event.metaKey || event.ctrlKey) && key === "z") {
        if (event.shiftKey) {
          sync.redo();
        } else {
          sync.undo();
        }
        event.preventDefault();
        return;
      }

      if ((event.metaKey || event.ctrlKey) && key === "s") {
        setExportOpen(true);
        event.preventDefault();
        return;
      }

      if (toolKeyMap[key] && !event.metaKey && !event.ctrlKey && !event.altKey) {
        setActiveTool(toolKeyMap[key]);
      }
    };

    window.addEventListener("keydown", handleKey);
    return () => window.removeEventListener("keydown", handleKey);
  }, [sync, setActiveTool]);

  return (
    <div
      className={styles.root}
      onDragOver={(event) => event.preventDefault()}
      onDrop={handleDrop}
    >
      <div className={styles.grain} />
      <Canvas
        onCreatePrimitive={sync.create}
        onUpdatePrimitive={sync.update}
        onDeletePrimitive={sync.remove}
        onCursorMove={sync.cursor}
        onDraft={sync.showDraft}
        onDraftEnd={sync.endDraft}
      />
      <RemoteCursors onCursor={sync.onCursor} />
      <NameEditor
        onRename={sync.rename}
        onColorChange={(color) => sync.updateUser({ color })}
      />
      <UserPresence />
      <ToolHints />
      <Toolbar
        onUndo={sync.undo}
        onRedo={sync.redo}
        onExport={() => setExportOpen(true)}
        onUploadImage={(file) => handleUploadImage(file)}
      />
      {(uploadError || socketError) && <div role="alert" className={styles.uploadError}>{uploadError || socketError}</div>}
      <ExportDialog
        isOpen={exportOpen}
        onClose={() => setExportOpen(false)}
        onConfirm={(withGrid) => {
          exportCanvas(useBoardStore.getState().primitives, withGrid);
          setExportOpen(false);
        }}
      />
    </div>
  );
};
