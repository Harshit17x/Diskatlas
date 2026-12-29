import React, { useState, useEffect, useRef, useMemo } from 'react';
import {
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
import { isMobile, shortcut as shortcutLabel } from '../../utils/platform';
import { useRefresh } from '../../utils/refresh';
import { resolvePreferredSessionId } from '../../utils/session';
import { safeInvoke } from '../../utils/tauri';
import { PathActions } from '../common/PathActions';
import { NAV_ITEMS } from './navigation';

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
      ...NAV_ITEMS.map(({ id, label, icon: Icon, shortcut }) => ({
        id: `nav-${id}`,
        title: label,
        category: 'Navigation' as const,
        icon: <Icon className="w-4 h-4" />,
        shortcut: isMobile ? undefined : shortcut,
        onSelect: () => setActiveTab(id),
      })),
      {
        id: 'action-theme',
        title: 'Switch between light and dark',
        category: 'Actions',
        icon: <SunMoon className="w-4 h-4" />,
        onSelect: () => toggleTheme(),
      },
      {
        id: 'action-scan',
        title: isMobile ? 'Scan storage' : 'Scan a drive',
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
        shortcut: isMobile ? undefined : shortcutLabel('R'),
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
  // A file can be deleted from its preview while the results are still open.
  const [changes, setChanges] = useState(0);
  useRefresh(() => setChanges((n) => n + 1));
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
  }, [canSearch, term, changes]);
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
      className="fixed inset-0 z-50 flex items-start justify-center p-3 pt-[calc(0.75rem+var(--safe-top))] md:p-4 md:pt-28 bg-black/40 dark:bg-black/70 backdrop-blur-sm anim-fade"
      onClick={() => setCommandPaletteOpen(false)}
    >
      <div
        role="dialog"
        aria-label="Search"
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
          <span className="hidden md:inline text-3xs font-mono text-muted px-1.5 py-0.5 rounded border border-border bg-panel">
            ESC
          </span>
        </div>

        {/* Results List */}
        <div className="max-h-[60vh] md:max-h-80 overflow-y-auto p-2 space-y-1">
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
                      className="flex min-w-0 flex-1 items-center gap-2.5 px-3 py-2.5 md:py-2 text-left text-xs"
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
        <div className="hidden md:flex px-4 py-2.5 border-t border-border items-center justify-between text-2xs text-muted">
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
