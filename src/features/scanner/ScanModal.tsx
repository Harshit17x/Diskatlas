import React, { useState, useEffect } from 'react';
import {
  FolderSearch,
  HardDrive,
  Play,
  Pause,
  Square,
  AlertTriangle,
  CheckCircle2,
  Clock,
  Files,
  FolderTree,
  Database,
  RefreshCw,
  Sliders,
  FileText,
  Activity,
} from 'lucide-react';
import { Modal } from '../../components/common/Modal';
import { Button } from '../../components/common/Button';
import { DiskAccessBanner, useDiskAccess } from '../../components/common/DiskAccess';
import { AddFolderButton } from '../../components/common/FolderAccess';
import { PermissionHint } from '../../components/common/PermissionHint';
import { Badge } from '../../components/common/Badge';
import { useScanStore } from '../../stores/scanStore';
import { useDriveStore } from '../../stores/driveStore';
import { useUIStore } from '../../stores/uiStore';
import { formatBytes, formatNumber } from '../../utils/formatters';
import { DEVICE, isAndroid, isIOS, isMac, isMobile, isWindows } from '../../utils/platform';

const DEFAULT_COMMON_EXCLUSIONS = isAndroid
  ? ['.thumbnails', 'Android/media']
  : isMobile
  ? []
  : ['node_modules', '.git', ...(isWindows ? ['AppData/Local/Temp', 'Windows'] : ['.Trash'])];

