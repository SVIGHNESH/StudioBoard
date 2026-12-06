import type { ToolType } from "../stores/toolStore";
import { TOOLS } from "./tools";

export const toolKeyMap: Record<string, ToolType> = Object.fromEntries(
  TOOLS.map((tool) => [tool.key.toLowerCase(), tool.id])
);

/** True while focus is in something that takes text, where single-key shortcuts must not fire. */
export const isTyping = (target: EventTarget | null) =>
  target instanceof HTMLElement && (target.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName));

export const isMac = typeof navigator !== "undefined" && /Mac|iPhone|iPad/.test(navigator.userAgent);

/** The modifier key's name as this platform prints it. */
export const MOD = isMac ? "Cmd" : "Ctrl";
