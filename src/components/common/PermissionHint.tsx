import React, { useEffect, useState } from 'react';
import { isMac } from '../../utils/platform';

const STALL_MS = 6000;

/**
 * macOS holds back an app that opens a protected folder until the person answers its privacy
 * message. Shows why nothing is moving once `progress` has stayed the same for a few seconds.
 */
export const PermissionHint: React.FC<{ progress?: string | number; className?: string }> = ({
  progress,
  className = '',
}) => {
  const [stalled, setStalled] = useState(false);

  useEffect(() => {
    setStalled(false);
    const timer = setTimeout(() => setStalled(true), STALL_MS);
    return () => clearTimeout(timer);
  }, [progress]);

  if (!stalled || !isMac) return null;
  return (
    <p role="status" className={`anim-fade text-xs text-secondary ${className}`}>
      Still waiting? macOS may be asking whether DiskAtlas can read these folders. Answer its message to continue.
    </p>
  );
};