export const ScanModal: React.FC = () => {
  const {
    isModalOpen,
    closeScanModal,
    targetDriveId,
    targetPath,
    setTargetPath,
    setTargetDriveId,
    exclusions,
    setExclusions,
    startScan,
    pauseScan,
    resumeScan,
    cancelScan,
    resetScan,
    isScanning,
    isPaused,
    progress,
    summary,
    error,
    fetchScanFiles,
  } = useScanStore();

  const { drives } = useDriveStore();
  const access = useDiskAccess();

  const [customExclusion, setCustomExclusion] = useState('');
  const [showAdvanced, setShowAdvanced] = useState(false);

  // Sync initial drive selection when modal opens
  useEffect(() => {
    if (isModalOpen && drives.length > 0) {
      const matchedDrive = drives.find((d) => d.id === targetDriveId);
      if (!matchedDrive) {
        setTargetDriveId(drives[0].id);
        if (!targetPath || targetPath === '/') {
          setTargetPath(drives[0].mountPoint);
        }
      } else if (!targetPath) {
        setTargetPath(matchedDrive.mountPoint);
      }
    }
  }, [isModalOpen, targetDriveId, drives, setTargetDriveId, targetPath, setTargetPath]);

  const handleDriveChange = (e: React.ChangeEvent<HTMLSelectElement>) => {
    const selectedId = e.target.value;
    setTargetDriveId(selectedId);
    const drive = drives.find((d) => d.id === selectedId);
    if (drive) {
      setTargetPath(drive.mountPoint);
    }
  };

  const toggleExclusion = (item: string) => {
    if (exclusions.includes(item)) {
      setExclusions(exclusions.filter((e) => e !== item));
    } else {
      setExclusions([...exclusions, item]);
    }
  };

  const addCustomExclusion = () => {
    const trimmed = customExclusion.trim();
    if (trimmed && !exclusions.includes(trimmed)) {
      setExclusions([...exclusions, trimmed]);
      setCustomExclusion('');
    }
  };

  const handleStart = async () => {
    await startScan();
  };

  const handleFinishView = () => {
    if (summary) {
      fetchScanFiles(summary.sessionId, 1, 50, undefined, 'size', true);
    }
    useUIStore.getState().setRequestedExplorerView('table');
    useUIStore.getState().setActiveTab('explorer');
    closeScanModal();
  };

  const handleNewScan = () => {
    resetScan();
  };

  const formatElapsed = (millis: number) => {
    const seconds = millis / 1000;
    if (seconds < 60) {
      return `${seconds.toFixed(1)}s`;
    }
    const mins = Math.floor(seconds / 60);
    const remainingSecs = (seconds % 60).toFixed(0);
    return `${mins}m ${remainingSecs}s`;
  };

  const targetDrive = drives.find((d) => d.id === targetDriveId);
  const root = targetDrive?.mountPoint ?? '';
  const quickPicks = isAndroid
    ? [
        { label: 'Everything', path: root },
        { label: 'Downloads', path: `${root}/Download` },
        { label: 'Camera', path: `${root}/DCIM` },
      ]
    : [
        // The home folder is on the system drive, so it says nothing about any other drive.
        ...(targetDrive?.isSystem ? [{ label: 'Home (recommended)', path: '~' }] : []),
        { label: isMobile ? 'Everything' : 'Whole drive', path: root || '/' },
        ...(targetDrive?.isSystem ? [{ label: 'Downloads', path: '~/Downloads' }] : []),
      ];

  const isCompleted = summary !== null;
  const isAddingUp =
    !progress?.currentFile && /^(Rolling up|Finalizing|Profiling|Generating)/.test(progress?.currentPath ?? '');

  return (
    <Modal
      isOpen={isModalOpen}
      onClose={closeScanModal}
      title={
        isScanning
          ? 'Scanning'
          : isCompleted
          ? 'Scan complete'
          : isMobile
          ? 'Scan storage'
          : 'Scan a drive'
      }
      description={
        isScanning
          ? 'Reading names and sizes. Your files are not opened or changed.'
          : isCompleted
          ? 'Your results are ready.'
          : 'Reads names and sizes only. Nothing is changed.'
      }
      maxWidth="lg"
      footer={
        <div className="flex flex-wrap items-center justify-between gap-3 w-full">
          <div>
            {isScanning && (
              <span className="text-2xs text-muted flex items-center gap-1.5">
                <span className="w-2 h-2 rounded-full bg-accent animate-ping" />
                You can close this and keep working
              </span>
            )}
          </div>
          <div className="ml-auto flex items-center gap-2">
            {!isScanning && !isCompleted && (
              <>
                <Button variant="ghost" onClick={closeScanModal}>
                  Cancel
                </Button>
                <Button
                  variant="primary"
                  icon={<Play className="w-3.5 h-3.5" />}
                  onClick={handleStart}
                  disabled={!targetPath.trim() || (isAndroid && access === 'limited')}
                >
                  Start Scan
                </Button>
              </>
            )}

            {isScanning && (
              <>
                {isPaused ? (
                  <Button
                    variant="outline"
                    icon={<Play className="w-3.5 h-3.5" />}
                    onClick={resumeScan}
                  >
                    Resume
                  </Button>
                ) : (
                  <Button
                    variant="outline"
                    icon={<Pause className="w-3.5 h-3.5" />}
                    onClick={pauseScan}
                  >
                    Pause
                  </Button>
                )}
                <Button
                  variant="danger"
                  icon={<Square className="w-3.5 h-3.5" />}
                  onClick={cancelScan}
                >
                  Stop Scan
                </Button>
              </>
            )}

            {isCompleted && (
              <>
                <Button variant="ghost" onClick={handleNewScan} icon={<RefreshCw className="w-3.5 h-3.5" />}>
                  New Scan
                </Button>
                <Button
                  variant="primary"
                  onClick={handleFinishView}
                  icon={<CheckCircle2 className="w-3.5 h-3.5" />}
                >
                  See files
                </Button>
              </>
            )}
          </div>
        </div>
      }
    >
      {/* 1. SETUP VIEW (Before Scan Starts) */}
      {!isScanning && !isCompleted && (
        <div className="space-y-4">
          {isAndroid && <DiskAccessBanner />}
          {error && (
            <div className="p-3 bg-danger/10 border border-danger/20 rounded flex items-center gap-2 text-danger text-xs">
              <AlertTriangle className="w-4 h-4 shrink-0" />
              <span>{error}</span>
            </div>
          )}

          {/* Drive Selection */}
          <div className="space-y-1.5">
            <label className="text-xs font-medium text-secondary flex items-center gap-1.5">
              <HardDrive className="w-3.5 h-3.5 text-accent" />
              {isIOS ? 'Folder' : 'Drive'}
            </label>
            <select
              value={targetDriveId}
              onChange={handleDriveChange}
              className="w-full bg-elevated border border-border rounded px-3 py-2 text-xs text-primary focus:outline-none focus:border-accent"
            >
              {drives.map((d) => (
                <option key={d.id} value={d.id}>
                  {d.name || d.mountPoint}
                  {!isMobile && ` (${d.driveLetter || d.mountPoint}) - ${d.fileSystem || 'Storage'}`}{' '}
                  {d.totalBytes && !isIOS ? `• ${formatBytes(d.totalBytes)}` : ''}
                </option>
              ))}
            </select>
            {isIOS && <AddFolderButton />}
          </div>

          {/* Root Path Input. An iPhone shows its paths nowhere, so there you pick a folder instead. */}
          <div className="space-y-1.5" hidden={isIOS}>
            <label className="text-xs font-medium text-secondary flex items-center gap-1.5">
              <FolderSearch className="w-3.5 h-3.5 text-accent" />
              Folder to scan
            </label>
            <input
              type="text"
              value={targetPath}
              onChange={(e) => setTargetPath(e.target.value)}
              placeholder={isAndroid ? 'e.g. /storage/emulated/0/DCIM' : isWindows ? 'e.g. C:\\ or C:\\Users\\you' : 'e.g. / or /Users/you or ~'}
              className="w-full bg-elevated border border-border rounded px-3 py-2 tabular-nums text-xs text-primary focus:outline-none focus:border-accent"
            />
            {/* Quick Scope Presets */}
            <div className="flex flex-wrap items-center gap-1.5 pt-1">
              <span className="text-3xs text-muted font-medium mr-1">Quick pick</span>
              {quickPicks.map(({ label, path }) => (
                <button
                  key={path}
                  type="button"
                  onClick={() => setTargetPath(path)}
                  className={`px-2 py-1.5 md:py-0.5 rounded text-2xs tabular-nums border transition-colors ${
                    targetPath === path
                      ? 'bg-accent/20 border-accent text-accent font-medium'
                      : 'bg-elevated border-border text-secondary hover:text-primary'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>

            {isMac && targetPath === '/' && (
              <div className="p-2 bg-accent/5 border border-accent/20 rounded text-2xs text-secondary flex items-start gap-1.5 mt-1">
                <span className="text-accent font-bold">Tip:</span>
                <span>
                  Most caches, dependencies and build output live in your home folder (<strong>~</strong>), and scanning only that is quicker. macOS hides some folders until you allow DiskAtlas in System Settings → Privacy &amp; Security → Full Disk Access.
                </span>
              </div>
            )}
            <p className="text-2xs text-muted">
              Includes every folder inside it. Links to other places are not followed.
            </p>
          </div>

          {/* Exclusions Configuration */}
          <div className="space-y-2 pt-1 border-t border-border/40">
            <div className="flex items-center justify-between">
              <label className="text-xs font-medium text-secondary flex items-center gap-1.5">
                <Sliders className="w-3.5 h-3.5 text-secondary" />
                Skip these folders
              </label>
              <button
                type="button"
                onClick={() => setShowAdvanced(!showAdvanced)}
                className="text-2xs text-accent hover:underline"
              >
                {showAdvanced ? 'Hide options' : 'Add your own'}
              </button>
            </div>

            <div className="flex flex-wrap gap-1.5">
              {DEFAULT_COMMON_EXCLUSIONS.map((item) => {
                const isSelected = exclusions.includes(item);
                return (
                  <button
                    key={item}
                    type="button"
                    onClick={() => toggleExclusion(item)}
                    className={`px-2 py-1.5 md:py-1 rounded text-2xs border transition-colors ${
                      isSelected
                        ? 'bg-accent/15 border-accent/40 text-accent font-medium'
                        : 'bg-elevated/40 border-border text-secondary hover:text-primary'
                    }`}
                  >
                    {item}
                  </button>
                );
              })}
            </div>

            {showAdvanced && (
              <div className="flex gap-2 pt-1">
                <input
                  type="text"
                  value={customExclusion}
                  onChange={(e) => setCustomExclusion(e.target.value)}
                  onKeyDown={(e) => e.key === 'Enter' && addCustomExclusion()}
                  placeholder="e.g. .venv or target"
                  className="flex-1 bg-elevated border border-border rounded px-2.5 py-1.5 text-xs text-primary focus:outline-none focus:border-accent"
                />
                <Button size="sm" variant="outline" onClick={addCustomExclusion}>
                  Add
                </Button>
              </div>
            )}
          </div>
        </div>
      )}

      {/* 2. ACTIVE PROGRESS VIEW (While Scanning) */}
      {isScanning && (
        <div className="space-y-4">
          {/* Status Header Pill */}
          <div className="flex items-center justify-between p-3 bg-elevated border border-border rounded">
            <div className="flex items-center gap-2">
              <span className={`w-2 h-2 rounded-full ${isPaused ? 'bg-warning' : 'bg-success animate-pulse'}`} />
              <span className="font-medium text-primary">
                {isPaused
                  ? 'Scan Paused'
                  : progress?.currentFile
                  ? 'Reading files'
                  : isAddingUp
                  ? 'Adding up the results'
                  : 'Reading files'}
              </span>
              {!isPaused && (progress?.elapsedMillis ?? 0) > 250 && (progress?.filesScanned ?? 0) > 0 && (
                <Badge variant="accent" size="sm">
                  {formatNumber(
                    Math.round(
                      ((progress?.filesScanned ?? 0) * 1000) / Math.max(progress?.elapsedMillis ?? 1, 1)
                    )
                  )}{' '}
                  files/s
                </Badge>
              )}
            </div>
            <div className="flex items-center gap-2">
              <Clock className="w-3.5 h-3.5 text-muted" />
              <span className="tabular-nums text-xs text-secondary">
                {formatElapsed(progress?.elapsedMillis ?? 0)}
              </span>
              {isPaused && <Badge variant="warning">Paused</Badge>}
            </div>
          </div>

          {!isPaused && !isAddingUp && (
            <PermissionHint progress={`${progress?.filesScanned ?? 0} ${progress?.currentPath ?? ''}`} />
          )}

          {/* Metric Counter Cards */}
          <div className="grid grid-cols-2 md:grid-cols-4 gap-2">
            <div className="bg-elevated p-3 border border-border rounded">
              <div className="flex items-center gap-1.5 text-muted mb-1 text-2xs">
                <Files className="w-3 h-3 text-accent" />
                Files
              </div>
              <div className="text-base font-semibold text-primary tabular-nums">
                {formatNumber(progress?.filesScanned ?? 0)}
              </div>
            </div>

            <div className="bg-elevated p-3 border border-border rounded">
              <div className="flex items-center gap-1.5 text-muted mb-1 text-2xs">
                <FolderTree className="w-3 h-3 text-secondary" />
                Folders
              </div>
              <div className="text-base font-semibold text-primary tabular-nums">
                {formatNumber(progress?.dirsScanned ?? 0)}
              </div>
            </div>

            <div className="bg-elevated p-3 border border-border rounded">
              <div className="flex items-center gap-1.5 text-muted mb-1 text-2xs">
                <Database className="w-3 h-3 text-success" />
                Size
              </div>
              <div className="text-base font-semibold text-primary tabular-nums">
                {formatBytes(progress?.bytesScanned ?? 0)}
              </div>
            </div>

            <div className="bg-elevated p-3 border border-border rounded">
              <div className="flex items-center gap-1.5 text-muted mb-1 text-2xs">
                <AlertTriangle className="w-3 h-3 text-warning" />
                Skipped
              </div>
              <div className="text-base font-semibold tabular-nums text-warning">
                {formatNumber(progress?.errorCount ?? 0)}
              </div>
            </div>
          </div>

          {/* Current Path Monospace Line */}
          <div className="p-2.5 bg-elevated border border-border/80 rounded space-y-1">
            <div className="text-3xs text-muted font-medium">
              Folder
            </div>
            <div
              className="text-xs tabular-nums text-secondary truncate"
              title={progress?.currentPath || targetPath}
            >
              {progress?.currentPath || targetPath}
            </div>
          </div>

          {/* Live Tracked File Feed */}
          <div className="p-2.5 bg-elevated border border-border/80 rounded space-y-2">
            <div className="flex items-center justify-between">
              <div className="text-3xs text-muted font-medium flex items-center gap-1.5">
                <Activity className="w-3 h-3 text-accent animate-pulse" />
                Reading now
              </div>
              {progress?.currentFile && (
                <span className="text-3xs text-accent tabular-nums truncate max-w-[160px] md:max-w-[280px]">
                  {progress.currentFile.split(/[\\/]/).pop() || progress.currentFile}
                </span>
              )}
            </div>

            {progress?.currentFile ? (
              <div className="p-2 rounded bg-panel border border-accent/20 flex items-center gap-2">
                <FileText className="w-4 h-4 text-accent shrink-0 animate-pulse" />
                <div className="min-w-0 flex-1">
                  <div className="text-xs tabular-nums text-primary truncate font-medium">
                    {progress.currentFile.split(/[\\/]/).pop() || progress.currentFile}
                  </div>
                  <div className="text-3xs tabular-nums text-muted truncate">
                    {progress.currentFile}
                  </div>
                </div>
                <Badge variant="accent" size="sm">
                  Active
                </Badge>
              </div>
            ) : (
              <div className="p-2 rounded bg-panel border border-border/50 flex items-center gap-2 text-xs tabular-nums text-secondary">
                <Activity className="w-3.5 h-3.5 text-accent animate-pulse shrink-0" />
                <span className="truncate">{progress?.currentPath || targetPath || 'Traversing filesystem...'}</span>
              </div>
            )}

            {/* Recent Tracked Files Stream */}
            {progress?.recentFiles && progress.recentFiles.length > 0 && (
              <div className="space-y-1 pt-1 border-t border-border/40">
                <div className="text-3xs text-muted font-medium ">
                  Just read
                </div>
                <div className="space-y-1 max-h-28 overflow-y-auto pr-1">
                  {progress.recentFiles.slice().reverse().map((filePath, idx) => {
                    const lastSep = Math.max(filePath.lastIndexOf('/'), filePath.lastIndexOf('\\'));
                    const fileName = lastSep >= 0 ? filePath.slice(lastSep + 1) : filePath;
                    const dirPart = lastSep > 0 ? filePath.slice(0, lastSep) : '/';
                    return (
                      <div
                        key={`${filePath}-${idx}`}
                        className="flex items-center justify-between text-2xs tabular-nums text-secondary py-1 px-2 rounded bg-panel/60 border border-border/30 hover:border-accent/30 transition-colors"
                      >
                        <span className="truncate flex-1 text-primary" title={filePath}>
                          {fileName}
                        </span>
                        <span className="text-3xs text-muted truncate max-w-[120px] md:max-w-[180px] ml-2 text-right">
                          {dirPart}
                        </span>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}
          </div>

          {/* Error notice if errors exist */}
          {(progress?.errorCount ?? 0) > 0 && (
            <div className="p-2.5 bg-warning/10 border border-warning/20 rounded text-2xs text-warning flex items-center gap-2">
              <AlertTriangle className="w-4 h-4 shrink-0" />
              <span>
                {progress?.errorCount} protected items were skipped.
              </span>
            </div>
          )}
        </div>
      )}

      {/* 3. COMPLETION SUMMARY VIEW */}
      {isCompleted && summary && (
        <div className="space-y-4">
          <div
            className={`p-3 rounded border flex items-center gap-3 ${
              summary.status === 'completedWithErrors'
                ? 'bg-warning/10 border-warning/30 text-warning'
                : 'bg-success/10 border-success/30 text-success'
            }`}
          >
            {summary.status === 'completedWithErrors' ? (
              <AlertTriangle className="w-5 h-5 shrink-0" />
            ) : (
              <CheckCircle2 className="w-5 h-5 shrink-0" />
            )}
            <div>
              <div className="font-semibold text-xs text-primary">
                {summary.status === 'completedWithErrors'
                  ? 'Some protected folders were skipped'
                  : 'Everything was scanned'}
              </div>
              <div className="text-2xs text-secondary mt-0.5">
                Took {formatElapsed(summary.durationMillis)}. Saved on this {DEVICE}.
              </div>
            </div>
          </div>

          {/* Summary Breakdown Grid */}
          <div className="grid grid-cols-2 gap-2 text-xs">
            <div className="p-3 bg-elevated border border-border rounded flex justify-between items-center">
              <span className="text-secondary">Files</span>
              <span className="font-semibold text-primary tabular-nums">{formatNumber(summary.totalFiles)}</span>
            </div>
            <div className="p-3 bg-elevated border border-border rounded flex justify-between items-center">
              <span className="text-secondary">Folders</span>
              <span className="font-semibold text-primary tabular-nums">{formatNumber(summary.totalDirs)}</span>
            </div>
            <div className="p-3 bg-elevated border border-border rounded flex justify-between items-center">
              <span className="text-secondary">Size</span>
              <span className="font-semibold text-accent tabular-nums">{formatBytes(summary.totalBytes)}</span>
            </div>
            <div className="p-3 bg-elevated border border-border rounded flex justify-between items-center">
              <span className="text-secondary">Time</span>
              <span className="font-semibold text-primary tabular-nums">{formatElapsed(summary.durationMillis)}</span>
            </div>
          </div>

          {summary.errorCount > 0 && (
            <div className="p-3 bg-elevated border border-border rounded space-y-1">
              <div className="flex items-center justify-between text-xs">
                <span className="text-secondary">Protected folders skipped</span>
                <span className="text-warning tabular-nums font-medium">{formatNumber(summary.errorCount)} paths</span>
              </div>
              <p className="text-2xs text-muted">
                The rest of the drive was scanned normally.
              </p>
            </div>
          )}

          <div className="p-2.5 bg-elevated border border-border/80 rounded space-y-1 text-xs">
            <span className="text-muted block text-3xs ">Folder</span>
            <span className="tabular-nums text-secondary break-all">{summary.rootPath}</span>
          </div>
        </div>
      )}
    </Modal>
  );
};

