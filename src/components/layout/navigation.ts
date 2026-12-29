import {
  AppWindow,
  Copy,
  EyeOff,
  FolderTree,
  History,
  Images,
  LayoutGrid,
  Lightbulb,
  PieChart,
  Settings,
  Sparkles,
  Terminal,
  type LucideIcon,
} from 'lucide-react';
import type { ActiveTab } from '../../types/ui';
import { isIOS, isMobile, shortcut } from '../../utils/platform';

export interface NavEntry {
  id: ActiveTab;
  label: string;
  icon: LucideIcon;
  shortcut?: string;
  /** Looks at things only a computer has. */
  computerOnly?: boolean;
  /** Elsewhere the photos are files like all others. */
  iphoneOnly?: boolean;
}

const GROUPS: { title: string; items: NavEntry[] }[] = [
  {
    title: 'Overview',
    items: [
      { id: 'dashboard', label: 'Dashboard', icon: LayoutGrid, shortcut: shortcut('1') },
      { id: 'explorer', label: 'Drive Explorer', icon: FolderTree, shortcut: shortcut('2') },
      { id: 'analysis', label: 'Storage Analysis', icon: PieChart, shortcut: shortcut('3') },
    ],
  },
  {
    title: 'Find space',
    items: [
      { id: 'intelligence', label: 'Recommendations', icon: Lightbulb, shortcut: shortcut('4') },
      { id: 'developer', label: 'Developer Storage', icon: Terminal, shortcut: shortcut('5'), computerOnly: true },
      { id: 'hidden', label: 'Hidden Files', icon: EyeOff, shortcut: shortcut('6') },
      { id: 'applications', label: 'Applications', icon: AppWindow, shortcut: shortcut('7'), computerOnly: true },
      { id: 'duplicates', label: 'Duplicate Finder', icon: Copy, shortcut: shortcut('8') },
      { id: 'photos', label: 'Photos', icon: Images, iphoneOnly: true },
      { id: 'cleanup', label: 'Cleanup Center', icon: Sparkles, shortcut: shortcut('9') },
    ],
  },
  {
    title: 'App',
    items: [
      { id: 'history', label: 'History', icon: History, shortcut: shortcut('0') },
      { id: 'settings', label: 'Settings', icon: Settings, shortcut: shortcut(',') },
    ],
  },
];

export const NAV_GROUPS = GROUPS.map((group) => ({
  ...group,
  items: group.items.filter((item) => !(isMobile && item.computerOnly) && !(!isIOS && item.iphoneOnly)),
}));

export const NAV_ITEMS = NAV_GROUPS.flatMap((group) => group.items);
