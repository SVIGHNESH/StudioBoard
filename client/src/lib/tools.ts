import type { ToolType } from "../stores/toolStore";

export type ToolInfo = { id: ToolType; label: string; key: string; hint: string };

/** The tools in island order. `key` is the single-letter shortcut. */
export const TOOLS: ToolInfo[] = [
  { id: "select", label: "Select", key: "V", hint: "Click to select, drag to move" },
  { id: "pen", label: "Pen", key: "P", hint: "Draw freehand strokes" },
  { id: "eraser", label: "Eraser", key: "E", hint: "Click or drag across shapes to remove them" },
  { id: "line", label: "Line", key: "L", hint: "Drag to draw a line" },
  { id: "arrow", label: "Arrow", key: "A", hint: "Drag to draw an arrow" },
  { id: "rect", label: "Rectangle", key: "R", hint: "Drag to draw a rectangle" },
  { id: "ellipse", label: "Ellipse", key: "O", hint: "Drag to draw an ellipse" },
  { id: "text", label: "Text", key: "T", hint: "Click to place text" },
];

export const toolById = Object.fromEntries(TOOLS.map((tool) => [tool.id, tool])) as Record<ToolType, ToolInfo>;

/** Ink colours, in the order of their 1-8 shortcuts. */
export const INKS: { name: string; hex: string }[] = [
  { name: "Ink", hex: "#111111" },
  { name: "Red", hex: "#E5412D" },
  { name: "Ultramarine", hex: "#2B3FF0" },
  { name: "Green", hex: "#1F8A4C" },
  { name: "Amber", hex: "#E39A12" },
  { name: "Purple", hex: "#7A3FE0" },
  { name: "Pink", hex: "#E0457B" },
  { name: "Teal", hex: "#0E8C84" },
];

export const WIDTHS: { name: string; width: number }[] = [
  { name: "Fine", width: 1.5 },
  { name: "Medium", width: 2.5 },
  { name: "Bold", width: 4 },
  { name: "Marker", width: 7 },
];

/** The stroke width one step thinner (-1) or thicker (+1) than `width`. */
export const stepWidth = (width: number, direction: 1 | -1) => {
  const index = WIDTHS.findIndex((step) => step.width >= width);
  const at = index < 0 ? WIDTHS.length - 1 : index;
  return WIDTHS[Math.max(0, Math.min(WIDTHS.length - 1, at + direction))].width;
};

export const sameColor = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();
