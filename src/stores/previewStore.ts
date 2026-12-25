import { create } from 'zustand';

interface PreviewState {
  /** Where the item is now. */
  path: string | null;
  /** Where to say it is, for items in the app's trash. */
  shownPath: string | null;
  open: (path: string, shownPath?: string) => void;
  close: () => void;
}

export const usePreviewStore = create<PreviewState>((set) => ({
  path: null,
  shownPath: null,
  open: (path, shownPath) => set({ path, shownPath: shownPath ?? path }),
  close: () => set({ path: null, shownPath: null }),
}));
