import { useCallback, useLayoutEffect, useRef, useState } from "react";

/**
 * The width of an element's box, kept up to date as it changes.
 *
 * For a list that is laid out by the room IT has - beside a navigation that
 * may be folded away, or inside another page - and not by the width of the
 * window. Measured before the first paint, so the first thing drawn is
 * already the right layout.
 */
export const useBoxWidth = <Box extends HTMLElement>(): [(node: Box | null) => void, number | null] => {
  const [node, setNode] = useState<Box | null>(null);
  const [width, setWidth] = useState<number | null>(null);
  const last = useRef<number | null>(null);
  const ref = useCallback((next: Box | null) => setNode(next), []);

  useLayoutEffect(() => {
    if (!node) return undefined;
    const read = () => {
      const now = Math.round(node.getBoundingClientRect().width);
      if (now !== last.current) {
        last.current = now;
        setWidth(now);
      }
    };
    read();
    if (typeof ResizeObserver === "undefined") return undefined;
    const observer = new ResizeObserver(read);
    observer.observe(node);
    return () => observer.disconnect();
  }, [node]);

  return [ref, width];
};
