import React from 'react';
import {
  LayoutGrid,
  FolderTree,
  PieChart,
  Lightbulb,
  Terminal,
  EyeOff,
  AppWindow,
  Copy,
  Sparkles,
  History,
  Settings,
  PanelLeftClose,
  PanelLeftOpen,
  type LucideIcon,
} from 'lucide-react';
import { useUIStore } from '../../stores/uiStore';
import type { ActiveTab } from '../../types/ui';
import { hasOverlayTitleBar } from '../../utils/platform';
import { SlidingPill } from '../common/SlidingPill';
import { Logo } from './Logo';

interface NavEntry {
  id: ActiveTab;
  label: string;
  icon: LucideIcon;
  shortcut: string;
}

const NAV_GROUPS: { title: string; items: NavEntry[] }[] = [
  {
    title: 'Overview',
    items: [
      { id: 'dashboard', label: 'Dashboard', icon: LayoutGrid, shortcut: '⌘1' },
      { id: 'explorer', label: 'Drive Explorer', icon: FolderTree, shortcut: '⌘2' },
      { id: 'analysis', label: 'Storage Analysis', icon: PieChart, shortcut: '⌘3' },
    ],
  },
  {
    title: 'Find space',
    items: [
      { id: 'intelligence', label: 'Recommendations', icon: Lightbulb, shortcut: '⌘4' },
      { id: 'developer', label: 'Developer Storage', icon: Terminal, shortcut: '⌘5' },
      { id: 'hidden', label: 'Hidden Files', icon: EyeOff, shortcut: '⌘6' },
      { id: 'applications', label: 'Applications', icon: AppWindow, shortcut: '⌘7' },
      { id: 'duplicates', label: 'Duplicate Finder', icon: Copy, shortcut: '⌘8' },
      { id: 'cleanup', label: 'Cleanup Center', icon: Sparkles, shortcut: '⌘9' },
    ],
  },
  {
    title: 'App',
    items: [
      { id: 'history', label: 'History', icon: History, shortcut: '⌘0' },
      { id: 'settings', label: 'Settings', icon: Settings, shortcut: '⌘,' },
    ],
  },
];

export const Sidebar: React.FC = () => {
  const { activeTab, setActiveTab, sidebarCollapsed: collapsed, toggleSidebar } = useUIStore();
  const ToggleIcon = collapsed ? PanelLeftOpen : PanelLeftClose;

  return (
    <aside
      className={`flex flex-shrink-0 flex-col border-r border-border bg-sidebar transition-[width] duration-300 ease-out ${
        collapsed ? 'w-[84px]' : 'w-60'
      }`}
    >
      <div
        data-tauri-drag-region
        className={`flex h-14 flex-shrink-0 items-center gap-2.5 ${
          hasOverlayTitleBar ? 'pl-[96px]' : collapsed ? 'justify-center' : 'pl-5'
        }`}
      >
        {!(hasOverlayTitleBar && collapsed) && <Logo className="pointer-events-none h-5 w-5 flex-shrink-0" />}
        {!collapsed && (
          <span className="pointer-events-none text-sm font-semibold tracking-tight">DiskAtlas</span>
        )}
      </div>

      <nav className="flex-1 overflow-y-auto overflow-x-hidden px-3 pb-3">
        <div className="relative">
          <SlidingPill
            activeKey={`${activeTab}-${collapsed}`}
            className="rounded bg-panel border border-border shadow-card"
          />
          {NAV_GROUPS.map((group) => (
            <div key={group.title} className="pt-3 first:pt-1">
              <div
                className={`px-3 pb-1.5 text-3xs font-medium text-muted transition-opacity duration-200 ${
                  collapsed ? 'opacity-0' : ''
                }`}
              >
                {group.title}
              </div>
              {group.items.map(({ id, label, icon: Icon, shortcut }) => {
                const isActive = activeTab === id;
                return (
                  <button
                    key={id}
                    data-active={isActive}
                    aria-current={isActive ? 'page' : undefined}
                    aria-label={label}
                    title={collapsed ? label : undefined}
                    onClick={() => setActiveTab(id)}
                    className={`group relative z-10 flex h-9 w-full items-center gap-3 rounded text-xs transition-colors ${
                      collapsed ? 'justify-center' : 'px-3'
                    } ${isActive ? 'font-medium text-primary' : 'text-secondary hover:text-primary'}`}
                  >
                    <Icon
                      className="h-4 w-4 flex-shrink-0 transition-transform duration-200 ease-out group-hover:scale-110"
                      strokeWidth={isActive ? 2.25 : 1.75}
                    />
                    {!collapsed && (
                      <>
                        <span className="flex-1 truncate text-left">{label}</span>
                        <span className="text-3xs text-muted opacity-0 transition-opacity group-hover:opacity-100">
                          {shortcut}
                        </span>
                      </>
                    )}
                  </button>
                );
              })}
            </div>
          ))}
        </div>
      </nav>

      <div className={`p-3 ${collapsed ? 'flex justify-center' : ''}`}>
        <button
          onClick={toggleSidebar}
          title={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
          aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
          className="rounded p-2 text-muted transition hover:bg-elevated hover:text-primary active:scale-95"
        >
          <ToggleIcon className="h-4 w-4" />
        </button>
      </div>
    </aside>
  );
};
