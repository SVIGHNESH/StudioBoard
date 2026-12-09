import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import type { Primitive, TextPrimitive } from "shared/primitives";
import { detectShape3d } from "../lib/detectShape3d";
import { roundPoint, simplifyPoints } from "../lib/geometry";
import { isTyping } from "../lib/keyboard";
import { hitTestTopmost } from "../lib/hitTest";
import { SceneRenderer } from "../lib/sceneRenderer";
import { createId } from "../lib/uuid";
import { useBoardStore } from "../stores/boardStore";
import { useToolStore } from "../stores/toolStore";
import { useUIStore } from "../stores/uiStore";
import { useUserStore } from "../stores/userStore";
import { clampScale, useViewStore, zoomAt } from "../stores/viewStore";

type UseCanvasProps = {
  onCreatePrimitive: (primitive: Primitive) => void;
  /** `transient` marks a step inside a gesture. A final call without it closes the gesture. */
  onUpdatePrimitive: (id: string, changes: Partial<Primitive>, transient?: boolean) => void;
  onDeletePrimitive: (id: string) => void;
  onCursorMove: (x: number, y: number) => void;
  onDraft: (draft: Primitive) => void;
  onDraftEnd: (id: string, committed: boolean) => void;
};

type Gesture =
  | { kind: "pan"; x: number; y: number }
  | { kind: "pinch"; distance: number; scale: number; offsetX: number; offsetY: number; midX: number; midY: number }
  | { kind: "draw"; draft: Primitive; originX: number; originY: number }
  | { kind: "drag"; base: Primitive; startX: number; startY: number; moved: boolean }
  | { kind: "erase" };

const CURSOR_INTERVAL_MS = 33;
// Distances below are in screen pixels and are divided by the zoom to get board units.
const HIT_SLOP = 6;
const MIN_POINT_SPACING = 1.2;
const SIMPLIFY_TOLERANCE = 0.35;
// A stroke this long is committed and continued as a new one, well inside the server's limit.
const MAX_DRAFT_POINTS = 4000;

export const TEXT_FONT = '"Geist", system-ui, sans-serif';

// The chrome steps back while someone draws. Set on the body directly so no component re-renders.
const setDrawing = (drawing: boolean) => {
  if (drawing) document.body.dataset.drawing = "true";
  else delete document.body.dataset.drawing;
};

const isDegenerate = (primitive: Primitive) => {
  if (primitive.type === "rect") return primitive.width < 1 && primitive.height < 1;
  if (primitive.type === "ellipse") return primitive.rx < 1 && primitive.ry < 1;
  if (primitive.type === "line" || primitive.type === "arrow") {
    return Math.hypot(primitive.end.x - primitive.start.x, primitive.end.y - primitive.start.y) < 1;
  }
  return false;
};

// Where a dragged primitive sits after moving (dx, dy) from where the drag began.
const movedBy = (base: Primitive, dx: number, dy: number): Partial<Primitive> => {
  switch (base.type) {
    case "text":
    case "rect":
    case "image":
      return { x: base.x + dx, y: base.y + dy };
    case "ellipse":
      return { cx: base.cx + dx, cy: base.cy + dy };
    case "line":
    case "arrow":
      return {
        start: { x: base.start.x + dx, y: base.start.y + dy },
        end: { x: base.end.x + dx, y: base.end.y + dy },
      };
    case "shape3d":
      return { position: { ...base.position, x: base.position.x + dx, y: base.position.y + dy } };
    case "pen":
    case "eraser":
      return { x: (base.x ?? 0) + dx, y: (base.y ?? 0) + dy };
  }
};

/**
 * Pointer input for the board. Everything that changes while the pointer moves
 * lives in refs and goes straight to the renderer or the stores, so a stroke,
 * a drag, a pan or a zoom never re-renders React.
 */
