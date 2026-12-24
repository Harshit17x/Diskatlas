import { create } from 'zustand';

export interface Notice {
  id: number;
  text: string;
  tone: 'info' | 'busy' | 'error';
  action?: { label: string; run: () => void };
}

const VISIBLE_MS = 5000;
let nextId = 1;
let timer: ReturnType<typeof setTimeout> | undefined;

interface NoticeState {
  notice: Notice | null;
  show: (text: string, options?: Partial<Pick<Notice, 'tone' | 'action'>>) => void;
  dismiss: () => void;
}

/** One short message at the bottom of the window. A new one replaces the last. */
export const useNoticeStore = create<NoticeState>((set) => ({
  notice: null,
  show: (text, { tone = 'info', action } = {}) => {
    clearTimeout(timer);
    // A busy notice stays until the result replaces it.
    if (tone !== 'busy') timer = setTimeout(() => set({ notice: null }), VISIBLE_MS);
    set({ notice: { id: nextId++, text, tone, action } });
  },
  dismiss: () => {
    clearTimeout(timer);
    set({ notice: null });
  },
}));
