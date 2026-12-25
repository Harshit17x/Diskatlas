import { useSyncExternalStore } from 'react';

// Tailwind's `md` breakpoint. Computer windows are always wider.
const query = window.matchMedia('(max-width: 767px)');

/** True on phones, for the few places that need a different structure and not just other styles. */
export const useIsNarrow = () =>
  useSyncExternalStore(
    (onChange) => {
      query.addEventListener('change', onChange);
      return () => query.removeEventListener('change', onChange);
    },
    () => query.matches
  );
