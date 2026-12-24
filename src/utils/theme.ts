/** Point the new theme spreads out from, usually the button that was pressed. */
export interface RevealOrigin {
  x: number;
  y: number;
}

type ViewTransitionDocument = Document & {
  startViewTransition?: (update: () => void) => unknown;
};

/** Switches the page between light and dark with a circular reveal, or a short fade. */
export function applyTheme(dark: boolean, origin?: RevealOrigin) {
  const root = document.documentElement;
  if (root.classList.contains('dark') === dark) return;
  const update = () => root.classList.toggle('dark', dark);
  const doc = document as ViewTransitionDocument;
  const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  if (reducedMotion || document.hidden) {
    update();
    return;
  }

  if (!doc.startViewTransition) {
    root.classList.add('theme-fade');
    update();
    window.setTimeout(() => root.classList.remove('theme-fade'), 300);
    return;
  }

  const x = origin?.x ?? window.innerWidth / 2;
  const y = origin?.y ?? 0;
  const radius = Math.hypot(Math.max(x, window.innerWidth - x), Math.max(y, window.innerHeight - y));
  root.style.setProperty('--reveal-x', `${x}px`);
  root.style.setProperty('--reveal-y', `${y}px`);
  root.style.setProperty('--reveal-r', `${radius}px`);
  doc.startViewTransition(update);
}
