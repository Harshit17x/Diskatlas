export const isDesktopApp = typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window;

/** The Mac window buttons sit on top of the sidebar, so it needs to leave room for them. */
export const hasOverlayTitleBar = isDesktopApp && /Mac/i.test(navigator.userAgent);
