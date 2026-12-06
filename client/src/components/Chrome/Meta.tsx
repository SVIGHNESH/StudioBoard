import { useEffect, useRef, useState } from "react";
import { useBoardStore } from "../../stores/boardStore";
import { useUserStore } from "../../stores/userStore";
import { userColors } from "../../lib/colors";
import { usePopover } from "../../hooks/usePopover";
import styles from "./Chrome.module.css";

type MetaProps = {
  onRename: (name: string) => void;
  onColor: (color: string) => void;
  onShare: () => void;
};

const MAX_DOTS = 4;

type NameFieldProps = { name: string; onRename: (name: string) => void };

/**
 * Your name, editable in place. The edit is kept when you press Enter, leave
 * the field, or close the sheet around it, which unmounts the field before it can blur.
 */
const NameField = ({ name, onRename }: NameFieldProps) => {
  const [draft, setDraft] = useState<string | null>(null);
  const pending = useRef<string | null>(null);
  const commitRef = useRef(onRename);

  useEffect(() => {
    commitRef.current = onRename;
  }, [onRename]);

  const commit = () => {
    const next = pending.current?.trim();
    pending.current = null;
    setDraft(null);
    if (next && next !== name) commitRef.current(next);
  };

  useEffect(() => {
    return () => {
      const next = pending.current?.trim();
      pending.current = null;
      if (next) commitRef.current(next);
    };
  }, []);

  return (
    <input
      value={draft ?? name}
      maxLength={80}
      aria-label="Your name"
      spellCheck={false}
      onChange={(event) => {
        pending.current = event.target.value;
        setDraft(event.target.value);
      }}
      onBlur={commit}
      onKeyDown={(event) => {
        if (event.key === "Enter") event.currentTarget.blur();
      }}
    />
  );
};

/** Who is on the board, your own name and colour, and the share link. */
export const Meta = ({ onRename, onColor, onShare }: MetaProps) => {
  const users = useBoardStore((state) => state.users);
  const selfId = useBoardStore((state) => state.selfId);
  const name = useUserStore((state) => state.name);
  const color = useUserStore((state) => state.color);
  const { open, setOpen, ref } = usePopover<HTMLDivElement>();

  const others = users.filter((user) => user.sessionId !== selfId);
  const count = others.length + 1;
  const dots = [color, ...others.map((user) => user.color)].slice(0, MAX_DOTS);

  return (
    <div className={`${styles.q} ${styles.meta}`}>
      <div className={`${styles.pop} ${styles.who}`} ref={ref} data-open={open}>
        <button
          type="button"
          className={styles.whoButton}
          aria-expanded={open}
          aria-haspopup="dialog"
          aria-label={`${count} ${count === 1 ? "person" : "people"} on this board`}
          onClick={() => setOpen(!open)}
        >
          <span className={styles.dots} aria-hidden="true">
            {dots.map((dot, index) => (
              <i key={index} style={{ "--c": dot } as React.CSSProperties} />
            ))}
          </span>
          <span aria-hidden="true">{count} here</span>
        </button>
        {open && (
          <div className={styles.sheet} role="dialog" aria-label="People on this board">
            <h3>On this board</h3>
            <div className={styles.person}>
              <span className={styles.dot} style={{ "--c": color } as React.CSSProperties} />
              <NameField name={name} onRename={onRename} />
            </div>
            <div className={styles.mine} role="group" aria-label="Your colour">
              {userColors.map((chip) => (
                <button
                  key={chip}
                  type="button"
                  aria-label={`Use ${chip} as your colour`}
                  aria-pressed={chip.toLowerCase() === color.toLowerCase()}
                  style={{ "--c": chip } as React.CSSProperties}
                  onClick={() => onColor(chip)}
                />
              ))}
            </div>
            {others.length > 0 ? (
              <div className={styles.others}>
                {others.map((user) => (
                  <div key={user.sessionId} className={styles.person}>
                    <span className={styles.dot} style={{ "--c": user.color } as React.CSSProperties} />
                    <span>{user.name}</span>
                  </div>
                ))}
              </div>
            ) : (
              <p className={styles.alone}>Just you for now. Share the link to draw together.</p>
            )}
          </div>
        )}
      </div>
      <button type="button" className={styles.t} onClick={onShare}>
        Share
      </button>
    </div>
  );
};
