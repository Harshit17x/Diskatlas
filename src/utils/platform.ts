export const isDesktopApp = typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window;

const nav = typeof navigator !== 'undefined' ? navigator : undefined;
// The browser demo shows another system with ?system=ios, android, windows or mac.
const DEMO_AGENTS: Record<string, string> = { ios: 'iPhone', android: 'Android', windows: 'Windows', mac: 'Mac' };
const demoAgent = import.meta.env.DEV && !isDesktopApp && DEMO_AGENTS[new URLSearchParams(location.search).get('system') ?? ''];
const userAgent = demoAgent || (nav?.userAgent ?? '');
export const isAndroid = /Android/i.test(userAgent);
// An iPad calls itself a Mac, but no Mac has a touch screen.
export const isIOS = /iPhone|iPad|iPod/i.test(userAgent) || (/Macintosh/i.test(userAgent) && (nav?.maxTouchPoints ?? 0) > 1);
export const isMac = !isIOS && /Mac/i.test(userAgent);
export const isWindows = /Windows/i.test(userAgent);
/** Phones and tablets. DiskAtlas keeps a trash of its own there, and there is no keyboard. */
export const isMobile = isAndroid || isIOS;

/** What to call the thing the app runs on. */
export const DEVICE = isMobile ? 'phone' : 'computer';

/** What the system calls the place deleted files go to. */
export const BIN = isWindows ? 'Recycle Bin' : 'Trash';

/** `K` becomes ⌘K on a Mac and Ctrl+K elsewhere. */
export const shortcut = (key: string) => (isMac ? `⌘${key}` : `Ctrl+${key}`);

/** The Mac window buttons sit on top of the sidebar, so it needs to leave room for them. */
export const hasOverlayTitleBar = isDesktopApp && isMac;
