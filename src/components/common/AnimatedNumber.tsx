import React, { useEffect, useRef, useState } from 'react';

interface AnimatedNumberProps {
  value: number;
  format: (value: number) => string;
  duration?: number;
}

/** Counts from the previous value to the new one. */
export const AnimatedNumber: React.FC<AnimatedNumberProps> = ({ value, format, duration = 800 }) => {
  const [shown, setShown] = useState(0);
  const shownRef = useRef(0);

  useEffect(() => {
    const from = shownRef.current;
    if (from === value) return;
    const still = window.matchMedia('(prefers-reduced-motion: reduce)').matches || document.hidden;
    if (still) {
      shownRef.current = value;
      setShown(value);
      return;
    }
    const start = performance.now();
    let frame = 0;
    const step = (now: number) => {
      const t = Math.min((now - start) / duration, 1);
      const next = from + (value - from) * (1 - Math.pow(1 - t, 4));
      shownRef.current = t === 1 ? value : next;
      setShown(shownRef.current);
      if (t < 1) frame = requestAnimationFrame(step);
    };
    frame = requestAnimationFrame(step);
    // A window in the background draws no frames: make sure the final value still shows.
    const settle = window.setTimeout(() => {
      shownRef.current = value;
      setShown(value);
    }, duration + 100);
    return () => {
      cancelAnimationFrame(frame);
      window.clearTimeout(settle);
    };
  }, [value, duration]);

  return <span className="tabular-nums">{format(shown)}</span>;
};
