/** Everything the chrome, the command palette and the shortcuts can ask the board to do. */
export type BoardActions = {
  undo: () => void;
  redo: () => void;
  share: () => void;
  /** Opens the file picker for an image. Must run inside a user gesture. */
  upload: () => void;
  exportPNG: (withGrid: boolean) => void;
  toggleGrid: () => void;
  toggle3d: () => void;
  fit: () => void;
  zoomIn: () => void;
  zoomOut: () => void;
  resetZoom: () => void;
  setTitle: (title: string) => void;
  rename: (name: string) => void;
  setPresenceColor: (color: string) => void;
};
