import React, { useLayoutEffect, useRef, useState } from 'react';

interface SlidingPillProps {
  /** Changes when the marked element changes, so the pill moves to it. */
  activeKey: string;
  className?: string;
}

/** Background that glides to the sibling marked `data-active="true"`. */
export const SlidingPill: React.FC<SlidingPillProps> = ({ activeKey, className = '' }) => {
  const ref = useRef<HTMLSpanElement>(null);
  const placed = useRef(false);
  const [box, setBox] = useState<{ x: number; y: number; w: number; h: number } | null>(null);

  useLayoutEffect(() => {
    const parent = ref.current?.parentElement;
    if (!parent) return;
    const measure = () => {
      const active = parent.querySelector<HTMLElement>('[data-active="true"]');
      if (!active) return setBox(null);
      const p = parent.getBoundingClientRect();
      const a = active.getBoundingClientRect();
      setBox({
        x: a.left - p.left - parent.clientLeft + parent.scrollLeft,
        y: a.top - p.top - parent.clientTop + parent.scrollTop,
        w: a.width,
        h: a.height,
      });
    };
    measure();
    // Appear in place the first time, glide after that.
    const frame = requestAnimationFrame(() => { placed.current = true; });
    const observer = new ResizeObserver(measure);
    observer.observe(parent);
    // A tab can grow, such as when its count arrives, in a bar that is already full.
    for (const item of parent.children) if (item !== ref.current) observer.observe(item);
    return () => {
      cancelAnimationFrame(frame);
      observer.disconnect();
    };
  }, [activeKey]);

  return (
    <span
      ref={ref}
      aria-hidden
      className={`absolute left-0 top-0 pointer-events-none ${
        placed.current ? 'transition-[transform,width,height] duration-300 ease-out' : ''
      } ${className}`}
      style={
        box
          ? { transform: `translate(${box.x}px, ${box.y}px)`, width: box.w, height: box.h }
          : { opacity: 0 }
      }
    />
  );
};
