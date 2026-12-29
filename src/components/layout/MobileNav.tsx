import React, { useState } from 'react';
import { Menu, type LucideIcon } from 'lucide-react';
import { useUIStore } from '../../stores/uiStore';
import type { ActiveTab } from '../../types/ui';
import { Modal } from '../common/Modal';
import { isIOS } from '../../utils/platform';
import { NAV_ITEMS } from './navigation';

const MAIN: { id: ActiveTab; label: string }[] = [
  { id: 'dashboard', label: 'Home' },
  { id: 'explorer', label: 'Explore' },
  { id: 'cleanup', label: 'Clean up' },
  isIOS ? { id: 'photos', label: 'Photos' } : { id: 'duplicates', label: 'Duplicates' },
];
const REST = NAV_ITEMS.filter((item) => !MAIN.some((main) => main.id === item.id));

/** Bottom bar that takes the sidebar's place on phones. */
export const MobileNav: React.FC = () => {
  const { activeTab, setActiveTab } = useUIStore();
  const [moreOpen, setMoreOpen] = useState(false);

  const tab = (label: string, Icon: LucideIcon, isActive: boolean, onClick: () => void) => (
    <button
      key={label}
      onClick={onClick}
      aria-current={isActive ? 'page' : undefined}
      className={`flex flex-1 flex-col items-center gap-1 pb-2 pt-2 text-3xs transition-colors ${
        isActive ? 'font-medium text-primary' : 'text-muted'
      }`}
    >
      <span className={`rounded-full px-4 py-1 transition-colors duration-200 ${isActive ? 'bg-elevated' : ''}`}>
        <Icon className="h-5 w-5" strokeWidth={isActive ? 2.25 : 1.75} />
      </span>
      {label}
    </button>
  );

  return (
    <nav aria-label="Screens" className="flex flex-shrink-0 border-t border-border bg-canvas px-1 pb-[var(--safe-bottom)] md:hidden">
      {MAIN.map(({ id, label }) =>
        tab(label, NAV_ITEMS.find((item) => item.id === id)!.icon, activeTab === id, () => setActiveTab(id))
      )}
      {tab('More', Menu, REST.some((item) => item.id === activeTab), () => setMoreOpen(true))}

      <Modal isOpen={moreOpen} onClose={() => setMoreOpen(false)} title="More">
        <ul className="-mx-2">
          {REST.map(({ id, label, icon: Icon }) => (
            <li key={id}>
              <button
                aria-current={activeTab === id ? 'page' : undefined}
                onClick={() => {
                  setActiveTab(id);
                  setMoreOpen(false);
                }}
                className={`flex h-12 w-full items-center gap-4 rounded px-3 text-sm active:bg-elevated ${
                  activeTab === id ? 'font-medium' : 'text-secondary'
                }`}
              >
                <Icon className="h-5 w-5" strokeWidth={1.75} />
                {label}
              </button>
            </li>
          ))}
        </ul>
      </Modal>
    </nav>
  );
};
