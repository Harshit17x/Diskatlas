import React, { useEffect, useRef, useState } from 'react';
import { CloudOff } from 'lucide-react';
import { safeInvoke } from '../../utils/tauri';

const PIXELS = 300;
/** Pictures seen before, so scrolling back does not ask the phone again. */
const known = new Map<string, string | null>();

/** Asks for the picture when it comes near the screen. */
export const PhotoPicture: React.FC<{ id: string; className?: string }> = ({ id, className = '' }) => {
  const box = useRef<HTMLSpanElement>(null);
  const [picture, setPicture] = useState<string | null | undefined>(known.get(id));

  useEffect(() => {
    if (picture !== undefined || !box.current) return;
    let current = true;
    const observer = new IntersectionObserver(
      async ([entry]) => {
        if (!entry.isIntersecting) return;
        observer.disconnect();
        const res = await safeInvoke<string | null>('get_photo_thumbnail', { id, pixels: PIXELS });
        const found = res.ok ? res.data : null;
        known.set(id, found);
        if (current) setPicture(found);
      },
      { rootMargin: '300px' }
    );
    observer.observe(box.current);
    return () => {
      current = false;
      observer.disconnect();
    };
  }, [id, picture]);

  return (
    <span ref={box} className={`flex h-full w-full items-center justify-center overflow-hidden ${className}`}>
      {picture ? (
        <img src={picture} alt="" className="anim-fade h-full w-full object-cover" />
      ) : (
        picture === null && <CloudOff className="h-5 w-5 text-muted" />
      )}
    </span>
  );
};
