import { useEffect, useRef, useState } from 'react';

export const useAnimatedNumber = (target: number | null, durationMs = 1800) => {
  const [display, setDisplay] = useState(target ?? 0);
  const displayRef = useRef(target ?? 0);
  const rafRef = useRef<number | null>(null);
  /* Whether a real figure has been on screen yet. Until the data arrives a
     KPI reads 0 (or null); counting up from that placeholder put wrong numbers
     on screen for nearly two seconds — Home read "Answered today 1" and
     "Abandon rate 1%" while Performance, whose animation had finished, read 16
     and 16% from the very same feed. The first real value lands at once; only
     changes after that animate. */
  const settledRef = useRef(target !== null && target !== 0);

  useEffect(() => {
    if (target === null) return;
    const from = displayRef.current;
    const delta = target - from;
    let start: number | null = null;

    if (!delta || !settledRef.current) {
      if (target !== 0) settledRef.current = true;
      displayRef.current = target;
      setDisplay(target);
      return;
    }

    const tick = (now: number) => {
      if (start === null) start = now;
      const progress = Math.min(1, (now - start) / durationMs);
      const eased = 1 - Math.pow(1 - progress, 3);
      const next = from + delta * eased;
      displayRef.current = next;
      setDisplay(next);
      if (progress < 1) rafRef.current = requestAnimationFrame(tick);
    };
    rafRef.current = requestAnimationFrame(tick);

    return () => {
      if (rafRef.current) cancelAnimationFrame(rafRef.current);
    };
  }, [target, durationMs]);

  return display;
};
