import React from 'react';
import { ChevronsUpDown, RefreshCw, Search } from 'lucide-react';
import { useUIStore } from '../../stores/uiStore';
import { useDriveStore } from '../../stores/driveStore';
import { useScanStore } from '../../stores/scanStore';
import { formatNumber } from '../../utils/formatters';
import { hasOverlayTitleBar, isMobile, shortcut } from '../../utils/platform';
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
      className={`z-20 flex h-14 flex-shrink-0 items-center gap-1 border-b border-border bg-canvas pr-3 md:gap-3 md:pr-5 ${
        hasOverlayTitleBar && sidebarCollapsed ? 'pl-8' : 'pl-2 md:pl-6'
      }`}
    >
      {drives.length > 0 && (
        <label className="relative flex min-w-0 items-center">
          <select
            aria-label="Drive"
            value={selectedDrive?.id || ''}
            onChange={(e) => selectDrive(e.target.value)}
            className="w-full max-w-[220px] cursor-pointer appearance-none truncate rounded bg-transparent py-1.5 pl-2 pr-7 text-xs font-medium text-primary transition-colors hover:bg-elevated"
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
          className="anim-fade flex flex-shrink-0 items-center gap-2 rounded-full border border-border bg-panel px-3 py-1 text-2xs text-secondary transition-colors hover:border-border-light"
        >
          <span className={`h-1.5 w-1.5 rounded-full ${isPaused ? 'bg-warning' : 'live-dot bg-primary'}`} />
          <span className="tabular-nums">
            {isPaused ? 'Paused' : <span className="hidden md:inline">Scanning · </span>}
            {!isPaused && `${formatNumber(progress?.filesScanned ?? 0)} files`}
          </span>
        </button>
      )}

      <div data-tauri-drag-region className="flex-1 self-stretch" />

      <button
        onClick={() => setCommandPaletteOpen(true)}
        className="hidden h-8 w-56 items-center gap-2 rounded border border-border bg-panel px-3 text-2xs text-muted transition-colors hover:border-border-light md:flex"
      >
        <Search className="h-3.5 w-3.5" />
        <span className="flex-1 text-left">Search or jump to</span>
        {!isMobile && <kbd className="font-sans text-3xs">{shortcut('K')}</kbd>}
      </button>

      <div className="flex items-center gap-1 md:gap-0">
        <button
          onClick={() => setCommandPaletteOpen(true)}
          aria-label="Search"
          className="flex h-10 w-10 items-center justify-center rounded text-secondary active:bg-elevated md:hidden"
        >
          <Search className="h-[18px] w-[18px]" />
        </button>
        <button
          onClick={() => {
            fetchDrives();
            fetchSystemInfo();
            fetchDbHealth();
          }}
          disabled={isLoading}
          title={`Refresh drives (${shortcut('R')})`}
          aria-label="Refresh drives"
          className="hidden h-8 w-8 items-center justify-center rounded text-secondary transition hover:bg-elevated hover:text-primary active:scale-90 disabled:opacity-50 md:flex"
        >
          <RefreshCw className={`h-4 w-4 ${isLoading ? 'animate-spin' : ''}`} />
        </button>
        <ThemeToggle />
      </div>
    </header>
  );
};
