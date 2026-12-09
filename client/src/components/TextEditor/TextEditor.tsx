import { useEffect, useRef, useState } from "react";
import type { TextPrimitive } from "shared/primitives";
import styles from "./TextEditor.module.css";
import { useDebouncedValue } from "../../hooks/useDebouncedValue";
import { TEXT_LINE_HEIGHT, TEXT_PADDING_X, TEXT_PADDING_Y } from "../../lib/geometry";
import { useViewStore } from "../../stores/viewStore";

type TextEditorProps = {
  primitive: TextPrimitive;
  /** A step while editing. `onCommit` ends the edit. */
  onChange: (id: string, changes: Partial<TextPrimitive>) => void;
  onCommit: (id: string) => void;
};

export const TextEditor = ({ primitive, onChange, onCommit }: TextEditorProps) => {
  const transform = useViewStore((state) => state.transform);
  const [draft, setValue] = useState(primitive.text);
  const [isEditing, setIsEditing] = useState(false);
  const value = isEditing ? draft : primitive.text;
  const debouncedValue = useDebouncedValue(value, 120);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const wrapperRef = useRef<HTMLDivElement | null>(null);
  const latestValueRef = useRef(value);
  const committedRef = useRef(false);
  const onChangeRef = useRef(onChange);
  const onCommitRef = useRef(onCommit);
  const primitiveIdRef = useRef(primitive.id);
  const primitiveTextRef = useRef(primitive.text);

  const scale = transform.scale;
  const left = primitive.x * scale + transform.offsetX;
  const top = primitive.y * scale + transform.offsetY;
  const width = primitive.width * scale;
  const height = primitive.height * scale;

  useEffect(() => {
    onChangeRef.current = onChange;
    onCommitRef.current = onCommit;
    primitiveIdRef.current = primitive.id;
    primitiveTextRef.current = primitive.text;
  }, [onChange, onCommit, primitive.id, primitive.text]);

  useEffect(() => {
    latestValueRef.current = value;
  }, [value]);

  useEffect(() => {
    if (!isEditing) return;
    if (debouncedValue !== primitive.text) {
      onChange(primitive.id, {
        text: debouncedValue,
      });
    }
  }, [debouncedValue, isEditing, onChange, primitive.id, primitive.text]);

  useEffect(() => {
    const frame = window.requestAnimationFrame(() => {
      const textarea = textareaRef.current;
      if (!textarea) return;
      textarea.focus();
      // Reopened text continues where it ends rather than in front of it.
      const end = textarea.value.length;
      textarea.setSelectionRange(end, end);
    });
    return () => window.cancelAnimationFrame(frame);
  }, []);

  const handleBlur = () => {
    setIsEditing(false);
    committedRef.current = true;
    if (value !== primitive.text) {
      onChange(primitive.id, { text: value });
    }
    onCommit(primitive.id);
  };

  useEffect(() => {
    // The listener captures so it commits before the canvas handles the same press.
    // That handler replaces or closes this editor, and React unmounts it before a
    // bubbling window listener would run, which lost whatever had been typed.
    // React runs this effect inside the pointerdown that placed the text, so that
    // same event must not close the editor it just opened.
    const openedAt = performance.now();
    const handlePointerDown = (event: PointerEvent) => {
      if (event.timeStamp <= openedAt) return;
      const target = event.target as Node | null;
      if (!target || wrapperRef.current?.contains(target)) {
        return;
      }
      if (committedRef.current) {
        return;
      }
      const nextValue = latestValueRef.current;
      const currentId = primitiveIdRef.current;
      committedRef.current = true;
      setIsEditing(false);
      if (nextValue !== primitiveTextRef.current) {
        onChangeRef.current(currentId, { text: nextValue });
      }
      onCommitRef.current(currentId);
    };

    window.addEventListener("pointerdown", handlePointerDown, true);
    return () => {
      window.removeEventListener("pointerdown", handlePointerDown, true);
    };
  }, []);

  const handleResize = (event: React.PointerEvent<HTMLDivElement>, corner: string) => {
    event.stopPropagation();
    const startX = event.clientX;
    const startY = event.clientY;
    const startWidth = primitive.width;
    const startHeight = primitive.height;

    const onMove = (moveEvent: PointerEvent) => {
      const dx = (moveEvent.clientX - startX) / scale;
      const dy = (moveEvent.clientY - startY) / scale;
      const nextWidth = Math.max(120, startWidth + (corner.includes("right") ? dx : -dx));
      const nextHeight = Math.max(40, startHeight + (corner.includes("bottom") ? dy : -dy));
      const nextX = corner.includes("left") ? primitive.x + dx : primitive.x;
      const nextY = corner.includes("top") ? primitive.y + dy : primitive.y;

      onChange(primitive.id, {
        width: nextWidth,
        height: nextHeight,
        x: nextX,
        y: nextY,
      });
    };

    const onUp = () => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      onCommit(primitive.id);
    };

    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
  };

  const handleInput = (event: React.FormEvent<HTMLTextAreaElement>) => {
    const minWidth = 120;
    const minHeight = 40;
    const target = event.currentTarget;
    const nextWidth = Math.max(minWidth, target.scrollWidth / scale);
    const nextHeight = Math.max(minHeight, target.scrollHeight / scale);
    onChange(primitive.id, { width: nextWidth, height: nextHeight });
  };

  return (
    <div
      className={styles.wrapper}
      ref={wrapperRef}
      style={{
        transform: `translate(${left}px, ${top}px) rotate(${primitive.rotation ?? 0}rad)`,
        transformOrigin: "top left",
        width,
        height,
      }}
    >
      <textarea
        ref={textareaRef}
        className={styles.textarea}
        value={value}
        onChange={(event) => setValue(event.target.value)}
        onInput={handleInput}
        maxLength={32768}
        onFocus={() => {
          setValue(primitive.text);
          setIsEditing(true);
        }}
        onBlur={handleBlur}
        onKeyDown={(event) => {
          if (event.key === "Escape") handleBlur();
        }}
        onMouseDown={(event) => event.stopPropagation()}
        style={{
          fontSize: `${primitive.fontSize * scale}px`,
          lineHeight: TEXT_LINE_HEIGHT,
          padding: `${TEXT_PADDING_Y * scale}px ${TEXT_PADDING_X * scale}px`,
          fontFamily: primitive.fontFamily,
          color: primitive.color,
          textAlign: primitive.align,
        }}
      />
      <div className={styles.selection} />
      <div className={styles.handle} data-corner="top-left" onPointerDown={(event) => handleResize(event, "top-left")} />
      <div className={styles.handle} data-corner="top-right" onPointerDown={(event) => handleResize(event, "top-right")} />
      <div className={styles.handle} data-corner="bottom-left" onPointerDown={(event) => handleResize(event, "bottom-left")} />
      <div className={styles.handle} data-corner="bottom-right" onPointerDown={(event) => handleResize(event, "bottom-right")} />
    </div>
  );
};
