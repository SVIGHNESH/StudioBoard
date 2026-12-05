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
