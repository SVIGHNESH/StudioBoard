import { useEffect, useMemo, useRef, useState } from "react";
import type { BoardActions } from "../../lib/actions";
import { MOD } from "../../lib/keyboard";
import { INKS, sameColor, TOOLS, WIDTHS } from "../../lib/tools";
import { useBoardStore } from "../../stores/boardStore";
import { useToolStore } from "../../stores/toolStore";
import { useUIStore } from "../../stores/uiStore";
import { Icon } from "../Chrome/Icons";
import { Scrim } from "./Scrim";
import styles from "./Overlays.module.css";

type Command = {
  group: string;
  label: string;
  /** Extra words the search also matches. */
  words?: string;
  sub?: string;
  lead: React.ReactNode;
  keys?: string[];
  tag?: string;
  run: () => void;
};

type PaletteProps = {
  actions: BoardActions;
  onClose: () => void;
  onOpenKeys: () => void;
};

/** How well `cmd` matches `query`, or 0 for no match. */
const score = (cmd: Command, query: string) => {
  if (!query) return 1;
  const label = cmd.label.toLowerCase();
  const hay = `${label} ${cmd.words ?? ""} ${cmd.group.toLowerCase()}`;
  if (label.startsWith(query)) return 100;
  // A match on an earlier word of the label outranks a later one: "grid" means Toggle grid, not Export PNG with grid.
  const at = label.split(/\s+/).findIndex((word) => word.startsWith(query));
  if (at > 0) return 80 - at;
  if (hay.split(/\s+/).some((word) => word.startsWith(query))) return 60;
  if (hay.includes(query)) return 40;
  let seen = 0;
  for (const ch of label) if (ch === query[seen]) seen += 1;
  return seen === query.length ? 10 : 0;
};

const style = (vars: Record<string, string>) => vars as React.CSSProperties;

