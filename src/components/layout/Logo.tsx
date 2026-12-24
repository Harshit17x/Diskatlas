import React from 'react';

/** A disk seen from above with one sector lifted out. */
export const Logo: React.FC<{ className?: string }> = ({ className }) => (
  <svg viewBox="0 0 24 24" fill="none" className={className} aria-hidden>
    <path d="M12 2.5a9.5 9.5 0 1 0 9.5 9.5H12V2.5Z" fill="currentColor" />
    <path d="M14.5 1.6a9.5 9.5 0 0 1 7.9 7.9h-7.9V1.6Z" fill="currentColor" opacity="0.45" />
  </svg>
);
