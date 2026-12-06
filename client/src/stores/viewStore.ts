import { create } from "zustand";

export type Transform = {
  scale: number;
  offsetX: number;
  offsetY: number;
};

export const MIN_SCALE = 0.2;
export const MAX_SCALE = 5;

type ViewState = {
  transform: Transform;
  setTransform: (transform: Transform) => void;
};

// The viewport lives outside React so pan and zoom can repaint the canvas
// without re-rendering the component tree. Overlays that need it subscribe.
export const useViewStore = create<ViewState>((set) => ({
  transform: { scale: 1, offsetX: 0, offsetY: 0 },
  setTransform: (transform) => set({ transform }),
}));

export const clampScale = (scale: number) => Math.min(MAX_SCALE, Math.max(MIN_SCALE, scale));

// Zooms to `scale` while keeping the world point under (screenX, screenY) fixed.
export const zoomAt = (transform: Transform, scale: number, screenX: number, screenY: number): Transform => {
  const next = clampScale(scale);
  const worldX = (screenX - transform.offsetX) / transform.scale;
  const worldY = (screenY - transform.offsetY) / transform.scale;
  return { scale: next, offsetX: screenX - worldX * next, offsetY: screenY - worldY * next };
};

type Bounds = { minX: number; minY: number; maxX: number; maxY: number };

/** Room the chrome takes up on each side, which a fitted board keeps clear of. */
const FIT_PADDING = { top: 124, right: 120, bottom: 150, left: 120 };
const FIT_PADDING_COMPACT = { top: 104, right: 22, bottom: 150, left: 22 };

const viewport = () => ({ width: window.innerWidth, height: window.innerHeight });

/** Zooms by `factor` about the middle of the screen. */
export const zoomBy = (factor: number) => {
  const { transform, setTransform } = useViewStore.getState();
  const { width, height } = viewport();
  setTransform(zoomAt(transform, transform.scale * factor, width / 2, height / 2));
};

export const resetZoom = () => {
  const { transform, setTransform } = useViewStore.getState();
  const { width, height } = viewport();
  setTransform(zoomAt(transform, 1, width / 2, height / 2));
};

/** Frames `bounds` in the space the chrome leaves free. With no bounds, centres the origin at 100%. */
export const fitTo = (bounds: Bounds | null, maxScale = 2) => {
  const { width, height } = viewport();
  const { setTransform } = useViewStore.getState();
  if (!bounds) {
    setTransform({ scale: 1, offsetX: width / 2, offsetY: height / 2 });
    return;
  }
  const pad = width < 720 ? FIT_PADDING_COMPACT : FIT_PADDING;
  const availW = Math.max(120, width - pad.left - pad.right);
  const availH = Math.max(120, height - pad.top - pad.bottom);
  const spanX = Math.max(1, bounds.maxX - bounds.minX);
  const spanY = Math.max(1, bounds.maxY - bounds.minY);
  const scale = clampScale(Math.min(maxScale, availW / spanX, availH / spanY));
  setTransform({
    scale,
    offsetX: pad.left + availW / 2 - ((bounds.minX + bounds.maxX) / 2) * scale,
    offsetY: pad.top + availH / 2 - ((bounds.minY + bounds.maxY) / 2) * scale,
  });
};

/** The board point at the middle of the screen. */
export const viewCenter = () => {
  const { scale, offsetX, offsetY } = useViewStore.getState().transform;
  const { width, height } = viewport();
  return { x: (width / 2 - offsetX) / scale, y: (height / 2 - offsetY) / scale };
};
