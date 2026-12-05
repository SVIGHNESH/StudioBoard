import { type RefObject, useEffect } from "react";

export const useResizeObserver = (ref: RefObject<HTMLElement | null>, callback: () => void) => {
  useEffect(() => {
    const element = ref.current;
    if (!element) return;
    const observer = new ResizeObserver(() => callback());
    observer.observe(element);
    return () => observer.disconnect();
  }, [ref, callback]);
};
