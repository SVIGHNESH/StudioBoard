import { lazy, Suspense, useCallback, useEffect, useLayoutEffect, useRef } from "react";
import { useCanvas } from "../../hooks/useCanvas";
import { useBoardStore } from "../../stores/boardStore";
import { useToolStore } from "../../stores/toolStore";
import { useUIStore } from "../../stores/uiStore";
import { useViewStore } from "../../stores/viewStore";
import type { Primitive, TextPrimitive } from "shared/primitives";
import { TextEditor } from "../TextEditor/TextEditor";
import { SelectionOverlay } from "../SelectionOverlay/SelectionOverlay";
import styles from "./Canvas.module.css";

// three.js is most of the bundle and only boards with 3D shapes need it.
const Canvas3D = lazy(() => import("../Canvas3D/Canvas3D").then((module) => ({ default: module.Canvas3D })));

type CanvasProps = {
  onCreatePrimitive: (primitive: Primitive) => void;
  onUpdatePrimitive: (id: string, changes: Partial<Primitive>, transient?: boolean) => void;
  onDeletePrimitive: (id: string) => void;
  onCursorMove: (x: number, y: number) => void;
  onDraft: (draft: Primitive) => void;
  onDraftEnd: (id: string, committed: boolean) => void;
};

/** Board units between grid dots at 100%. A major dot marks every fifth. */
const GRID_STEP = 20;

const cursorClasses: Record<string, string> = {
  pen: "cursor-pen",
  eraser: "cursor-eraser",
  text: "cursor-text",
  select: "cursor-select",
};

export const Canvas = ({
  onCreatePrimitive,
  onUpdatePrimitive,
  onDeletePrimitive,
  onCursorMove,
  onDraft,
  onDraftEnd,
}: CanvasProps) => {
  const activeTool = useToolStore((state) => state.activeTool);
  const grid = useUIStore((state) => state.grid);
  const gridRef = useRef<HTMLDivElement | null>(null);

  const {
    sceneRef,
    inputRef,
    containerRef,
    selectedId,
    selectedTextId,
    setSelectedTextId,
    draftText,
    changeDraftText,
    commitDraftText,
    cancelDraft,
    handlePointerDown,
    handlePointerMove,
    handlePointerUp,
  } = useCanvas({ onCreatePrimitive, onUpdatePrimitive, onDeletePrimitive, onCursorMove, onDraft, onDraftEnd });

  // Each selector returns the same object until that one primitive changes, so
  // edits elsewhere on the board do not re-render this component.
  const selectedPrimitive = useBoardStore((state) =>
    selectedId ? (state.primitives.find((primitive) => primitive.id === selectedId) ?? null) : null
  );
  const selectedText = useBoardStore((state) => {
    if (!selectedTextId) return null;
    const primitive = state.primitives.find((item) => item.id === selectedTextId);
    return primitive?.type === "text" ? primitive : null;
  });
  const activeText = draftText ?? selectedText;
  const has3d = useBoardStore((state) => state.primitives.some((primitive) => primitive.type === "shape3d"));

  const updateTransient = useCallback(
    (id: string, changes: Partial<Primitive>) => onUpdatePrimitive(id, changes, true),
    [onUpdatePrimitive]
  );
  const commit = useCallback((id: string) => onUpdatePrimitive(id, {}, false), [onUpdatePrimitive]);

  const changeText = useCallback(
    (id: string, changes: Partial<TextPrimitive>) => {
      if (!changeDraftText(id, changes)) updateTransient(id, changes);
    },
    [changeDraftText, updateTransient]
  );

  const commitText = useCallback(
    (id: string) => {
      if (commitDraftText(id)) return;
      setSelectedTextId((current) => (current === id ? null : current));
      const primitive = useBoardStore.getState().primitives.find((item) => item.id === id);
      // Text that was emptied would stay on the board as an invisible box.
      if (primitive?.type === "text" && primitive.text.trim() === "") onDeletePrimitive(id);
      else commit(id);
    },
    [commit, commitDraftText, onDeletePrimitive, setSelectedTextId]
  );

  useEffect(() => {
    const handler = (event: KeyboardEvent) => {
      if (event.key === "Escape") cancelDraft();
    };
    window.addEventListener("keydown", handler);
    return () => window.removeEventListener("keydown", handler);
  }, [cancelDraft]);

  // The dots follow the viewport without a React render. Zoomed far out, the spacing
  // grows fivefold at a time so the dots never crowd into a grey wash.
  useLayoutEffect(() => {
    const apply = () => {
      const element = gridRef.current;
      if (!element) return;
      const { scale, offsetX, offsetY } = useViewStore.getState().transform;
      let step = GRID_STEP;
      while (step * scale < 12) step *= 5;
      const minor = step * scale;
      const major = minor * 5;
      // Each tile has its dot in the middle, so shift by half a tile to put the dot on the grid point.
      element.style.backgroundSize = `${major}px ${major}px, ${minor}px ${minor}px`;
      element.style.backgroundPosition = `${offsetX - major / 2}px ${offsetY - major / 2}px, ${offsetX - minor / 2}px ${offsetY - minor / 2}px`;
    };
    apply();
    return useViewStore.subscribe(apply);
  }, []);

  return (
    <div className={`${styles.wrapper} ${cursorClasses[activeTool] ?? "cursor-shape"}`} ref={containerRef}>
      <div className={styles.grid} ref={gridRef} hidden={!grid} />
      {has3d && (
        <Suspense fallback={null}>
          <Canvas3D />
        </Suspense>
      )}
      <canvas ref={sceneRef} className={styles.scene} />
      <canvas
        ref={inputRef}
        data-input
        className={styles.canvas}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerCancel={handlePointerUp}
      />
      {activeText && (
        <TextEditor key={activeText.id} primitive={activeText} onChange={changeText} onCommit={commitText} />
      )}
      {selectedPrimitive && activeTool === "select" && (
        <SelectionOverlay primitive={selectedPrimitive} onUpdate={updateTransient} onCommit={commit} />
      )}
    </div>
  );
};
