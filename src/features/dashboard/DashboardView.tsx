import React, { useEffect } from 'react';
import { useDriveStore } from '../../stores/driveStore';
import { useUIStore } from '../../stores/uiStore';
import { useScanStore } from '../../stores/scanStore';
import { useVisualizationStore } from '../../stores/visualizationStore';
import { DriveList } from '../drives/DriveList';
import { Card } from '../../components/common/Card';
import { Button } from '../../components/common/Button';
import { Badge } from '../../components/common/Badge';
import { formatBytes, formatNumber, formatElapsed } from '../../utils/formatters';
import {
  HardDrive,
  Database,
  Server,
  ArrowRight,
  PieChart,
  Terminal,
  Play,
  Pause,
  Square,
  FolderTree,
  Sparkles,
  Copy,
  ChevronRight,
  RefreshCw,
  FileText,
  Activity,
  Zap,
} from 'lucide-react';

export const DashboardView: React.FC = () => {
  const { drives, systemInfo, dbHealth, fetchDrives } = useDriveStore();
  const { setActiveTab, setRequestedCleanupTab } = useUIStore();
  const { isScanning, isPaused, progress, pauseScan, resumeScan, cancelScan, openScanModal } = useScanStore();
  const { analyticsData, fetchAnalytics, isLoadingAnalytics } = useVisualizationStore();

  const primaryDrive = drives[0];
  const totalCapacity = drives.reduce((acc, d) => acc + (d.totalBytes ?? 0), 0);
  const totalUsed = drives.reduce((acc, d) => acc + (d.usedBytes ?? 0), 0);
  const totalAvailable = drives.reduce((acc, d) => acc + (d.availableBytes ?? 0), 0);
  const overallPercent = totalCapacity > 0 ? (totalUsed / totalCapacity) * 100 : 0;

  useEffect(() => {
    if (drives.length === 0) {
      fetchDrives();
    }
    fetchAnalytics();
  }, [drives.length, fetchDrives, fetchAnalytics]);

  // Dynamic category breakdown: use real SQLite-indexed scan analytics if available,
  // otherwise calculate from live detected drive storage
  const CATEGORY_META: Record<string, { label: string; color: string }> = {
    documents: { label: 'Documents', color: '#f97316' },
    applications: { label: 'Applications', color: '#f59e0b' },
    developer: { label: 'Developer', color: '#3b82f6' },
    os: { label: 'OS & System', color: '#64748b' },
    videos: { label: 'Videos', color: '#ec4899' },
    images: { label: 'Images', color: '#06b6d4' },
    audio: { label: 'Audio', color: '#10b981' },
    temporary: { label: 'Temporary', color: '#ef4444' },
    archives: { label: 'Archives', color: '#eab308' },
    browsers: { label: 'Browsers', color: '#a855f7' },
    cloud: { label: 'Cloud Sync', color: '#38bdf8' },
    gaming: { label: 'Gaming', color: '#f43f5e' },
    backups: { label: 'Backups', color: '#14b8a6' },
    vm_emulators: { label: 'VMs', color: '#6366f1' },
    hidden: { label: 'Hidden', color: '#78716c' },
    unknown: { label: 'Other / Unknown', color: '#8b5cf6' },
  };

  const hasScannedData = Boolean(analyticsData?.categoryDistribution?.length);
  const rawSegments = hasScannedData
    ? analyticsData!.categoryDistribution
        .filter((c) => c.totalBytes > 0)
        .map((c) => {
          const meta = CATEGORY_META[c.category.toLowerCase()];
          const denom = totalCapacity > 0 ? totalCapacity : Math.max(analyticsData!.totalBytes, 1);
          return {
            name: meta?.label || c.category.replace(/_/g, ' '),
            bytes: c.totalBytes,
            percent: (c.totalBytes / denom) * 100,
            color: meta?.color || '#8b5cf6',
          };
        })
    : totalCapacity > 0
    ? [{ name: 'Used Storage', bytes: totalUsed, percent: overallPercent, color: '#3b82f6' }]
    : [];

  // macOS system volumes, snapshots and protected folders use space a scan cannot read.
  const unscannedBytes = totalUsed - rawSegments.reduce((sum, s) => sum + s.bytes, 0);
  if (hasScannedData && totalCapacity > 0 && unscannedBytes > totalCapacity * 0.001) {
    rawSegments.push({
      name: 'Not scanned',
      bytes: unscannedBytes,
      percent: (unscannedBytes / totalCapacity) * 100,
      color: '#94a3b8',
    });
  }

  const freePercent = totalCapacity > 0 && totalAvailable > 0 ? (totalAvailable / totalCapacity) * 100 : 0;
  const usedSegmentsTotal = rawSegments.reduce((sum, s) => sum + s.percent, 0);
  const maxUsedBudget = Math.max(0, 100 - freePercent);
  const segScale = usedSegmentsTotal > maxUsedBudget && usedSegmentsTotal > 0 ? maxUsedBudget / usedSegmentsTotal : 1;
  const categorySegments = rawSegments.map((s) => ({ ...s, barPercent: s.percent * segScale }));

  const handleQuickScan = () => {
    if (primaryDrive) {
      openScanModal(primaryDrive.mountPoint, primaryDrive.id);
    } else {
      openScanModal('/', 'DRIVE_PRIMARY');
    }
  };

  return (
    <div className="space-y-5">
      {/* Top Banner / Actions */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between pb-3 border-b border-border gap-3">
        <div>
          <h1 className="text-base font-semibold text-primary flex items-center gap-2">
            Storage Overview
            <Badge variant="accent" size="sm">
              Live Real-Time
            </Badge>
          </h1>
          <p className="text-xs text-secondary mt-0.5">
            Physical hardware partitions, storage utilization, and system diagnostics
          </p>
        </div>

        <div className="flex items-center gap-2">
          <Button
            variant="outline"
            size="sm"
            icon={<RefreshCw className={`w-3.5 h-3.5 ${isLoadingAnalytics ? 'animate-spin' : ''}`} />}
            onClick={() => {
              fetchDrives();
              fetchAnalytics();
            }}
          >
            Refresh
          </Button>
          <Button
            variant="outline"
            size="sm"
            icon={<Zap className="w-3.5 h-3.5 text-accent" />}
            onClick={() => {
              setRequestedCleanupTab('quick_sweep');
              setActiveTab('cleanup');
            }}
          >
            Quick Cache Sweep
          </Button>
          <Button
            variant="secondary"
            size="sm"
            icon={<PieChart className="w-3.5 h-3.5" />}
            onClick={() => setActiveTab('analysis')}
          >
            Analyze Categories
          </Button>
          <Button
            variant="primary"
            size="sm"
            icon={<Play className="w-3.5 h-3.5" />}
            onClick={handleQuickScan}
          >
            Scan Drive
          </Button>
        </div>
      </div>

      {/* ACTIVE SCAN IN-PROGRESS BANNER */}
      {isScanning && progress && (
        <Card padding="md" className="border-accent bg-accent/5 ring-1 ring-accent/30 space-y-3">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <span className={`w-2.5 h-2.5 rounded-full ${isPaused ? 'bg-warning' : 'bg-success animate-pulse'}`} />
              <span className="text-xs font-semibold text-primary">
                {isPaused ? 'Filesystem Scan Paused' : 'Filesystem Scan Active & Traversing...'}
              </span>
              <span className="text-[11px] font-mono text-muted">
                ({formatElapsed(progress.elapsedMillis)})
              </span>
            </div>
            <div className="flex items-center gap-2">
              {isPaused ? (
                <Button size="sm" variant="outline" icon={<Play className="w-3 h-3" />} onClick={resumeScan}>
                  Resume
                </Button>
              ) : (
                <Button size="sm" variant="outline" icon={<Pause className="w-3 h-3" />} onClick={pauseScan}>
                  Pause
                </Button>
              )}
              <Button size="sm" variant="danger" icon={<Square className="w-3 h-3" />} onClick={cancelScan}>
                Stop Scan
              </Button>
            </div>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs">
            <div className="p-2 rounded bg-panel border border-border">
              <span className="text-[10px] uppercase text-muted block">Files Scanned</span>
              <span className="font-mono font-bold text-primary text-sm mt-0.5 block">
                {formatNumber(progress.filesScanned)}
              </span>
            </div>
            <div className="p-2 rounded bg-panel border border-border">
              <span className="text-[10px] uppercase text-muted block">Directories</span>
              <span className="font-mono font-bold text-primary text-sm mt-0.5 block">
                {formatNumber(progress.dirsScanned)}
              </span>
            </div>
            <div className="p-2 rounded bg-panel border border-border">
              <span className="text-[10px] uppercase text-muted block">Scanned Size</span>
              <span className="font-mono font-bold text-accent text-sm mt-0.5 block">
                {formatBytes(progress.bytesScanned)}
              </span>
            </div>
            <div className="p-2 rounded bg-panel border border-border">
              <span className="text-[10px] uppercase text-muted block">Protected Skips</span>
              <span className="font-mono font-bold text-warning text-sm mt-0.5 block">
                {formatNumber(progress.errorCount)}
              </span>
            </div>
          </div>

          <div className="space-y-1.5 pt-1 border-t border-border/40">
            <div className="text-[11px] font-mono text-muted truncate flex items-center justify-between">
              <span>Directory: <span className="text-secondary">{progress.currentPath}</span></span>
              {progress.currentFile && (
                <span className="text-accent flex items-center gap-1 font-medium">
                  <span className="w-1.5 h-1.5 rounded-full bg-accent animate-ping" />
                  Tracking: {progress.currentFile.split(/[/\\]/).pop() || progress.currentFile}
                </span>
              )}
            </div>

            {progress.currentFile && (
              <div className="p-1.5 rounded bg-panel/80 border border-accent/20 flex items-center gap-2 text-xs font-mono">
                <FileText className="w-3.5 h-3.5 text-accent shrink-0 animate-pulse" />
                <span className="text-primary truncate font-medium flex-1">
                  {progress.currentFile}
                </span>
                <Badge variant="accent" size="sm">
                  Active File
                </Badge>
              </div>
            )}

            {progress.recentFiles && progress.recentFiles.length > 0 && (
              <div className="flex items-center gap-1.5 overflow-x-auto py-1 text-[10px] font-mono">
                <span className="text-muted shrink-0 flex items-center gap-1">
                  <Activity className="w-2.5 h-2.5 text-accent" /> Recent:
                </span>
                {progress.recentFiles.slice(-5).reverse().map((f, i) => (
                  <span key={i} className="px-1.5 py-0.5 rounded bg-panel border border-border/60 text-secondary truncate max-w-[140px]" title={f}>
                    {f.split('/').pop() || f}
                  </span>
                ))}
              </div>
            )}
          </div>
        </Card>
      )}

      {/* Overview Stat Metric Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
        <Card padding="md">
          <div className="flex items-center justify-between text-secondary">
            <span className="text-[11px] font-medium uppercase tracking-wider">Total Storage</span>
            <HardDrive className="w-3.5 h-3.5 text-accent" />
          </div>
          <div className="mt-2">
            <div className="text-xl font-bold font-mono text-primary">{formatBytes(totalCapacity)}</div>
            <p className="text-[11px] text-muted font-mono mt-0.5">{drives.length} volume(s) connected</p>
          </div>
        </Card>

        <Card padding="md">
          <div className="flex items-center justify-between text-secondary">
            <span className="text-[11px] font-medium uppercase tracking-wider">Used Space</span>
            <span className="w-2 h-2 rounded-full bg-accent"></span>
          </div>
          <div className="mt-2">
            <div className="text-xl font-bold font-mono text-primary">{formatBytes(totalUsed)}</div>
            <p className="text-[11px] text-accent font-mono mt-0.5">{overallPercent.toFixed(1)}% consumed</p>
          </div>
        </Card>

        <Card padding="md">
          <div className="flex items-center justify-between text-secondary">
            <span className="text-[11px] font-medium uppercase tracking-wider">Available Free</span>
            <span className="w-2 h-2 rounded-full bg-success"></span>
          </div>
          <div className="mt-2">
            <div className="text-xl font-bold font-mono text-primary">{formatBytes(totalAvailable)}</div>
            <p className="text-[11px] text-success font-mono mt-0.5">Unallocated storage</p>
          </div>
        </Card>

        <Card padding="md">
          <div className="flex items-center justify-between text-secondary">
            <span className="text-[11px] font-medium uppercase tracking-wider">Database Engine</span>
            <Database className="w-3.5 h-3.5 text-success" />
          </div>
          <div className="mt-2">
            <div className="text-xl font-bold font-mono text-primary">
              {dbHealth ? `v${dbHealth.migrationVersion}` : 'Syncing'}
            </div>
            <p className="text-[11px] text-muted font-mono mt-0.5">
              {dbHealth ? `${dbHealth.tablesCount} schema tables active` : 'Initializing WAL'}
            </p>
          </div>
        </Card>
      </div>

      {/* DYNAMIC STORAGE BREAKDOWN BAR (macOS System Settings Style) */}
      <Card padding="md" className="space-y-3">
        <div className="flex items-center justify-between">
          <div>
            <h2 className="text-xs font-semibold text-primary uppercase tracking-wider">
              Storage Allocation Breakdown
            </h2>
            <p className="text-[11px] text-muted mt-0.5">
              Visual consumption by file categories and operating system allocations
            </p>
          </div>
          <button
            onClick={() => setActiveTab('analysis')}
            className="text-xs text-accent hover:underline flex items-center gap-1 font-medium"
          >
            Detailed Treemap & Sunburst
            <ArrowRight className="w-3 h-3" />
          </button>
        </div>

        {/* Multi-segmented color bar */}
        <div className="w-full h-4 rounded-md overflow-hidden flex bg-elevated border border-border">
          {categorySegments.map((seg) => (
            <div
              key={seg.name}
              style={{ width: `${seg.barPercent}%`, backgroundColor: seg.color }}
              title={`${seg.name}: ${formatBytes(seg.bytes)} (${seg.percent.toFixed(1)}%)`}
              className="h-full min-w-[2px] transition-all duration-300 hover:brightness-110 cursor-pointer"
              onClick={() => setActiveTab('analysis')}
            />
          ))}
          {/* Available Free Segment */}
          {totalCapacity > 0 && totalAvailable > 0 && (
            <div
              style={{ width: `${freePercent}%` }}
              title={`Free Space: ${formatBytes(totalAvailable)}`}
              className="h-full bg-emerald-500/30 hover:bg-emerald-500/40 transition-colors"
            />
          )}
        </div>

        {/* Category Legend Pills */}
        <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-6 gap-2 pt-1">
          {categorySegments.map((seg) => (
            <div
              key={seg.name}
              onClick={() => setActiveTab('analysis')}
              className="p-2.5 rounded-lg bg-panel border border-border hover:border-accent/40 hover:shadow-sm cursor-pointer transition-all"
            >
              <div className="flex items-center gap-1.5 text-secondary text-xs truncate">
                <span className="w-2.5 h-2.5 rounded-full flex-shrink-0" style={{ backgroundColor: seg.color }} />
                <span className="truncate font-medium">{seg.name}</span>
              </div>
              <div className="font-mono text-sm font-bold text-primary mt-1">
                {formatBytes(seg.bytes)}
              </div>
              <div className="text-[10px] text-muted font-mono mt-0.5">
                {seg.percent.toFixed(1)}% of drive
              </div>
            </div>
          ))}
        </div>

        {!hasScannedData && (
          <div className="flex flex-col sm:flex-row items-center justify-between p-3 bg-accent/5 border border-accent/20 rounded-lg gap-2 text-xs">
            <span className="text-secondary">
              Scan your storage to discover exact category breakdowns across Documents, Developer, System Data, and Applications.
            </span>
            <Button size="sm" variant="primary" icon={<Play className="w-3 h-3" />} onClick={handleQuickScan}>
              Scan Now
            </Button>
          </div>
        )}
      </Card>

      {/* Discovered Storage Drives */}
      <section className="space-y-3">
        <div className="flex items-center justify-between">
          <h2 className="text-xs font-semibold text-primary uppercase tracking-wider">
            Connected Storage Volumes
          </h2>
        </div>
        <DriveList />
      </section>

      {/* TOP STORAGE CONSUMERS (SPACE HOGS) */}
      {analyticsData?.largestDirectories && analyticsData.largestDirectories.length > 0 && (
        <Card padding="md" className="space-y-3">
          <div className="flex items-center justify-between">
            <h3 className="text-xs font-semibold text-primary uppercase tracking-wider flex items-center gap-2">
              <FolderTree className="w-3.5 h-3.5 text-accent" />
              Largest Storage Directories
            </h3>
            <button
              onClick={() => setActiveTab('explorer')}
              className="text-xs text-accent hover:underline flex items-center gap-1"
            >
              Browse in Drive Explorer
              <ChevronRight className="w-3 h-3" />
            </button>
          </div>

          <div className="divide-y divide-border border border-border rounded overflow-hidden">
            {analyticsData.largestDirectories.slice(0, 5).map((dir, idx) => (
              <div key={idx} className="p-2.5 bg-panel hover:bg-elevated flex items-center justify-between text-xs transition-colors">
                <div className="flex items-center gap-2 min-w-0 pr-2">
                  <span className="font-mono text-[11px] text-muted w-4 flex-shrink-0">#{idx + 1}</span>
                  <span className="font-mono text-primary truncate" title={dir.path}>
                    {dir.path}
                  </span>
                </div>
                <div className="flex items-center gap-3 flex-shrink-0">
                  <span className="text-muted text-[11px]">{formatNumber(dir.fileCount)} files</span>
                  <span className="font-mono font-semibold text-primary">{formatBytes(dir.totalBytes)}</span>
                </div>
              </div>
            ))}
          </div>
        </Card>
      )}

      {/* Hardware Specifications & Security Guarantees */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
        {/* Host Diagnostics */}
        <Card padding="md" className="space-y-3">
          <div className="flex items-center gap-2 pb-2 border-b border-border">
            <Server className="w-4 h-4 text-accent" />
            <h3 className="text-xs font-semibold text-primary">Host Environment & Diagnostics</h3>
          </div>

          {systemInfo ? (
            <div className="grid grid-cols-2 gap-2 text-xs font-mono">
              <div className="p-2.5 rounded bg-elevated border border-border">
                <span className="text-muted block text-[10px] uppercase font-sans">Operating System</span>
                <span className="text-primary font-medium mt-0.5 block truncate">
                  {systemInfo.osName} {systemInfo.osVersion}
                </span>
              </div>
              <div className="p-2.5 rounded bg-elevated border border-border">
                <span className="text-muted block text-[10px] uppercase font-sans">CPU Architecture</span>
                <span className="text-primary font-medium mt-0.5 block">
                  {systemInfo.arch} ({systemInfo.cpuCount} Cores)
                </span>
              </div>
              <div className="p-2.5 rounded bg-elevated border border-border">
                <span className="text-muted block text-[10px] uppercase font-sans">Host Identifier</span>
                <span className="text-primary font-medium mt-0.5 block truncate">
                  {systemInfo.hostName}
                </span>
              </div>
              <div className="p-2.5 rounded bg-elevated border border-border">
                <span className="text-muted block text-[10px] uppercase font-sans">System Memory</span>
                <span className="text-primary font-medium mt-0.5 block">
                  {formatBytes(systemInfo.totalMemoryBytes)} RAM
                </span>
              </div>
            </div>
          ) : (
            <div className="py-4 text-center text-xs text-muted">Querying host specifications...</div>
          )}
        </Card>

        {/* Intelligence Quick Jump */}
        <Card padding="md" className="space-y-3">
          <div className="flex items-center gap-2 pb-2 border-b border-border">
            <Sparkles className="w-4 h-4 text-success" />
            <h3 className="text-xs font-semibold text-primary">Storage Intelligence Modules</h3>
          </div>

          <div className="grid grid-cols-2 gap-2">
            <button
              onClick={() => setActiveTab('developer')}
              className="p-3 text-left rounded bg-elevated border border-border hover:border-border-light transition-colors group"
            >
              <Terminal className="w-4 h-4 text-accent mb-1 group-hover:translate-x-0.5 transition-transform" />
              <div className="text-xs font-semibold text-primary">Developer Storage</div>
              <p className="text-[11px] text-muted mt-0.5">node_modules, target, Docker caches</p>
            </button>

            <button
              onClick={() => setActiveTab('duplicates')}
              className="p-3 text-left rounded bg-elevated border border-border hover:border-border-light transition-colors group"
            >
              <Copy className="w-4 h-4 text-warning mb-1 group-hover:translate-x-0.5 transition-transform" />
              <div className="text-xs font-semibold text-primary">Duplicate Finder</div>
              <p className="text-[11px] text-muted mt-0.5">Identify redundant multi-gigabyte files</p>
            </button>
          </div>
        </Card>
      </div>
    </div>
  );
};
