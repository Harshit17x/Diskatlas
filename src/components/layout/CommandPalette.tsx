import React, { useState, useEffect, useRef, useMemo } from 'react';
import {
  LayoutDashboard,
  HardDrive,
  PieChart,
  Brain,
  Terminal,
  EyeOff,
  Box,
  Copy,
  Sparkles,
  History,
  Settings,
  RefreshCw,
  Search,
  SunMoon,
  Play,
} from 'lucide-react';
import { useUIStore } from '../../stores/uiStore';
import { useDriveStore } from '../../stores/driveStore';
import { useScanStore } from '../../stores/scanStore';

interface CommandItem {
  id: string;
  title: string;
  category: 'Navigation' | 'Actions';
  icon: React.ReactNode;
  shortcut?: string;
  onSelect: () => void;
}

export const CommandPalette: React.FC = () => {
  const { commandPaletteOpen, setCommandPaletteOpen, setActiveTab, toggleTheme } = useUIStore();
  const openScanModal = useScanStore((state) => state.openScanModal);
  const { fetchDrives, fetchSystemInfo, fetchDbHealth } = useDriveStore();
  const [query, setQuery] = useState('');
  const [selectedIndex, setSelectedIndex] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);

  const commands: CommandItem[] = useMemo(
    () => [
      {
        id: 'nav-dashboard',
        title: 'Dashboard',
        category: 'Navigation',
        icon: <LayoutDashboard className="w-4 h-4" />,
        shortcut: '⌘1',
        onSelect: () => setActiveTab('dashboard'),
      },
      {
        id: 'nav-explorer',
        title: 'Drive Explorer',
        category: 'Navigation',
        icon: <HardDrive className="w-4 h-4" />,
        shortcut: '⌘2',
        onSelect: () => setActiveTab('explorer'),
      },
      {
        id: 'nav-analysis',
        title: 'Storage Analysis',
        category: 'Navigation',
        icon: <PieChart className="w-4 h-4" />,
        shortcut: '⌘3',
        onSelect: () => setActiveTab('analysis'),
      },
      {
        id: 'nav-intelligence',
        title: 'Recommendations',
        category: 'Navigation',
        icon: <Brain className="w-4 h-4" />,
        shortcut: '⌘4',
        onSelect: () => setActiveTab('intelligence'),
      },
      {
        id: 'nav-developer',
        title: 'Developer Storage',
        category: 'Navigation',
        icon: <Terminal className="w-4 h-4" />,
        shortcut: '⌘5',
        onSelect: () => setActiveTab('developer'),
      },
      {
        id: 'nav-hidden',
        title: 'Hidden Files',
        category: 'Navigation',
        icon: <EyeOff className="w-4 h-4" />,
        shortcut: '⌘6',
        onSelect: () => setActiveTab('hidden'),
      },
      {
        id: 'nav-applications',
        title: 'Applications',
        category: 'Navigation',
        icon: <Box className="w-4 h-4" />,
        shortcut: '⌘7',
        onSelect: () => setActiveTab('applications'),
      },
      {
        id: 'nav-duplicates',
        title: 'Duplicate Finder',
        category: 'Navigation',
        icon: <Copy className="w-4 h-4" />,
        shortcut: '⌘8',
        onSelect: () => setActiveTab('duplicates'),
      },
      {
        id: 'nav-cleanup',
        title: 'Cleanup Center',
        category: 'Navigation',
        icon: <Sparkles className="w-4 h-4" />,
        shortcut: '⌘9',
        onSelect: () => setActiveTab('cleanup'),
      },
      {
        id: 'nav-history',
        title: 'Storage History',
        category: 'Navigation',
        icon: <History className="w-4 h-4" />,
        shortcut: '⌘0',
        onSelect: () => setActiveTab('history'),
      },
      {
        id: 'nav-settings',
        title: 'Settings',
        category: 'Navigation',
        icon: <Settings className="w-4 h-4" />,
        shortcut: '⌘,',
        onSelect: () => setActiveTab('settings'),
      },
      {
        id: 'action-theme',
        title: 'Switch between light and dark',
        category: 'Actions',
        icon: <SunMoon className="w-4 h-4" />,
        onSelect: () => toggleTheme(),
      },
      {
        id: 'action-scan',
        title: 'Scan a drive',
        category: 'Actions',
        icon: <Play className="w-4 h-4" />,
        onSelect: () => openScanModal(),
      },
      {
        id: 'action-refresh',
        title: 'Refresh drives',
        category: 'Actions',
        icon: <RefreshCw className="w-4 h-4" />,
        shortcut: '⌘R',
        onSelect: () => {
          fetchDrives();
          fetchSystemInfo();
          fetchDbHealth();
        },
      },
    ],
    [setActiveTab, toggleTheme, openScanModal, fetchDrives, fetchSystemInfo, fetchDbHealth]
  );

  const filtered = useMemo(
    () =>
      commands.filter((cmd) => cmd.title.toLowerCase().includes(query.toLowerCase())),
    [commands, query]
  );

  const latestRef = useRef({ commandPaletteOpen, filtered, selectedIndex });
  latestRef.current = { commandPaletteOpen, filtered, selectedIndex };

  useEffect(() => {
    if (commandPaletteOpen) {
      setQuery('');
      setSelectedIndex(0);
      setTimeout(() => inputRef.current?.focus(), 50);
    }
  }, [commandPaletteOpen]);

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      const { commandPaletteOpen: isOpen, filtered: list, selectedIndex: selIdx } =
        latestRef.current;

      // Toggle Command Palette with Cmd+K or Ctrl+K
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setCommandPaletteOpen(!isOpen);
        return;
      }

      if (!isOpen) return;

      if (e.key === 'ArrowDown') {
        e.preventDefault();
        setSelectedIndex((prev) => (prev + 1) % (list.length || 1));
      } else if (e.key === 'ArrowUp') {
        e.preventDefault();
        setSelectedIndex((prev) => (prev - 1 + (list.length || 1)) % (list.length || 1));
      } else if (e.key === 'Enter') {
        e.preventDefault();
        if (list[selIdx]) {
          list[selIdx].onSelect();
          setCommandPaletteOpen(false);
        }
      } else if (e.key === 'Escape') {
        e.preventDefault();
        setCommandPaletteOpen(false);
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [setCommandPaletteOpen]);

  if (!commandPaletteOpen) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-start justify-center pt-28 p-4 bg-black/40 dark:bg-black/70 backdrop-blur-sm anim-fade"
      onClick={() => setCommandPaletteOpen(false)}
    >
      <div
        className="w-full max-w-xl bg-panel border border-border rounded-xl shadow-float overflow-hidden flex flex-col text-primary anim-pop"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Search Input Bar */}
        <div className="flex items-center px-4 py-3.5 border-b border-border">
          <Search className="w-4 h-4 text-muted mr-3 flex-shrink-0" />
          <input
            ref={inputRef}
            type="text"
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setSelectedIndex(0);
            }}
            placeholder="Where do you want to go?"
            className="w-full bg-transparent text-sm text-primary placeholder-muted focus:outline-none"
          />
          <span className="text-3xs font-mono text-muted px-1.5 py-0.5 rounded border border-border bg-panel">
            ESC
          </span>
        </div>

        {/* Results List */}
        <div className="max-h-80 overflow-y-auto p-2 space-y-1">
          {filtered.length > 0 ? (
            filtered.map((cmd, idx) => {
              const isSelected = idx === selectedIndex;
              return (
                <button
                  key={cmd.id}
                  onClick={() => {
                    cmd.onSelect();
                    setCommandPaletteOpen(false);
                  }}
                  onMouseEnter={() => setSelectedIndex(idx)}
                  className={`w-full flex items-center justify-between px-3 py-2 rounded text-xs transition-colors ${
                    isSelected ? 'bg-accent text-on-accent' : 'text-primary hover:bg-elevated'
                  }`}
                >
                  <div className="flex items-center gap-2.5">
                    <span className={isSelected ? 'text-on-accent' : 'text-secondary'}>
                      {cmd.icon}
                    </span>
                    <span className="font-medium">{cmd.title}</span>
                  </div>

                  {cmd.shortcut && (
                    <span
                      className={`text-3xs font-mono px-1.5 py-0.5 rounded ${
                        isSelected ? 'bg-on-accent/20 text-on-accent' : 'bg-elevated text-muted border border-border'
                      }`}
                    >
                      {cmd.shortcut}
                    </span>
                  )}
                </button>
              );
            })
          ) : (
            <div className="py-8 text-center text-xs text-muted">
              Nothing found for &ldquo;{query}&rdquo;
            </div>
          )}
        </div>

        {/* Footer info */}
        <div className="px-4 py-2.5 border-t border-border flex items-center justify-between text-2xs text-muted">
          <span>↑ ↓ to move</span>
          <span>Enter to open</span>
        </div>
      </div>
    </div>
  );
};
