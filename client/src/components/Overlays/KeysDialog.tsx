import { useEffect, useRef } from "react";
import { MOD } from "../../lib/keyboard";
import { TOOLS } from "../../lib/tools";
import { Icon } from "../Chrome/Icons";
import { Scrim } from "./Scrim";
import styles from "./Overlays.module.css";

const BOARD_KEYS: [string, string[]][] = [
  ["Command palette", [`${MOD} K`, "/"]],
  ["Undo for everyone", [`${MOD} Z`]],
  ["Redo", [`${MOD} Shift Z`]],
  ["Export PNG", [`${MOD} S`]],
  ["Pan", ["Scroll", "Space Drag"]],
  ["Zoom", ["+", "−", `${MOD} Scroll`]],
  ["Zoom to 100%", ["0"]],
  ["Zoom to fit", ["F"]],
  ["Remove selection", ["Del"]],
  ["These shortcuts", ["?"]],
];

const TOOL_KEYS: [string, string[]][] = [
  ...TOOLS.map((tool): [string, string[]] => [tool.label, [tool.key]]),
  ["Ink colour", ["1", "8"]],
  ["Thinner, thicker stroke", ["[", "]"]],
];

const Keys = ({ title, rows }: { title: string; rows: [string, string[]][] }) => (
  <div>
    <h3>{title}</h3>
    <dl>
      {rows.map(([label, keys]) => (
        <div key={label}>
          <dt>{label}</dt>
          <dd>
            {keys.map((key) => (
              <kbd key={key}>{key}</kbd>
            ))}
          </dd>
        </div>
      ))}
    </dl>
  </div>
);

export const KeysDialog = ({ onClose }: { onClose: () => void }) => {
  const closeRef = useRef<HTMLButtonElement | null>(null);
  useEffect(() => closeRef.current?.focus(), []);

  return (
    <Scrim onClose={onClose}>
      <div className={`${styles.dialog} ${styles.keys}`} role="dialog" aria-modal="true" aria-labelledby="keys-title">
        <button ref={closeRef} type="button" className={styles.x} onClick={onClose} aria-label="Close shortcuts">
          <Icon name="close" />
        </button>
        <h2 id="keys-title">Keys</h2>
        <div className={styles.cols}>
          <Keys title="Tools" rows={TOOL_KEYS} />
          <Keys title="Board" rows={BOARD_KEYS} />
        </div>
        <p className={styles.credit}>Made by VIGHNESH SHUKLA with 💚</p>
      </div>
    </Scrim>
  );
};
