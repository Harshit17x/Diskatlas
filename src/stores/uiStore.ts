import { create } from 'zustand';
import type { ActiveTab } from '../types/ui';
import { isDesktopApp, isMobile } from '../utils/platform';
import { safeInvoke } from '../utils/tauri';
import { applyTheme, type RevealOrigin } from '../utils/theme';

export type ThemeMode = 'light' | 'dark';
export type ThemePreference = ThemeMode | 'system';
export type ExplorerViewMode = 'treemap' | 'sunburst' | 'analytics' | 'table';
export type CleanupTabMode = 'quick_sweep' | 'plan' | 'audit' | 'forgotten';

interface UIState {
  activeTab: ActiveTab;
  requestedExplorerView: ExplorerViewMode | null;
  /** Folder the Drive Explorer should open at, set by whoever sends the user there. */
  requestedExplorerPath: string | null;
  requestedCleanupTab: CleanupTabMode | null;
  sidebarCollapsed: boolean;
  commandPaletteOpen: boolean;
  theme: ThemeMode;
  themePreference: ThemePreference;
  setActiveTab: (tab: ActiveTab) => void;
  setRequestedExplorerView: (view: ExplorerViewMode | null) => void;
  setRequestedExplorerPath: (path: string | null) => void;
  setRequestedCleanupTab: (tab: CleanupTabMode | null) => void;
  toggleSidebar: () => void;
  setCommandPaletteOpen: (open: boolean) => void;
  setTheme: (preference: ThemePreference, origin?: RevealOrigin) => void;
  toggleTheme: (origin?: RevealOrigin) => void;
}

const THEME_KEY = 'diskatlas_theme';
const systemDark =
  typeof window !== 'undefined' ? window.matchMedia('(prefers-color-scheme: dark)') : null;

const loadPreference = (): ThemePreference => {
  const saved = typeof window !== 'undefined' ? localStorage.getItem(THEME_KEY) : null;
  if (saved === 'light' || saved === 'dark' || saved === 'system') return saved;
  return isMobile ? 'system' : 'light';
};

const resolveTheme = (preference: ThemePreference): ThemeMode => {
  if (preference !== 'system') return preference;
  return systemDark?.matches ? 'dark' : 'light';
};

/** The phone draws the bars around the page itself. */
const paintSystemBars = (theme: ThemeMode, preference: ThemePreference) => {
  if (isMobile && isDesktopApp) void safeInvoke('set_dark_bars', { dark: theme === 'dark', automatic: preference === 'system' });
};

const initialPreference = loadPreference();
if (typeof document !== 'undefined') {
  document.documentElement.classList.toggle('dark', resolveTheme(initialPreference) === 'dark');
  paintSystemBars(resolveTheme(initialPreference), initialPreference);
}

export const useUIStore = create<UIState>((set, get) => ({
  activeTab: 'dashboard',
  requestedExplorerView: null,
  requestedExplorerPath: null,
  requestedCleanupTab: null,
  sidebarCollapsed: false,
  commandPaletteOpen: false,
  theme: resolveTheme(initialPreference),
  themePreference: initialPreference,
  setActiveTab: (tab) => set({ activeTab: tab }),
  setRequestedExplorerView: (view) => set({ requestedExplorerView: view }),
  setRequestedExplorerPath: (path) => set({ requestedExplorerPath: path }),
  setRequestedCleanupTab: (tab) => set({ requestedCleanupTab: tab }),
  toggleSidebar: () => set((s) => ({ sidebarCollapsed: !s.sidebarCollapsed })),
  setCommandPaletteOpen: (open) => set({ commandPaletteOpen: open }),
  setTheme: (themePreference, origin) => {
    const theme = resolveTheme(themePreference);
    localStorage.setItem(THEME_KEY, themePreference);
    applyTheme(theme === 'dark', origin);
    paintSystemBars(theme, themePreference);
    set({ theme, themePreference });
  },
  toggleTheme: (origin) => get().setTheme(get().theme === 'light' ? 'dark' : 'light', origin),
}));

// Follow the system when it changes between light and dark.
systemDark?.addEventListener('change', () => {
  const { themePreference, setTheme } = useUIStore.getState();
  if (themePreference === 'system') setTheme('system');
});
