import { useEffect, useRef } from 'react';

type Change = 'deleted' | 'scanned';

const listeners = new Set<(change: Change) => void>();

/** Files were deleted, or a scan finished: whatever is on screen is out of date. */
export const dataChanged = (change: Change) => listeners.forEach((listener) => listener(change));

/** Loads a screen again while it is open. Screens load by themselves when they are opened. */
export function useRefresh(load: (change: Change) => void) {
  const latest = useRef(load);
  latest.current = load;
  useEffect(() => {
    const listener = (change: Change) => latest.current(change);
    listeners.add(listener);
    return () => void listeners.delete(listener);
  }, []);
}
