import React, { useState } from 'react';
import { DEVICE, isMobile, isWindows, shortcut } from '../../utils/platform';
import { PageHeader } from '../../components/common/PageHeader';
import { ThemePicker } from '../../components/common/ThemeSwitch';
import { DiskAccessSetting } from '../../components/common/DiskAccess';
import { Card } from '../../components/common/Card';
import { Button } from '../../components/common/Button';
import { Tabs } from '../../components/common/Tabs';
import { useDriveStore } from '../../stores/driveStore';
import { useScanStore } from '../../stores/scanStore';
import { safeInvoke } from '../../utils/tauri';
import { formatBytes } from '../../utils/formatters';
import type { DatabaseIntegrityReport, DatabaseMaintenanceReport } from '../../types/bindings';
import {
  Database,
  Cpu,
  Keyboard,
  FolderMinus,
  CheckCircle2,
  AlertTriangle,
} from 'lucide-react';

export const SettingsView: React.FC = () => {
  const [activeTab, setActiveTab] = useState('general');
  const { dbHealth, systemInfo, fetchDbHealth } = useDriveStore();
  const exclusions = useScanStore((state) => state.exclusions);
  const setExclusions = useScanStore((state) => state.setExclusions);

  const [newExclusion, setNewExclusion] = useState('');
  const [dbBusy, setDbBusy] = useState(false);
  const [dbStatusBanner, setDbStatusBanner] = useState<{
    ok: boolean;
    title: string;
    detail: string;
  } | null>(null);

  const handleAddExclusion = (e: React.FormEvent) => {
    e.preventDefault();
    if (newExclusion.trim() && !exclusions.includes(newExclusion.trim())) {
      setExclusions([...exclusions, newExclusion.trim()]);
      setNewExclusion('');
    }
  };

  const handleRemoveExclusion = (path: string) => {
    setExclusions(exclusions.filter((p) => p !== path));
  };

  const handleVerifyIntegrity = async () => {
    setDbBusy(true);
    const res = await safeInvoke<DatabaseIntegrityReport>('verify_database_integrity');
    setDbBusy(false);
    if (res.ok) {
      await fetchDbHealth();
      setDbStatusBanner({
        ok: res.data.ok,
        title: res.data.ok ? 'Integrity Check Passed' : 'Integrity Warnings Detected',
        detail: `${res.data.details.join(', ')} — DB ${formatBytes(res.data.dbSizeBytes)}, WAL ${formatBytes(res.data.walSizeBytes)}`,
      });
    } else {
      setDbStatusBanner({
        ok: false,
        title: 'Problem found in the database',
        detail: res.error.message,
      });
    }
  };

  const handleVacuumDatabase = async () => {
    setDbBusy(true);
    const res = await safeInvoke<DatabaseMaintenanceReport>('vacuum_database');
    setDbBusy(false);
    if (res.ok) {
      await fetchDbHealth();
      setDbStatusBanner({
        ok: res.data.ok,
        title: 'Database compacted',
        detail: `${res.data.message} (${formatBytes(res.data.previousBytes)} -> ${formatBytes(res.data.currentBytes)})`,
      });
    } else {
      setDbStatusBanner({
        ok: false,
        title: 'Could not compact the database',
        detail: res.error.message,
      });
    }
  };

  return (
    <div className="space-y-4 max-w-4xl">
      <PageHeader title="Settings" />

      <Tabs
        tabs={[
          { id: 'general', label: 'General' },
          { id: 'database', label: 'Database' },
          ...(isMobile ? [] : [{ id: 'shortcuts', label: 'Shortcuts' }]),
          { id: 'about', label: 'About' },
        ]}
        activeTab={activeTab}
        onChange={setActiveTab}
      />

      {activeTab === 'general' && (
        <div className="space-y-4">
          <Card padding="md" className="flex flex-wrap items-center justify-between gap-4">
            <div>
              <h2 className="text-xs font-semibold text-primary">Appearance</h2>
              <p className="mt-0.5 text-2xs text-secondary">System follows your {DEVICE}&apos;s setting.</p>
            </div>
            <ThemePicker />
          </Card>

          <DiskAccessSetting />

          {/* Exclusion Rules */}
          <Card padding="md" className="space-y-3">
            <div className="flex items-center gap-2 pb-2 border-b border-border">
              <FolderMinus className="w-4 h-4 text-warning" />
              <h2 className="text-xs font-semibold text-primary">Folders to skip</h2>
            </div>
            <p className="text-xs text-secondary">
              The scanner leaves these out.
            </p>

            <form onSubmit={handleAddExclusion} className="flex gap-2">
              <input
                type="text"
                value={newExclusion}
                onChange={(e) => setNewExclusion(e.target.value)}
                placeholder={isMobile
                  ? 'e.g. .thumbnails or DCIM/Private'
                  : `e.g. node_modules or ${isWindows ? 'C:\\Users\\you\\Private' : '/Users/you/Private'}`}
                className="min-w-0 flex-1 bg-elevated border border-border rounded px-3 py-1.5 text-xs text-primary placeholder-muted focus:outline-none focus:border-accent"
              />
              <Button type="submit" variant="primary" size="sm">
                Add
              </Button>
            </form>

            <div className="space-y-1.5 pt-2">
              {exclusions.length === 0 ? (
                <div className="px-3 py-2 text-xs text-muted border border-dashed border-border rounded">
                  Nothing is skipped.
                </div>
              ) : (
                exclusions.map((dir) => (
                  <div
                    key={dir}
                    className="flex items-center justify-between px-3 py-2 bg-elevated border border-border rounded text-xs tabular-nums"
                  >
                    <span className="text-primary truncate">{dir}</span>
                    <button
                      onClick={() => handleRemoveExclusion(dir)}
                      className="text-muted hover:text-danger text-xs font-sans ml-2"
                    >
                      Remove
                    </button>
                  </div>
                ))
              )}
            </div>
          </Card>

          {/* Engine Parameters */}
          <Card padding="md" className="space-y-3">
            <div className="flex items-center gap-2 pb-2 border-b border-border">
              <Cpu className="w-4 h-4 text-accent" />
              <h2 className="text-xs font-semibold text-primary">Scanner</h2>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
              <div className="p-3 bg-elevated border border-border rounded space-y-1">
                <span className="font-semibold text-primary block">Threads</span>
                <p className="text-secondary text-2xs">
                  Uses 4 to 8 worker threads, based on this machine&apos;s {systemInfo?.cpuCount || 'available'} cores.
                </p>
              </div>

              <div className="p-3 bg-elevated border border-border rounded space-y-1">
                <span className="font-semibold text-primary block">Links</span>
                <p className="text-secondary text-2xs">
                  Links to other folders are never followed, so nothing is counted twice.
                </p>
              </div>
            </div>
          </Card>
        </div>
      )}

      {activeTab === 'database' && (
        <Card padding="md" className="space-y-4">
          <div className="flex items-center gap-2 pb-2 border-b border-border">
            <Database className="w-4 h-4 text-success" />
            <h2 className="text-xs font-semibold text-primary">Scan database</h2>
          </div>

          <div className="space-y-2 text-xs tabular-nums">
            <div className="p-3 bg-elevated border border-border rounded flex flex-col gap-1">
              <span className="text-muted text-3xs font-sans">Location</span>
              <span className="text-primary break-all">{dbHealth?.dbPath || 'Detecting...'}</span>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
              <div className="p-2.5 bg-elevated border border-border rounded">
                <span className="text-muted text-3xs font-sans block">Version</span>
                <span className="text-primary font-semibold text-sm">v{dbHealth?.migrationVersion || 1}</span>
              </div>
              <div className="p-2.5 bg-elevated border border-border rounded">
                <span className="text-muted text-3xs font-sans block">Mode</span>
                <span className="text-success font-semibold text-sm">Write-ahead log</span>
              </div>
              <div className="p-2.5 bg-elevated border border-border rounded">
                <span className="text-muted text-3xs font-sans block">Size</span>
                <span className="text-primary font-semibold text-sm">
                  {dbHealth?.dbSizeBytes != null ? formatBytes(dbHealth.dbSizeBytes) : '—'}
                </span>
              </div>
              <div className="p-2.5 bg-elevated border border-border rounded">
                <span className="text-muted text-3xs font-sans block">Log size</span>
                <span className="text-secondary font-semibold text-sm">
                  {dbHealth?.walSizeBytes != null ? formatBytes(dbHealth.walSizeBytes) : '—'}
                </span>
              </div>
            </div>
          </div>

          {dbStatusBanner && (
            <div
              className={`p-3 rounded border text-xs flex items-start gap-2 ${
                dbStatusBanner.ok
                  ? 'bg-success/10 border-success/30 text-success'
                  : 'bg-danger/10 border-danger/30 text-danger'
              }`}
            >
              {dbStatusBanner.ok ? (
                <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
              ) : (
                <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
              )}
              <div>
                <div className="font-semibold">{dbStatusBanner.title}</div>
                <div className="text-2xs opacity-90 tabular-nums mt-0.5">{dbStatusBanner.detail}</div>
              </div>
            </div>
          )}

          <div className="pt-2 flex flex-wrap items-center gap-2">
            <Button
              variant="secondary"
              size="sm"
              loading={dbBusy}
              onClick={handleVerifyIntegrity}
            >
              Check for problems
            </Button>
            <Button
              variant="secondary"
              size="sm"
              loading={dbBusy}
              onClick={handleVacuumDatabase}
            >
              Compact
            </Button>
          </div>
          <p className="text-2xs text-secondary">
            Files of 1 MB and up are indexed individually; smaller ones are counted per folder. The latest scan of each drive keeps this detail; older scans keep their totals.
          </p>
        </Card>
      )}

      {activeTab === 'shortcuts' && (
        <Card padding="md" className="space-y-3">
          <div className="flex items-center gap-2 pb-2 border-b border-border">
            <Keyboard className="w-4 h-4 text-accent" />
            <h2 className="text-xs font-semibold text-primary">Keyboard shortcuts</h2>
          </div>

          <div className="divide-y divide-border text-xs">
            <div className="py-2.5 flex items-center justify-between">
              <span className="text-secondary">Search</span>
              <kbd className="px-2 py-0.5 tabular-nums text-2xs rounded bg-elevated border border-border text-primary">
                {shortcut('K')}
              </kbd>
            </div>
            <div className="py-2.5 flex items-center justify-between">
              <span className="text-secondary">Close a dialog</span>
              <kbd className="px-2 py-0.5 tabular-nums text-2xs rounded bg-elevated border border-border text-primary">
                Escape
              </kbd>
            </div>
            <div className="py-2.5 flex items-center justify-between">
              <span className="text-secondary">Dashboard</span>
              <kbd className="px-2 py-0.5 tabular-nums text-2xs rounded bg-elevated border border-border text-primary">
                {shortcut('1')}
              </kbd>
            </div>
            <div className="py-2.5 flex items-center justify-between">
              <span className="text-secondary">Drive Explorer</span>
              <kbd className="px-2 py-0.5 tabular-nums text-2xs rounded bg-elevated border border-border text-primary">
                {shortcut('2')}
              </kbd>
            </div>
            <div className="py-2.5 flex items-center justify-between">
              <span className="text-secondary">Refresh drives</span>
              <kbd className="px-2 py-0.5 tabular-nums text-2xs rounded bg-elevated border border-border text-primary">
                {shortcut('R')}
              </kbd>
            </div>
          </div>
        </Card>
      )}

      {activeTab === 'about' && (
        <Card padding="md">
          <h2 className="text-sm font-semibold tracking-tight">DiskAtlas {systemInfo?.appVersion}</h2>
          <p className="mt-1 text-2xs text-secondary">
            Free and open source under the MIT licence. Your file names and sizes never leave this {DEVICE}.
          </p>
          {systemInfo && (
            <dl className="mt-4 divide-y divide-border border-t border-border text-xs">
              {[
                ...(isMobile ? [] : [['Computer', systemInfo.hostName]]),
                ['System', `${systemInfo.osName} ${systemInfo.osVersion}`],
                ['Processor', `${systemInfo.arch}, ${systemInfo.cpuCount} cores`],
                ['Memory', formatBytes(systemInfo.totalMemoryBytes, 0)],
              ].map(([label, value]) => (
                <div key={label} className="flex justify-between py-2.5">
                  <dt className="text-secondary">{label}</dt>
                  <dd>{value}</dd>
                </div>
              ))}
            </dl>
          )}
        </Card>
      )}
    </div>
  );
};
