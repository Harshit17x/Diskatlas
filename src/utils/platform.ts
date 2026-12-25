export const isDesktopApp = typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window;

const userAgent = typeof navigator !== 'undefined' ? navigator.userAgent : '';
export const isAndroid = /Android/i.test(userAgent);
export const isMac = /Mac/i.test(userAgent);

/** What to call the thing the app runs on. */
export const DEVICE = isAndroid ? 'phone' : 'computer';

/** The Mac window buttons sit on top of the sidebar, so it needs to leave room for them. */
export const hasOverlayTitleBar = isDesktopApp && isMac;
