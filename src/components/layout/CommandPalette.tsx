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
  Download,
  File,
  Folder,
} from 'lucide-react';
import { useUIStore } from '../../stores/uiStore';
import { useDriveStore } from '../../stores/driveStore';
import { useScanStore } from '../../stores/scanStore';
import type { SearchHit } from '../../types/bindings';
import { formatBytes } from '../../utils/formatters';
import { FILE_MANAGER, exportScan, openInExplorer, revealPath } from '../../utils/paths';
import { resolvePreferredSessionId } from '../../utils/session';
import { safeInvoke } from '../../utils/tauri';
import { PathActions } from '../common/PathActions';

const SEARCH_DELAY_MS = 250;
const MIN_SEARCH_LENGTH = 2;

interface CommandItem {
  id: string;
  title: string;
  category: 'Navigation' | 'Actions' | 'Files';
  icon: React.ReactNode;
  shortcut?: string;
  hit?: SearchHit;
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
        id: 'action-export-csv',
        title: 'Export the last scan as CSV',
        category: 'Actions',
        icon: <Download className="w-4 h-4" />,
        onSelect: () => void exportScan('csv'),
      },
      {
        id: 'action-export-json',
        title: 'Export the last scan as JSON',
        category: 'Actions',
        icon: <Download className="w-4 h-4" />,
        onSelect: () => void exportScan('json'),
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

  // Files and folders in the last scan. Waits for a pause in typing and drops late answers.
  const term = query.trim();
  const canSearch = commandPaletteOpen && term.length >= MIN_SEARCH_LENGTH;
  const [found, setFound] = useState<{ term: string; hits: SearchHit[] } | null>(null);
  useEffect(() => {
    if (!canSearch) return setFound(null);
    let current = true;
    const timer = setTimeout(async () => {
      const res = await safeInvoke<SearchHit[]>('search_scan', {
        query: term,
        sessionId: resolvePreferredSessionId() ?? null,
        limit: 30,
      });
      if (current) setFound({ term, hits: res.ok ? res.data : [] });
    }, SEARCH_DELAY_MS);
    return () => {
      current = false;
      clearTimeout(timer);
    };
  }, [canSearch, term]);
  const isSearching = canSearch && found?.term !== term;

  const filtered = useMemo<CommandItem[]>(
    () => [
      ...commands.filter((cmd) => cmd.title.toLowerCase().includes(term.toLowerCase())),
      ...(canSearch && found ? found.hits : []).map((hit) => ({
        id: `${hit.isDirectory ? 'folder' : 'file'}:${hit.path}`,
        title: hit.name,
        category: 'Files' as const,
        icon: hit.isDirectory ? <Folder className="w-4 h-4" /> : <File className="w-4 h-4" />,
        hit,
        onSelect: () => (hit.isDirectory ? openInExplorer(hit.path) : void revealPath(hit.path)),
      })),
    ],
    [commands, term, canSearch, found]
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
            placeholder="Search files, folders and screens"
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
              const startsFiles = cmd.hit && !filtered[idx - 1]?.hit;
              return (
                <React.Fragment key={cmd.id}>
                  {startsFiles && <h3 className="px-3 pb-1 pt-3 text-3xs text-muted">In your last scan</h3>}
                  <div
                    ref={isSelected ? (el) => el?.scrollIntoView({ block: 'nearest' }) : undefined}
                    onMouseMove={() => setSelectedIndex(idx)}
                    className={`flex items-center rounded transition-colors ${isSelected ? 'bg-elevated' : ''}`}
                  >
                    <button
                      onClick={() => {
                        cmd.onSelect();
                        setCommandPaletteOpen(false);
                      }}
                      className="flex min-w-0 flex-1 items-center gap-2.5 px-3 py-2 text-left text-xs"
                    >
                      <span className="flex-shrink-0 text-secondary">{cmd.icon}</span>
                      <span className="min-w-0 flex-1">
                        <span className="block truncate font-medium">{cmd.title}</span>
                        {cmd.hit && <span className="block truncate text-3xs text-muted">{cmd.hit.path}</span>}
                      </span>
                      {cmd.hit && (
                        <span className="flex-shrink-0 tabular-nums text-secondary">{formatBytes(cmd.hit.sizeBytes, 1)}</span>
                      )}
                      {cmd.shortcut && (
                        <span className="rounded border border-border bg-elevated px-1.5 py-0.5 font-mono text-3xs text-muted">
                          {cmd.shortcut}
                        </span>
                      )}
                    </button>
                    {cmd.hit && <PathActions path={cmd.hit.path} className="pr-2" />}
                  </div>
                </React.Fragment>
              );
            })
          ) : (
            <div className="py-8 text-center text-xs text-muted">
              {isSearching ? 'Searching your last scan' : <>Nothing found for &ldquo;{term}&rdquo;</>}
            </div>
          )}
        </div>

        {/* Footer info */}
        <div className="px-4 py-2.5 border-t border-border flex items-center justify-between text-2xs text-muted">
          <span>{isSearching && filtered.length > 0 ? 'Searching your last scan' : '↑ ↓ to move'}</span>
          <span>
            {filtered[selectedIndex]?.hit && !filtered[selectedIndex].hit.isDirectory
              ? `Enter to show in ${FILE_MANAGER}`
              : 'Enter to open'}
          </span>
        </div>
      </div>
    </div>
  );
};
