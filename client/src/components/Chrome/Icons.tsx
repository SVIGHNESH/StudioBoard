export type IconName =
  | "select"
  | "pen"
  | "eraser"
  | "line"
  | "rect"
  | "ellipse"
  | "arrow"
  | "text"
  | "undo"
  | "redo"
  | "image"
  | "cube"
  | "export"
  | "link"
  | "plus"
  | "minus"
  | "fit"
  | "grid"
  | "search"
  | "close"
  | "keys"
  | "drop";

/** One line icon from the sprite. Decorative: label the control that holds it. */
export const Icon = ({ name }: { name: IconName }) => (
  <svg className="i" aria-hidden="true">
    <use href={`#i-${name}`} />
  </svg>
);

/** The symbols every `Icon` points at. Rendered once, at the root of the board. */
export const IconSprite = () => (
  <svg width="0" height="0" style={{ position: "absolute" }} aria-hidden="true">
    <defs>
      <symbol id="i-select" viewBox="0 0 20 20"><path d="M4.5 3.5l4.6 12 1.8-4.9 4.9-1.8z" /></symbol>
      <symbol id="i-pen" viewBox="0 0 20 20"><path d="M3.5 16.5l1-3.8 8.9-8.9a1.6 1.6 0 0 1 2.3 0l.5.5a1.6 1.6 0 0 1 0 2.3l-8.9 8.9z" /><path d="M11.8 5.4l2.8 2.8" /></symbol>
      <symbol id="i-eraser" viewBox="0 0 20 20"><path d="M9 16.5h7.5" /><path d="M3.6 11.6l7.3-7.3a1.5 1.5 0 0 1 2.1 0l3 3a1.5 1.5 0 0 1 0 2.1l-7.1 7.1H6.4l-2.8-2.8a1.5 1.5 0 0 1 0-2.1z" /><path d="M7.3 7.9l5 5" /></symbol>
      <symbol id="i-line" viewBox="0 0 20 20"><path d="M4 16L16 4" /></symbol>
      <symbol id="i-rect" viewBox="0 0 20 20"><rect x="3.5" y="4.5" width="13" height="11" rx="1.5" /></symbol>
      <symbol id="i-ellipse" viewBox="0 0 20 20"><ellipse cx="10" cy="10" rx="6.8" ry="5.6" /></symbol>
      <symbol id="i-arrow" viewBox="0 0 20 20"><path d="M4.5 15.5l11-11" /><path d="M9 4.5h6.5V11" /></symbol>
      <symbol id="i-text" viewBox="0 0 20 20"><path d="M4.5 6.5v-2h11v2" /><path d="M10 4.5v11" /><path d="M8 15.5h4" /></symbol>
      <symbol id="i-undo" viewBox="0 0 20 20"><path d="M7.5 4.5L4 8l3.5 3.5" /><path d="M4 8h7.5a4.25 4.25 0 0 1 0 8.5H9" /></symbol>
      <symbol id="i-redo" viewBox="0 0 20 20"><path d="M12.5 4.5L16 8l-3.5 3.5" /><path d="M16 8H8.5a4.25 4.25 0 0 0 0 8.5H11" /></symbol>
      <symbol id="i-image" viewBox="0 0 20 20"><rect x="3" y="4" width="14" height="12" rx="2" /><circle cx="7.2" cy="8" r="1.3" /><path d="M3.5 14.2l3.8-3.6 3 2.7 2.5-2.2 3.7 3.4" /></symbol>
      <symbol id="i-cube" viewBox="0 0 20 20"><path d="M10 2.8l6.2 3.5v7.4L10 17.2l-6.2-3.5V6.3z" /><path d="M3.8 6.3L10 9.9l6.2-3.6" /><path d="M10 9.9v7.3" /></symbol>
      <symbol id="i-export" viewBox="0 0 20 20"><path d="M10 3.5v9" /><path d="M6.5 9l3.5 3.5L13.5 9" /><path d="M4 16h12" /></symbol>
      <symbol id="i-link" viewBox="0 0 20 20"><path d="M8.6 11.4a3 3 0 0 0 4.2 0l2.6-2.6a3 3 0 0 0-4.2-4.2l-.9.9" /><path d="M11.4 8.6a3 3 0 0 0-4.2 0l-2.6 2.6a3 3 0 0 0 4.2 4.2l.9-.9" /></symbol>
      <symbol id="i-plus" viewBox="0 0 20 20"><path d="M10 4.5v11M4.5 10h11" /></symbol>
      <symbol id="i-minus" viewBox="0 0 20 20"><path d="M4.5 10h11" /></symbol>
      <symbol id="i-fit" viewBox="0 0 20 20"><path d="M4 7.5V4h3.5M16 7.5V4h-3.5M4 12.5V16h3.5M16 12.5V16h-3.5" /></symbol>
      <symbol id="i-grid" viewBox="0 0 20 20"><rect x="3.5" y="3.5" width="13" height="13" rx="1.5" /><path d="M3.5 10h13M10 3.5v13" /></symbol>
      <symbol id="i-search" viewBox="0 0 20 20"><circle cx="9" cy="9" r="5.2" /><path d="M13 13l3.5 3.5" /></symbol>
      <symbol id="i-close" viewBox="0 0 20 20"><path d="M5.5 5.5l9 9M14.5 5.5l-9 9" /></symbol>
      <symbol id="i-keys" viewBox="0 0 20 20"><rect x="2.5" y="5" width="15" height="10" rx="2" /><path d="M5.5 8.2h.01M8.5 8.2h.01M11.5 8.2h.01M14.5 8.2h.01M6.5 11.8h7" /></symbol>
      <symbol id="i-drop" viewBox="0 0 20 20"><path d="M10 3.2c2.6 3 4.6 5.3 4.6 7.8a4.6 4.6 0 0 1-9.2 0c0-2.5 2-4.8 4.6-7.8z" /></symbol>
    </defs>
  </svg>
);
