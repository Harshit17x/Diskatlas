import React from 'react';
import { Monitor, Moon, Sun } from 'lucide-react';
import { useUIStore, type ThemePreference } from '../../stores/uiStore';
import { SlidingPill } from './SlidingPill';

const centerOf = (element: HTMLElement) => {
  const box = element.getBoundingClientRect();
  return { x: box.left + box.width / 2, y: box.top + box.height / 2 };
};

/** One-press light/dark button for the header. */
export const ThemeToggle: React.FC = () => {
  const { theme, toggleTheme } = useUIStore();
  const isDark = theme === 'dark';
  const label = isDark ? 'Switch to light mode' : 'Switch to dark mode';
  const icon = 'absolute inset-0 m-auto w-4 h-4 transition duration-500 ease-out';

  return (
    <button
      onClick={(e) => toggleTheme(centerOf(e.currentTarget))}
      title={label}
      aria-label={label}
      className="relative h-10 w-10 rounded md:h-8 md:w-8 text-secondary transition hover:bg-elevated hover:text-primary active:scale-90"
    >
      <Sun className={`${icon} ${isDark ? 'rotate-0 scale-100' : '-rotate-90 scale-0'}`} />
      <Moon className={`${icon} ${isDark ? 'rotate-90 scale-0' : 'rotate-0 scale-100'}`} />
    </button>
  );
};

const OPTIONS: { id: ThemePreference; label: string; icon: React.ReactNode }[] = [
  { id: 'light', label: 'Light', icon: <Sun className="w-3.5 h-3.5" /> },
  { id: 'dark', label: 'Dark', icon: <Moon className="w-3.5 h-3.5" /> },
  { id: 'system', label: 'System', icon: <Monitor className="w-3.5 h-3.5" /> },
];

/** Light / Dark / System choice for Settings. */
export const ThemePicker: React.FC = () => {
  const { themePreference, setTheme } = useUIStore();
  return (
    <div role="radiogroup" aria-label="Theme" className="relative inline-flex gap-0.5 rounded-md bg-elevated p-1">
      <SlidingPill activeKey={themePreference} className="rounded border border-border bg-panel shadow-card" />
      {OPTIONS.map(({ id, label, icon }) => (
        <button
          key={id}
          role="radio"
          aria-checked={themePreference === id}
          data-active={themePreference === id}
          onClick={(e) => setTheme(id, centerOf(e.currentTarget))}
          className={`relative z-10 flex items-center gap-1.5 rounded px-3 py-1.5 text-2xs font-medium transition-colors ${
            themePreference === id ? 'text-primary' : 'text-secondary hover:text-primary'
          }`}
        >
          {icon}
          {label}
        </button>
      ))}
    </div>
  );
};
