import React from 'react';
import { ChevronsUpDown, RefreshCw, Search } from 'lucide-react';
import { useUIStore } from '../../stores/uiStore';
import { useDriveStore } from '../../stores/driveStore';
import { useScanStore } from '../../stores/scanStore';
import { formatNumber } from '../../utils/formatters';
import { hasOverlayTitleBar } from '../../utils/platform';
import { ThemeToggle } from '../common/ThemeSwitch';

export const Header: React.FC = () => {
  const { setCommandPaletteOpen, sidebarCollapsed } = useUIStore();
  const { drives, selectedDriveId, selectDrive, fetchDrives, fetchSystemInfo, fetchDbHealth, isLoading } =
    useDriveStore();
  const { isScanning, isPaused, progress, openScanModal } = useScanStore();
  const selectedDrive = drives.find((d) => d.id === selectedDriveId) || drives[0];

  return (
    <header
      data-tauri-drag-region
      className={`z-20 flex h-14 flex-shrink-0 items-center gap-3 border-b border-border bg-canvas pr-5 ${
        hasOverlayTitleBar && sidebarCollapsed ? 'pl-8' : 'pl-6'
      }`}
    >
      {drives.length > 0 && (
        <label className="relative flex items-center">
          <select
            aria-label="Drive"
            value={selectedDrive?.id || ''}
            onChange={(e) => selectDrive(e.target.value)}
            className="max-w-[220px] cursor-pointer appearance-none truncate rounded bg-transparent py-1.5 pl-2 pr-7 text-xs font-medium text-primary transition-colors hover:bg-elevated"
          >
            {drives.map((d) => (
              <option key={d.id} value={d.id}>
                {d.name}
              </option>
            ))}
          </select>
          <ChevronsUpDown className="pointer-events-none absolute right-2 h-3.5 w-3.5 text-muted" />
        </label>
      )}

      {isScanning && (
        <button
          onClick={() => openScanModal()}
          className="anim-fade flex items-center gap-2 rounded-full border border-border bg-panel px-3 py-1 text-2xs text-secondary transition-colors hover:border-border-light"
        >
          <span className={`h-1.5 w-1.5 rounded-full ${isPaused ? 'bg-warning' : 'live-dot bg-primary'}`} />
          <span className="tabular-nums">
            {isPaused ? 'Scan paused' : `Scanning · ${formatNumber(progress?.filesScanned ?? 0)} files`}
          </span>
        </button>
      )}

      <div data-tauri-drag-region className="flex-1 self-stretch" />

      <button
        onClick={() => setCommandPaletteOpen(true)}
        className="flex h-8 w-56 items-center gap-2 rounded border border-border bg-panel px-3 text-2xs text-muted transition-colors hover:border-border-light"
      >
        <Search className="h-3.5 w-3.5" />
        <span className="flex-1 text-left">Search or jump to</span>
        <kbd className="font-sans text-3xs">⌘K</kbd>
      </button>

      <div className="flex items-center">
        <button
          onClick={() => {
            fetchDrives();
            fetchSystemInfo();
            fetchDbHealth();
          }}
          disabled={isLoading}
          title="Refresh drives (⌘R)"
          aria-label="Refresh drives"
          className="flex h-8 w-8 items-center justify-center rounded text-secondary transition hover:bg-elevated hover:text-primary active:scale-90 disabled:opacity-50"
        >
          <RefreshCw className={`h-4 w-4 ${isLoading ? 'animate-spin' : ''}`} />
        </button>
        <ThemeToggle />
      </div>
    </header>
  );
};
