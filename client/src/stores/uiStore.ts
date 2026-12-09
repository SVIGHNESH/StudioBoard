import { create } from "zustand";

export type Overlay = "palette" | "keys";
export type Toast = { id: number; message: string; tone: "info" | "error"; leaving: boolean };

type UIState = {
  overlay: Overlay | null;
  grid: boolean;
  toasts: Toast[];
  openOverlay: (overlay: Overlay | null) => void;
  setGrid: (grid: boolean) => void;
  toast: (message: string, tone?: Toast["tone"]) => void;
};

const GRID_KEY = "studio-board-grid";
const readGrid = () => {
  try {
    return localStorage.getItem(GRID_KEY) !== "off";
  } catch {
    return true;
  }
};

let nextToast = 1;

/** Chrome state that no collaborator sees: open dialogs, the grid, passing messages. */
export const useUIStore = create<UIState>((set, get) => ({
  overlay: null,
  grid: readGrid(),
  toasts: [],
  openOverlay: (overlay) => set({ overlay }),
  setGrid: (grid) => {
    try {
      localStorage.setItem(GRID_KEY, grid ? "on" : "off");
    } catch {
      // Private windows can refuse storage. The grid still toggles for this visit.
    }
    set({ grid });
  },
  toast: (message, tone = "info") => {
    const id = nextToast++;
    // The same message twice in a row replaces itself instead of stacking.
    const toasts = get().toasts.filter((toast) => toast.message !== message).slice(-2);
    set({ toasts: [...toasts, { id, message, tone, leaving: false }] });
    const stay = tone === "error" ? 4200 : 2200;
    window.setTimeout(() => {
      set((state) => ({ toasts: state.toasts.map((toast) => (toast.id === id ? { ...toast, leaving: true } : toast)) }));
    }, stay);
    window.setTimeout(() => {
      set((state) => ({ toasts: state.toasts.filter((toast) => toast.id !== id) }));
    }, stay + 260);
  },
}));