/** Every action on the board, one search away. */
export const CommandPalette = ({ actions, onClose, onOpenKeys }: PaletteProps) => {
  const tool = useToolStore((state) => state.activeTool);
  const color = useToolStore((state) => state.strokeColor);
  const width = useToolStore((state) => state.strokeWidth);
  const auto3d = useToolStore((state) => state.auto3dEnabled);
  const grid = useUIStore((state) => state.grid);
  const objects = useBoardStore((state) => state.primitives.length);
  const people = useBoardStore((state) => Math.max(1, state.users.length));

  const [query, setQuery] = useState("");
  const [selected, setSelected] = useState(0);
  const listRef = useRef<HTMLDivElement | null>(null);
  // Only keyboard moves scroll the list. Following the mouse would make it jump under the pointer.
  const scrollOnMove = useRef(false);

  const commands = useMemo<Command[]>(() => {
    const { setActiveTool, setStrokeColor, setStrokeWidth } = useToolStore.getState();
    const onOff = (value: boolean) => (value ? "On" : "Off");
    return [
      ...TOOLS.map((item) => ({
        group: "Tools",
        label: item.label,
        sub: item.hint,
        lead: <Icon name={item.id} />,
        keys: [item.key],
        tag: tool === item.id ? "Current" : "",
        run: () => setActiveTool(item.id),
      })),
      { group: "Actions", label: "Undo", words: "back revert", lead: <Icon name="undo" />, keys: [`${MOD} Z`], run: actions.undo },
      { group: "Actions", label: "Redo", words: "forward again", lead: <Icon name="redo" />, keys: [`${MOD} Shift Z`], run: actions.redo },
      { group: "Actions", label: "Copy share link", words: "invite collaborate url people", lead: <Icon name="link" />, run: actions.share },
      { group: "Actions", label: "Add image", words: "upload picture photo screenshot file", sub: "or drop one on the board", lead: <Icon name="image" />, run: actions.upload },
      { group: "Actions", label: "Export PNG", words: "download save image", lead: <Icon name="export" />, keys: [`${MOD} S`], run: () => actions.exportPNG(false) },
      { group: "Actions", label: "Export PNG with grid", words: "download save image dots", lead: <Icon name="export" />, run: () => actions.exportPNG(true) },
      { group: "Actions", label: "Toggle grid", words: "dots show hide", lead: <Icon name="grid" />, tag: onOff(grid), run: actions.toggleGrid },
      { group: "Actions", label: "Toggle Auto 3D", words: "three shapes convert", sub: "turn drawn shapes into 3D", lead: <Icon name="cube" />, tag: onOff(auto3d), run: actions.toggle3d },
      { group: "View", label: "Zoom to fit", words: "view everything", lead: <Icon name="fit" />, keys: ["F"], run: actions.fit },
      { group: "View", label: "Zoom to 100%", words: "view reset actual", lead: <Icon name="search" />, keys: ["0"], run: actions.resetZoom },
      { group: "View", label: "Zoom in", words: "view closer", lead: <Icon name="plus" />, keys: ["+"], run: actions.zoomIn },
      { group: "View", label: "Zoom out", words: "view further", lead: <Icon name="minus" />, keys: ["−"], run: actions.zoomOut },
      { group: "View", label: "Keyboard shortcuts", words: "help keys cheat sheet", lead: <Icon name="keys" />, keys: ["?"], run: onOpenKeys },
      ...INKS.map((ink, index) => ({
        group: "Ink",
        label: ink.name,
        words: "colour color ink",
        lead: <span className={styles.chip} style={style({ "--c": ink.hex })} />,
        keys: [String(index + 1)],
        tag: sameColor(color, ink.hex) ? "Current" : "",
        run: () => setStrokeColor(ink.hex),
      })),
      ...WIDTHS.map((step) => ({
        group: "Stroke",
        label: `${step.name} stroke`,
        words: "width thickness size weight",
        sub: `${step.width}px`,
        lead: <span className={styles.bar} style={style({ "--w": `${step.width}px` })} />,
        tag: width === step.width ? "Current" : "",
        run: () => setStrokeWidth(step.width),
      })),
    ];
  }, [actions, auto3d, color, grid, onOpenKeys, tool, width]);

  const groups = useMemo(() => {
    const q = query.trim().toLowerCase();
    const result: { name: string; best: number; items: { cmd: Command; value: number }[] }[] = [];
    for (const cmd of commands) {
      const value = score(cmd, q);
      if (value <= 0) continue;
      let group = result.find((entry) => entry.name === cmd.group);
      if (!group) result.push((group = { name: cmd.group, best: 0, items: [] }));
      group.items.push({ cmd, value });
      group.best = Math.max(group.best, value);
    }
    if (q) {
      result.sort((a, b) => b.best - a.best);
      for (const group of result) group.items.sort((a, b) => b.value - a.value);
    }
    return result;
  }, [commands, query]);

  const shown = useMemo(() => groups.flatMap((group) => group.items.map((item) => item.cmd)), [groups]);
  const active = shown.length ? Math.min(selected, shown.length - 1) : -1;

  useEffect(() => {
    if (!scrollOnMove.current) return;
    scrollOnMove.current = false;
    const list = listRef.current;
    if (!list) return;
    if (active === 0) list.scrollTop = 0;
    else list.querySelector(`#opt-${active}`)?.scrollIntoView({ block: "nearest" });
  }, [active]);

  const move = (index: number) => {
    if (!shown.length) return;
    scrollOnMove.current = true;
    setSelected((index + shown.length) % shown.length);
  };

  const run = (index: number) => {
    const cmd = shown[index];
    if (!cmd) return;
    onClose();
    cmd.run();
  };

  let index = 0;
  return (
    <Scrim onClose={onClose}>
      <div className={styles.dialog} role="dialog" aria-modal="true" aria-label="Command palette">
        <div className={styles.pin}>
          <Icon name="search" />
          <input
            autoFocus
            type="text"
            role="combobox"
            aria-expanded="true"
            aria-controls="palette-list"
            aria-autocomplete="list"
            aria-activedescendant={active >= 0 ? `opt-${active}` : undefined}
            aria-label="Search tools and actions"
            placeholder="Do anything on this board"
            autoComplete="off"
            spellCheck={false}
            value={query}
            onChange={(event) => {
              setQuery(event.target.value);
              setSelected(0);
              if (listRef.current) listRef.current.scrollTop = 0;
            }}
            onKeyDown={(event) => {
              const key = event.key;
              if (key === "ArrowDown") move(active + 1);
              else if (key === "ArrowUp") move(active - 1);
              else if (key === "Home" && !query) move(0);
              else if (key === "End" && !query) move(shown.length - 1);
              else if (key === "Enter") run(active);
              else return;
              event.preventDefault();
            }}
          />
          <kbd>Esc</kbd>
        </div>
        <div className={styles.list} id="palette-list" role="listbox" aria-label="Commands" ref={listRef}>
          {shown.length === 0 ? (
            <p className={styles.none}>Nothing here for &ldquo;{query.trim()}&rdquo;</p>
          ) : (
            groups.map((group) => (
              <div key={group.name} role="presentation">
                <p className={styles.head} role="presentation">
                  {group.name}
                </p>
                {group.items.map(({ cmd }) => {
                  const i = index++;
                  return (
                    <div
                      key={`${cmd.group}:${cmd.label}`}
                      id={`opt-${i}`}
                      className={styles.row}
                      role="option"
                      aria-selected={i === active}
                      onMouseMove={() => {
                        if (i !== active) setSelected(i);
                      }}
                      // Keep focus in the search field, as a combobox should.
                      onMouseDown={(event) => event.preventDefault()}
                      onClick={() => run(i)}
                    >
                      <span className={styles.lead}>{cmd.lead}</span>
                      <span className={styles.label}>{cmd.label}</span>
                      {cmd.sub && <span className={styles.sub}>{cmd.sub}</span>}
                      <span className={styles.end}>
                        {cmd.tag && <span className={styles.tag}>{cmd.tag}</span>}
                        {cmd.keys?.map((key) => (
                          <kbd key={key}>{key}</kbd>
                        ))}
                      </span>
                    </div>
                  );
                })}
              </div>
            ))
          )}
        </div>
        <div className={styles.foot}>
          <span>
            <kbd>&uarr;</kbd>
            <kbd>&darr;</kbd>Move
          </span>
          <span>
            <kbd>Enter</kbd>Run
          </span>
          <p>
            <b>{objects}</b> {objects === 1 ? "object" : "objects"}, <b>{people}</b> {people === 1 ? "person" : "people"}
          </p>
        </div>
      </div>
    </Scrim>
  );
};