export const useCanvas = ({
  onCreatePrimitive,
  onUpdatePrimitive,
  onDeletePrimitive,
  onCursorMove,
  onDraft,
  onDraftEnd,
}: UseCanvasProps) => {
  const sceneRef = useRef<HTMLCanvasElement | null>(null);
  const inputRef = useRef<HTMLCanvasElement | null>(null);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const rendererRef = useRef<SceneRenderer | null>(null);
  const originRef = useRef({ left: 0, top: 0 });
  const gestureRef = useRef<Gesture | null>(null);
  const touchesRef = useRef(new Map<number, { x: number; y: number }>());
  const cursorRef = useRef({ x: 0, y: 0, timer: 0, sentAt: 0, send: onCursorMove });
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [selectedTextId, setSelectedTextId] = useState<string | null>(null);
  // New text stays local until it has content, so an abandoned box never reaches the board or its undo history.
  const draftTextsRef = useRef(new Map<string, TextPrimitive>());
  const [draftText, setDraftText] = useState<TextPrimitive | null>(null);
  // Held Space turns any drag into a pan.
  const spaceRef = useRef(false);

  useEffect(() => {
    cursorRef.current.send = onCursorMove;
  }, [onCursorMove]);

  useEffect(() => {
    const container = containerRef.current;
    const scene = sceneRef.current;
    const input = inputRef.current;
    if (!container || !scene || !input) return;

    const renderer = new SceneRenderer(scene, input);
    rendererRef.current = renderer;

    const measure = () => {
      const rect = container.getBoundingClientRect();
      originRef.current = { left: rect.left, top: rect.top };
      renderer.resize(rect.width, rect.height);
    };
    const observer = new ResizeObserver(measure);
    observer.observe(container);
    measure();

    // React registers wheel listeners as passive, which cannot stop the page from zooming on a pinch.
    // Scrolling pans; with Ctrl or Cmd held it zooms. A trackpad pinch arrives as a Ctrl scroll.
    const handleWheel = (event: WheelEvent) => {
      event.preventDefault();
      const { transform, setTransform } = useViewStore.getState();
      const unit = event.deltaMode === WheelEvent.DOM_DELTA_LINE ? 40 : event.deltaMode === WheelEvent.DOM_DELTA_PAGE ? 800 : 1;
      if (event.ctrlKey || event.metaKey) {
        // A trackpad pinch sends small steps; a mouse notch sends ~100. Cap it so one notch is about 1.35x.
        const delta = Math.max(-30, Math.min(30, event.deltaY * unit));
        const factor = Math.exp(-delta * 0.01);
        const { left, top } = originRef.current;
        setTransform(zoomAt(transform, transform.scale * factor, event.clientX - left, event.clientY - top));
        return;
      }
      // A mouse wheel with Shift scrolls sideways.
      const dx = (event.shiftKey && !event.deltaX ? event.deltaY : event.deltaX) * unit;
      const dy = (event.shiftKey && !event.deltaX ? 0 : event.deltaY) * unit;
      setTransform({ scale: transform.scale, offsetX: transform.offsetX - dx, offsetY: transform.offsetY - dy });
    };
    input.addEventListener("wheel", handleWheel, { passive: false });

    const cursor = cursorRef.current;
    return () => {
      observer.disconnect();
      input.removeEventListener("wheel", handleWheel);
      window.clearTimeout(cursor.timer);
      cursor.timer = 0;
      renderer.dispose();
      rendererRef.current = null;
    };
  }, []);

  // Text that is open in the editor is painted by the editor, not the canvas.
  useLayoutEffect(() => {
    rendererRef.current?.setHiddenId(selectedTextId);
  }, [selectedTextId]);

  // Keys that act on the board itself: Space to pan, Delete to remove the selection, Escape to let go of it.
  useEffect(() => {
    const input = inputRef.current;
    const blocked = (event: KeyboardEvent) =>
      isTyping(event.target) || useUIStore.getState().overlay !== null || event.metaKey || event.ctrlKey || event.altKey;
    const releaseSpace = () => {
      if (!spaceRef.current) return;
      spaceRef.current = false;
      if (input && gestureRef.current?.kind !== "pan") input.style.cursor = "";
    };
    const handleKeyDown = (event: KeyboardEvent) => {
      if (blocked(event)) return;
      if (event.key === " ") {
        // Space still presses a control reached by keyboard.
        const target = event.target;
        if (target instanceof Element && target.matches("button, summary, a, [role='button']") && target.matches(":focus-visible")) return;
        event.preventDefault();
        if (event.repeat || spaceRef.current) return;
        spaceRef.current = true;
        if (input && !gestureRef.current) input.style.cursor = "grab";
        return;
      }
      if (event.key === "Delete" || event.key === "Backspace") {
        if (!selectedId || gestureRef.current) return;
        event.preventDefault();
        onDeletePrimitive(selectedId);
        setSelectedId(null);
        setSelectedTextId(null);
      } else if (event.key === "Escape" && selectedId && !gestureRef.current) {
        setSelectedId(null);
      }
    };
    const handleKeyUp = (event: KeyboardEvent) => {
      if (event.key === " ") releaseSpace();
    };
    window.addEventListener("keydown", handleKeyDown);
    window.addEventListener("keyup", handleKeyUp);
    window.addEventListener("blur", releaseSpace);
    return () => {
      window.removeEventListener("keydown", handleKeyDown);
      window.removeEventListener("keyup", handleKeyUp);
      window.removeEventListener("blur", releaseSpace);
    };
  }, [selectedId, onDeletePrimitive]);

  // A selection that someone else removed, or that undo took away, lets go.
  useEffect(() => {
    if (!selectedId) return;
    return useBoardStore.subscribe((state) => {
      if (!state.primitives.some((primitive) => primitive.id === selectedId)) setSelectedId(null);
    });
  }, [selectedId]);

  const toBoard = (clientX: number, clientY: number) => {
    const { scale, offsetX, offsetY } = useViewStore.getState().transform;
    const { left, top } = originRef.current;
    return { x: (clientX - left - offsetX) / scale, y: (clientY - top - offsetY) / scale };
  };

  const sendCursor = (x: number, y: number) => {
    const cursor = cursorRef.current;
    cursor.x = x;
    cursor.y = y;
    if (cursor.timer) return;
    const wait = Math.max(0, CURSOR_INTERVAL_MS - (performance.now() - cursor.sentAt));
    cursor.timer = window.setTimeout(() => {
      cursor.timer = 0;
      cursor.sentAt = performance.now();
      cursor.send(cursor.x, cursor.y);
    }, wait);
  };

  const startDraft = (draft: Primitive, originX: number, originY: number) => {
    gestureRef.current = { kind: "draw", draft, originX, originY };
    setDrawing(true);
    rendererRef.current?.setDraft(draft);
    onDraft(draft);
  };

  const cancelDraft = useCallback(() => {
    const gesture = gestureRef.current;
    if (gesture?.kind !== "draw") return;
    gestureRef.current = null;
    setDrawing(false);
    rendererRef.current?.setDraft(null);
    onDraftEnd(gesture.draft.id, false);
  }, [onDraftEnd]);

  /** Applies an edit to text that is still a draft. Returns false if `id` is not one. */
  const changeDraftText = useCallback(
    (id: string, changes: Partial<TextPrimitive>) => {
      const current = draftTextsRef.current.get(id);
      if (!current) return false;
      const next = { ...current, ...changes };
      draftTextsRef.current.set(id, next);
      setDraftText((shown) => (shown?.id === id ? next : shown));
      onDraft(next);
      return true;
    },
    [onDraft]
  );

  /** Puts draft text on the board, or drops it if it is empty. Returns false if `id` is not a draft. */
  const commitDraftText = useCallback(
    (id: string) => {
      const draft = draftTextsRef.current.get(id);
      if (!draft) return false;
      draftTextsRef.current.delete(id);
      setDraftText((shown) => (shown?.id === id ? null : shown));
      const keep = draft.text.trim() !== "";
      if (keep) onCreatePrimitive(draft);
      onDraftEnd(id, keep);
      return true;
    },
    [onCreatePrimitive, onDraftEnd]
  );

  const commitDraft = (draft: Primitive) => {
    rendererRef.current?.setDraft(null);
    if (isDegenerate(draft)) {
      onDraftEnd(draft.id, false);
      return;
    }
    let primitive: Primitive = { ...draft };
    if (draft.type === "pen") {
      const { auto3dEnabled, strokeColor } = useToolStore.getState();
      const shape = auto3dEnabled ? detectShape3d(draft, strokeColor, draft.createdBy) : null;
      const tolerance = SIMPLIFY_TOLERANCE / useViewStore.getState().transform.scale;
      primitive = shape ?? { ...draft, points: simplifyPoints(draft.points, tolerance) };
    }
    onCreatePrimitive(primitive);
    onDraftEnd(draft.id, true);
  };

  const eraseAt = (x: number, y: number) => {
    const slop = HIT_SLOP / useViewStore.getState().transform.scale;
    const hit = hitTestTopmost(useBoardStore.getState().primitives, x, y, slop);
    if (hit) onDeletePrimitive(hit.id);
  };

  const extendDraft = (gesture: Extract<Gesture, { kind: "draw" }>, event: React.PointerEvent<HTMLCanvasElement>) => {
    const { draft } = gesture;
    const point = toBoard(event.clientX, event.clientY);
    if (draft.type === "pen") {
      // The browser folds several pointer samples into one event per frame. Use them all for a truer line.
      const coalesced = event.nativeEvent.getCoalescedEvents?.() ?? [];
      const samples = coalesced.length > 0 ? coalesced : [event.nativeEvent];
      const spacing = MIN_POINT_SPACING / useViewStore.getState().transform.scale;
      let last = draft.points[draft.points.length - 1];
      for (const sample of samples) {
        const next = toBoard(sample.clientX, sample.clientY);
        if (Math.hypot(next.x - last.x, next.y - last.y) < spacing) continue;
        last = roundPoint(next.x, next.y);
        draft.points.push(last);
      }
      if (draft.points.length >= MAX_DRAFT_POINTS) {
        commitDraft(draft);
        startDraft({ ...draft, id: createId(), points: [last] }, last.x, last.y);
        return;
      }
    } else if (draft.type === "line" || draft.type === "arrow") {
      draft.end = roundPoint(point.x, point.y);
    } else if (draft.type === "rect") {
      const corner = roundPoint(point.x, point.y);
      draft.x = Math.min(gesture.originX, corner.x);
      draft.y = Math.min(gesture.originY, corner.y);
      draft.width = Math.abs(corner.x - gesture.originX);
      draft.height = Math.abs(corner.y - gesture.originY);
    } else if (draft.type === "ellipse") {
      const radius = roundPoint(Math.abs(point.x - draft.cx), Math.abs(point.y - draft.cy));
      draft.rx = radius.x;
      draft.ry = radius.y;
    }
    rendererRef.current?.setDraft(draft);
    onDraft(draft);
  };

  const endGesture = (canvas: HTMLCanvasElement) => {
    const gesture = gestureRef.current;
    gestureRef.current = null;
    setDrawing(false);
    if (!gesture) return;
    if (gesture.kind === "pan") {
      canvas.style.cursor = spaceRef.current ? "grab" : "";
    } else if (gesture.kind === "drag") {
      canvas.style.cursor = "";
      if (gesture.moved) onUpdatePrimitive(gesture.base.id, {}, false);
    } else if (gesture.kind === "draw") {
      commitDraft(gesture.draft);
    }
  };

  const handlePointerDown = (event: React.PointerEvent<HTMLCanvasElement>) => {
    const rect = event.currentTarget.getBoundingClientRect();
    originRef.current = { left: rect.left, top: rect.top };
    const { activeTool, strokeColor, strokeWidth } = useToolStore.getState();
    const { sessionId } = useUserStore.getState();
    const point = toBoard(event.clientX, event.clientY);

    if (activeTool === "text" && !spaceRef.current) {
      // Keep focus where it is. The event still reaches an open text editor, which commits itself.
      event.preventDefault();
      const primitive: TextPrimitive = {
        id: createId(),
        type: "text",
        x: point.x,
        y: point.y,
        width: 180,
        height: 40,
        text: "",
        fontSize: 18,
        fontFamily: TEXT_FONT,
        color: strokeColor,
        align: "left",
        rotation: 0,
        createdBy: sessionId,
      };
      draftTextsRef.current.set(primitive.id, primitive);
      setDraftText(primitive);
      setSelectedTextId(null);
      return;
    }
    if (event.button > 1) return;
    event.currentTarget.setPointerCapture(event.pointerId);

    if (event.pointerType === "touch") {
      touchesRef.current.set(event.pointerId, { x: event.clientX, y: event.clientY });
      if (touchesRef.current.size === 2) {
        cancelDraft();
        endGesture(event.currentTarget);
        const [first, second] = Array.from(touchesRef.current.values());
        const { transform } = useViewStore.getState();
        gestureRef.current = {
          kind: "pinch",
          distance: Math.hypot(second.x - first.x, second.y - first.y),
          scale: transform.scale,
          offsetX: transform.offsetX,
          offsetY: transform.offsetY,
          midX: (first.x + second.x) / 2,
          midY: (first.y + second.y) / 2,
        };
        return;
      }
      if (activeTool === "select") {
        gestureRef.current = { kind: "pan", x: event.clientX, y: event.clientY };
        return;
      }
    }
    if (spaceRef.current || event.button === 1 || event.shiftKey || event.metaKey || event.ctrlKey || event.altKey) {
      gestureRef.current = { kind: "pan", x: event.clientX, y: event.clientY };
      event.currentTarget.style.cursor = "grabbing";
      return;
    }

    if (selectedTextId && activeTool !== "select") {
      setSelectedTextId(null);
    }

    if (activeTool === "select") {
      const slop = HIT_SLOP / useViewStore.getState().transform.scale;
      const hit = hitTestTopmost(useBoardStore.getState().primitives, point.x, point.y, slop);
      setSelectedId(hit ? hit.id : null);
      setSelectedTextId(hit?.type === "text" ? hit.id : null);
      if (hit) {
        gestureRef.current = { kind: "drag", base: hit, startX: point.x, startY: point.y, moved: false };
        event.currentTarget.style.cursor = "grabbing";
      }
      return;
    }

    if (activeTool === "eraser") {
      gestureRef.current = { kind: "erase" };
      setDrawing(true);
      eraseAt(point.x, point.y);
      return;
    }

    const start = roundPoint(point.x, point.y);
    const id = createId();
    if (activeTool === "pen") {
      startDraft({ id, type: "pen", points: [start], color: strokeColor, width: strokeWidth, createdBy: sessionId }, start.x, start.y);
    } else if (activeTool === "line" || activeTool === "arrow") {
      startDraft({ id, type: activeTool, start, end: start, color: strokeColor, width: strokeWidth, createdBy: sessionId }, start.x, start.y);
    } else if (activeTool === "rect") {
      startDraft(
        { id, type: "rect", x: start.x, y: start.y, width: 0, height: 0, stroke: strokeColor, strokeWidth, rotation: 0, createdBy: sessionId },
        start.x,
        start.y
      );
    } else if (activeTool === "ellipse") {
      startDraft(
        { id, type: "ellipse", cx: start.x, cy: start.y, rx: 0, ry: 0, stroke: strokeColor, strokeWidth, rotation: 0, createdBy: sessionId },
        start.x,
        start.y
      );
    }
  };

  const handlePointerMove = (event: React.PointerEvent<HTMLCanvasElement>) => {
    const gesture = gestureRef.current;
    if (event.pointerType === "touch") {
      event.preventDefault();
      if (touchesRef.current.has(event.pointerId)) {
        touchesRef.current.set(event.pointerId, { x: event.clientX, y: event.clientY });
      }
      if (gesture?.kind === "pinch") {
        if (touchesRef.current.size < 2) return;
        const [first, second] = Array.from(touchesRef.current.values());
        const scale = clampScale(gesture.scale * (Math.hypot(second.x - first.x, second.y - first.y) / gesture.distance));
        const boardX = (gesture.midX - gesture.offsetX) / gesture.scale;
        const boardY = (gesture.midY - gesture.offsetY) / gesture.scale;
        useViewStore.getState().setTransform({
          scale,
          offsetX: (first.x + second.x) / 2 - boardX * scale,
          offsetY: (first.y + second.y) / 2 - boardY * scale,
        });
        return;
      }
    }

    const point = toBoard(event.clientX, event.clientY);
    sendCursor(point.x, point.y);
    if (!gesture) return;

    if (gesture.kind === "pan") {
      const { transform, setTransform } = useViewStore.getState();
      setTransform({
        scale: transform.scale,
        offsetX: transform.offsetX + event.clientX - gesture.x,
        offsetY: transform.offsetY + event.clientY - gesture.y,
      });
      gesture.x = event.clientX;
      gesture.y = event.clientY;
    } else if (gesture.kind === "drag") {
      gesture.moved = true;
      onUpdatePrimitive(gesture.base.id, movedBy(gesture.base, point.x - gesture.startX, point.y - gesture.startY), true);
    } else if (gesture.kind === "erase") {
      eraseAt(point.x, point.y);
    } else if (gesture.kind === "draw") {
      extendDraft(gesture, event);
    }
  };

  const handlePointerUp = (event: React.PointerEvent<HTMLCanvasElement>) => {
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId);
    }
    touchesRef.current.delete(event.pointerId);
    endGesture(event.currentTarget);
  };

  return {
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
  };
};
