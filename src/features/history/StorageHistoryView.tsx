import React, { useEffect, useState } from 'react';
import { DEVICE } from '../../utils/platform';
import { PathActions } from '../../components/common/PathActions';
import { PageHeader } from '../../components/common/PageHeader';
import { categoryLabel } from '../../utils/categories';
import { Card } from '../../components/common/Card';
import { Button } from '../../components/common/Button';
import { Badge } from '../../components/common/Badge';
import { DataTable } from '../../components/common/DataTable';
import { Modal } from '../../components/common/Modal';
import type { ColumnDef } from '@tanstack/react-table';
import type { ScanSessionRecord, ScanStatus } from '../../types/bindings';
import { useHistoryStore } from '../../stores/historyStore';
import { driveName, useDriveStore } from '../../stores/driveStore';
import { useRefresh } from '../../utils/refresh';
import { LoadError } from '../../components/common/LoadError';
import { formatBytes, formatNumber, formatTimestamp } from '../../utils/formatters';
import {
  Camera,
  Clock,
  GitCompare,
  HardDrive,
  Trash2,
  Eye,
  ArrowUpRight,
  ArrowDownRight,
  Folder,
  File,
  Layers,
  ChevronLeft,
  ChevronRight,
  Plus,
  X,
  RefreshCw,
} from 'lucide-react';

const NO_FILES_KEPT = 'Only the latest scan keeps its list of files, so files cannot be compared.';

export const StorageHistoryView: React.FC = () => {
  const {
    sessionsPage,
    currentPage,
    pageSize,
    filterDriveId,
    filterStatus,
    fetchSessions,
    selectedSessionDetails,
    fetchSessionDetails,
    clearSelectedSession,
    deleteSession,
    snapshots,
    fetchSnapshots,
    createSnapshot,
    baselineSessionId,
    targetSessionId,
    setBaselineSessionId,
    setTargetSessionId,
    compareScans,
    comparisonResult,
    clearComparison,
    isComparing,
    error,
  } = useHistoryStore();

  const { drives } = useDriveStore();

  const [activeDiffTab, setActiveDiffTab] = useState<'categories' | 'directories' | 'added' | 'removed' | 'modified'>('categories');
  const [isSnapshotModalOpen, setIsSnapshotModalOpen] = useState(false);
  const [snapshotDriveId, setSnapshotDriveId] = useState(drives[0]?.id || '');
  const [snapshotLabel, setSnapshotLabel] = useState('Manual Checkpoint');
  const [pendingDeleteSessionId, setPendingDeleteSessionId] = useState<string | null>(null);

  useEffect(() => {
    fetchSessions(1, 20);
    fetchSnapshots();
  }, [fetchSessions, fetchSnapshots]);
  useRefresh(() => {
    void fetchSessions(currentPage, pageSize);
    void fetchSnapshots();
  });

  useEffect(() => {
    if (drives.length > 0 && !snapshotDriveId) {
      setSnapshotDriveId(drives[0].id);
    }
  }, [drives, snapshotDriveId]);

  const handlePageChange = (newPage: number) => {
    fetchSessions(newPage, pageSize, filterDriveId, filterStatus);
  };

  const handleFilterDrive = (driveId: string) => {
    const d = driveId === 'ALL' ? null : driveId;
    fetchSessions(1, pageSize, d, filterStatus);
  };

  const handleFilterStatus = (status: string) => {
    const s = status === 'ALL' ? null : status;
    fetchSessions(1, pageSize, filterDriveId, s);
  };

  const handleRunComparison = async () => {
    if (baselineSessionId && targetSessionId) {
      await compareScans(baselineSessionId, targetSessionId);
    }
  };

  const handleCreateSnapshot = async () => {
    if (snapshotDriveId && snapshotLabel.trim()) {
      await createSnapshot(snapshotDriveId, snapshotLabel.trim());
      setIsSnapshotModalOpen(false);
      setSnapshotLabel('Manual Checkpoint');
    }
  };

  const getStatusBadge = (status: ScanStatus) => {
    switch (status) {
      case 'completed':
        return <Badge variant="success" size="sm">Completed</Badge>;
      case 'completedWithErrors':
        return <Badge variant="success" size="sm">Completed, some skipped</Badge>;
      case 'interrupted':
        return <Badge variant="danger" size="sm">Interrupted</Badge>;
      case 'running':
        return <Badge variant="accent" size="sm">Running</Badge>;
      case 'paused':
        return <Badge variant="warning" size="sm">Paused</Badge>;
      case 'cancelled':
        return <Badge variant="neutral" size="sm">Cancelled</Badge>;
      default:
        return <Badge variant="neutral" size="sm">Waiting</Badge>;
    }
  };

  const columns: ColumnDef<ScanSessionRecord>[] = [
    {
      id: 'compareSelect',
      header: 'Compare',
      cell: ({ row }) => {
        const id = row.original.id;
        const isBaseline = baselineSessionId === id;
        const isTarget = targetSessionId === id;

        return (
          <div className="flex items-center gap-1.5">
            <button
              onClick={() => setBaselineSessionId(isBaseline ? null : id)}
              className={`px-1.5 py-0.5 text-3xs tabular-nums rounded border transition-colors ${
                isBaseline
                  ? 'bg-accent text-on-accent border-accent'
                  : 'bg-elevated text-secondary border-border hover:text-primary'
              }`}
              title="Compare from this scan (A)"
            >
              A
            </button>
            <button
              onClick={() => setTargetSessionId(isTarget ? null : id)}
              className={`px-1.5 py-0.5 text-3xs tabular-nums rounded border transition-colors ${
                isTarget
                  ? 'bg-accent text-on-accent border-accent'
                  : 'bg-elevated text-secondary border-border hover:text-primary'
              }`}
              title="Compare to this scan (B)"
            >
              B
            </button>
          </div>
        );
      },
    },
    {
      accessorKey: 'driveId',
      header: 'Drive',
      cell: ({ row }) => (
        <div className="truncate max-w-[200px]" title={row.original.rootPath}>
          <span className="tabular-nums text-xs text-accent font-medium">{driveName(drives, row.original.driveId)}</span>
          <span className="text-2xs text-muted block truncate tabular-nums">{row.original.rootPath}</span>
        </div>
      ),
    },
    {
      accessorKey: 'status',
      header: 'Status',
      cell: ({ getValue }) => getStatusBadge(getValue() as ScanStatus),
    },
    {
      accessorKey: 'totalFiles',
      header: 'Files',
      cell: ({ getValue }) => (
        <span className="tabular-nums text-secondary text-xs">{formatNumber(Number(getValue()))}</span>
      ),
    },
    {
      accessorKey: 'totalBytes',
      header: 'Size',
      cell: ({ getValue }) => (
        <span className="tabular-nums text-primary font-medium text-xs">
          {formatBytes(Number(getValue()))}
        </span>
      ),
    },
    {
      accessorKey: 'startedAt',
      header: 'Date',
      cell: ({ getValue }) => (
        <div className="flex items-center gap-1.5 text-muted text-xs tabular-nums">
          <Clock className="w-3 h-3 text-muted shrink-0" />
          <span>{formatTimestamp(String(getValue()))}</span>
        </div>
      ),
    },
    {
      id: 'actions',
      header: '',
      cell: ({ row }) => (
        <div className="flex items-center justify-end gap-1.5">
          <button
            onClick={() => fetchSessionDetails(row.original.id)}
            className="p-1 rounded text-secondary hover:text-primary hover:bg-elevated transition-colors"
            title="See this scan"
          >
            <Eye className="w-3.5 h-3.5" />
          </button>
          <button
            onClick={() => setPendingDeleteSessionId(row.original.id)}
            className="p-1 rounded text-muted hover:text-danger hover:bg-danger/10 transition-colors"
            title="Delete this scan"
          >
            <Trash2 className="w-3.5 h-3.5" />
          </button>
        </div>
      ),
    },
  ];

  return (
    <div className="space-y-5">
      {/* 1. Header & Quick Actions */}
      <PageHeader
        title="History"
        description="Past scans, and what changed between any two of them."
      >
          {baselineSessionId && targetSessionId && (
            <Button
              variant="primary"
              size="sm"
              icon={<GitCompare className="w-3.5 h-3.5" />}
              onClick={handleRunComparison}
              disabled={isComparing}
            >
              Compare A and B
            </Button>
          )}

          <Button
            variant="outline"
            size="sm"
            icon={<Camera className="w-3.5 h-3.5" />}
            onClick={() => setIsSnapshotModalOpen(true)}
          >
            Save snapshot
          </Button>

          <Button
            variant="ghost"
            size="sm"
            icon={<RefreshCw className="w-3.5 h-3.5" />}
            onClick={() => fetchSessions(currentPage, pageSize)}
            title="Refresh"
          />
      </PageHeader>

      <LoadError error={error} onRetry={() => void fetchSessions(currentPage, pageSize)} />

      {/* 2. Overview Stat Metric Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
        <Card padding="md">
          <div className="flex items-center justify-between text-secondary">
            <span className="text-2xs font-medium ">Scans</span>
            <Clock className="w-3.5 h-3.5 text-accent" />
          </div>
          <div className="text-xl font-semibold tabular-nums tracking-tight text-primary mt-1">
            {formatNumber(sessionsPage?.totalCount ?? 0)}
          </div>
          <span className="mt-1 block text-2xs text-muted tabular-nums">Kept on this {DEVICE}</span>
        </Card>

        <Card padding="md">
          <div className="flex items-center justify-between text-secondary">
            <span className="text-2xs font-medium ">Snapshots</span>
            <Camera className="w-3.5 h-3.5 text-warning" />
          </div>
          <div className="text-xl font-semibold tabular-nums tracking-tight text-primary mt-1">
            {snapshots.length}
          </div>
          <span className="mt-1 block text-2xs text-muted tabular-nums">Totals saved over time</span>
        </Card>

        <Card padding="md">
          <div className="flex items-center justify-between text-secondary">
            <span className="text-2xs font-medium ">Compare</span>
            <GitCompare className="w-3.5 h-3.5 text-success" />
          </div>
          <div className="text-xl font-semibold tabular-nums tracking-tight text-primary mt-1">
            {baselineSessionId && targetSessionId ? 'Ready (A vs B)' : 'Pick two scans'}
          </div>
          <span className="mt-1 block text-2xs text-muted tabular-nums">
            {baselineSessionId ? `A: ${baselineSessionId.slice(0, 6)}... ` : 'Select A '}
            {targetSessionId ? `| B: ${targetSessionId.slice(0, 6)}...` : '| Select B'}
          </span>
        </Card>
      </div>

      {/* 3. DIFFERENTIAL COMPARISON RESULT VIEW (When active) */}
      {comparisonResult && (
        <Card padding="md" className="border-accent/40 bg-panel space-y-4">
          <div className="flex items-center justify-between pb-2 border-b border-border">
            <div className="flex items-center gap-2">
              <GitCompare className="w-4 h-4 text-accent" />
              <h2 className="text-xs font-semibold text-primary ">
                {`What changed from ${formatTimestamp(comparisonResult.baselineSession.startedAt)} to ${formatTimestamp(comparisonResult.targetSession.startedAt)}`}
              </h2>
            </div>
            <button
              onClick={clearComparison}
              className="p-1 rounded text-secondary hover:text-primary hover:bg-elevated transition-colors"
              title="Close comparison"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          {/* Delta Top Cards */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs">
            <div className="p-3 bg-elevated border border-border rounded">
              <span className="text-muted block text-3xs ">Change in size</span>
              <div
                className={`text-lg font-semibold tabular-nums tracking-tight mt-0.5 flex items-center gap-1 ${
                  comparisonResult.sizeDeltaBytes > 0
                    ? 'text-warning'
                    : comparisonResult.sizeDeltaBytes < 0
                    ? 'text-success'
                    : 'text-primary'
                }`}
              >
                {comparisonResult.sizeDeltaBytes > 0 ? (
                  <ArrowUpRight className="w-4 h-4" />
                ) : comparisonResult.sizeDeltaBytes < 0 ? (
                  <ArrowDownRight className="w-4 h-4" />
                ) : null}
                {formatBytes(Math.abs(comparisonResult.sizeDeltaBytes))}
              </div>
              <span className="text-2xs text-muted">
                {comparisonResult.sizeDeltaBytes >= 0 ? 'More space used' : 'Less space used'}
              </span>
            </div>

            <div className="p-3 bg-elevated border border-border rounded">
              <span className="text-muted block text-3xs ">Change in files</span>
              <div className="text-lg font-semibold tabular-nums tracking-tight text-primary mt-0.5">
                {comparisonResult.filesDelta >= 0 ? `+${formatNumber(comparisonResult.filesDelta)}` : formatNumber(comparisonResult.filesDelta)}
              </div>
              <span className="text-2xs text-muted">
                {comparisonResult.filesComparable
                  ? `${formatNumber(comparisonResult.addedFilesCount)} added, ${formatNumber(comparisonResult.removedFilesCount)} removed`
                  : 'From the totals of each scan'}
              </span>
            </div>

            <div className="p-3 bg-elevated border border-border rounded">
              <span className="text-muted block text-3xs ">Changed files</span>
              <div className="text-lg font-semibold tabular-nums tracking-tight text-accent mt-0.5">
                {comparisonResult.filesComparable ? formatNumber(comparisonResult.modifiedFilesCount) : '—'}
              </div>
              <span className="text-2xs text-muted">
                {comparisonResult.filesComparable ? 'Different size or date' : 'Only the latest scan lists files'}
              </span>
            </div>

            <div className="p-3 bg-elevated border border-border rounded">
              <span className="text-muted block text-3xs ">Folders</span>
              <div className="text-lg font-semibold tabular-nums tracking-tight text-primary mt-0.5">
                {comparisonResult.foldersComparable ? comparisonResult.directoryDeltas.length : '—'}
              </div>
              <span className="text-2xs text-muted">With the largest changes</span>
            </div>
          </div>

          {/* Subtabs for Comparison Breakdown */}
          <div className="space-y-3">
            <div className="flex items-center gap-1 border-b border-border pb-1">
              <button
                onClick={() => setActiveDiffTab('categories')}
                className={`px-3 py-1.5 text-xs font-medium rounded transition-colors ${
                  activeDiffTab === 'categories'
                    ? 'bg-accent/15 text-accent border border-accent/30'
                    : 'text-secondary hover:text-primary'
                }`}
              >
                Types ({comparisonResult.categoryDeltas.length})
              </button>
              <button
                onClick={() => setActiveDiffTab('directories')}
                className={`px-3 py-1.5 text-xs font-medium rounded transition-colors ${
                  activeDiffTab === 'directories'
                    ? 'bg-accent/15 text-accent border border-accent/30'
                    : 'text-secondary hover:text-primary'
                }`}
              >
                Folders ({comparisonResult.directoryDeltas.length})
              </button>
              <button
                onClick={() => setActiveDiffTab('added')}
                className={`px-3 py-1.5 text-xs font-medium rounded transition-colors ${
                  activeDiffTab === 'added'
                    ? 'bg-accent/15 text-accent border border-accent/30'
                    : 'text-secondary hover:text-primary'
                }`}
              >
                New files ({comparisonResult.addedFilesCount})
              </button>
              <button
                onClick={() => setActiveDiffTab('removed')}
                className={`px-3 py-1.5 text-xs font-medium rounded transition-colors ${
                  activeDiffTab === 'removed'
                    ? 'bg-accent/15 text-accent border border-accent/30'
                    : 'text-secondary hover:text-primary'
                }`}
              >
                Removed files ({comparisonResult.removedFilesCount})
              </button>
              <button
                onClick={() => setActiveDiffTab('modified')}
                className={`px-3 py-1.5 text-xs font-medium rounded transition-colors ${
                  activeDiffTab === 'modified'
                    ? 'bg-accent/15 text-accent border border-accent/30'
                    : 'text-secondary hover:text-primary'
                }`}
              >
                Changed files ({comparisonResult.modifiedFilesCount})
              </button>
            </div>

            {/* Subtab 1: Categories */}
            {activeDiffTab === 'categories' && (
              <div className="border border-border rounded overflow-hidden">
                <table className="w-full text-left text-xs">
                  <thead className="bg-elevated text-muted border-b border-border">
                    <tr>
                      <th className="px-3 py-2">Category</th>
                      <th className="px-3 py-2">Before (A)</th>
                      <th className="px-3 py-2">After (B)</th>
                      <th className="px-3 py-2">Change</th>
                      <th className="px-3 py-2">Files</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border">
                    {comparisonResult.categoryDeltas.map((cat) => (
                      <tr key={cat.category} className="hover:bg-elevated/40">
                        <td className="px-3 py-2 font-medium text-primary capitalize flex items-center gap-1.5">
                          <Layers className="w-3.5 h-3.5 text-accent" />
                          {categoryLabel(cat.category)}
                        </td>
                        <td className="px-3 py-2 tabular-nums text-secondary">{formatBytes(cat.baselineBytes)}</td>
                        <td className="px-3 py-2 tabular-nums text-secondary">{formatBytes(cat.targetBytes)}</td>
                        <td
                          className={`px-3 py-2 tabular-nums font-medium ${
                            cat.deltaBytes > 0 ? 'text-warning' : cat.deltaBytes < 0 ? 'text-success' : 'text-muted'
                          }`}
                        >
                          {cat.deltaBytes > 0 ? `+${formatBytes(cat.deltaBytes)}` : cat.deltaBytes < 0 ? `-${formatBytes(Math.abs(cat.deltaBytes))}` : '0 B'}
                        </td>
                        <td className="px-3 py-2 tabular-nums text-secondary">
                          {cat.deltaFiles > 0 ? `+${cat.deltaFiles}` : cat.deltaFiles}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}

            {/* Subtab 2: Directory shifts */}
            {activeDiffTab === 'directories' && (
              <div className="border border-border rounded overflow-hidden">
                <table className="w-full text-left text-xs">
                  <thead className="bg-elevated text-muted border-b border-border">
                    <tr>
                      <th className="px-3 py-2">Folder</th>
                      <th className="px-3 py-2">Before</th>
                      <th className="px-3 py-2">After</th>
                      <th className="px-3 py-2">Growth</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border">
                    {comparisonResult.directoryDeltas.length === 0 ? (
                      <tr>
                        <td colSpan={4} className="px-3 py-4 text-center text-muted">
                          {comparisonResult.foldersComparable
                            ? 'No folder changed size between these scans.'
                            : 'One of these scans only kept its totals, so its folders cannot be compared.'}
                        </td>
                      </tr>
                    ) : (
                      comparisonResult.directoryDeltas.map((dir) => (
                        <tr key={dir.path} className="hover:bg-elevated/40">
                          <td className="px-3 py-2 tabular-nums text-primary truncate max-w-sm" title={dir.path}>
                            <Folder className="w-3.5 h-3.5 text-accent inline mr-1.5" />
                            {dir.path}
                            {dir.targetSizeBytes > 0 && <PathActions path={dir.path} className="ml-1 align-middle" />}
                          </td>
                          <td className="px-3 py-2 tabular-nums text-secondary">{formatBytes(dir.baselineSizeBytes)}</td>
                          <td className="px-3 py-2 tabular-nums text-secondary">{formatBytes(dir.targetSizeBytes)}</td>
                          <td
                            className={`px-3 py-2 tabular-nums font-medium ${
                              dir.deltaBytes > 0 ? 'text-warning' : 'text-success'
                            }`}
                          >
                            {dir.deltaBytes > 0 ? `+${formatBytes(dir.deltaBytes)}` : `-${formatBytes(Math.abs(dir.deltaBytes))}`}
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            )}

            {/* Subtab 3: Added files */}
            {activeDiffTab === 'added' && (
              <div className="border border-border rounded overflow-hidden">
                <table className="w-full text-left text-xs">
                  <thead className="bg-elevated text-muted border-b border-border">
                    <tr>
                      <th className="px-3 py-2">File</th>
                      <th className="px-3 py-2">Location</th>
                      <th className="px-3 py-2">Size</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border">
                    {comparisonResult.addedFilesSample.length === 0 ? (
                      <tr>
                        <td colSpan={3} className="px-3 py-4 text-center text-muted">
                          {comparisonResult.filesComparable ? 'No new files.' : NO_FILES_KEPT}
                        </td>
                      </tr>
                    ) : (
                      comparisonResult.addedFilesSample.map((file) => (
                        <tr key={file.id} className="hover:bg-elevated/40">
                          <td className="px-3 py-2 font-medium text-primary">
                            <File className="w-3.5 h-3.5 text-success inline mr-1.5" />
                            {file.name}
                          </td>
                          <td className="px-3 py-2 tabular-nums text-secondary truncate max-w-md" title={file.path}>
                            {file.path}
                          </td>
                          <td className="px-3 py-2 tabular-nums text-success font-medium">{formatBytes(file.sizeBytes)}</td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            )}

            {/* Subtab 4: Removed files */}
            {activeDiffTab === 'removed' && (
              <div className="border border-border rounded overflow-hidden">
                <table className="w-full text-left text-xs">
                  <thead className="bg-elevated text-muted border-b border-border">
                    <tr>
                      <th className="px-3 py-2">File</th>
                      <th className="px-3 py-2">Was in</th>
                      <th className="px-3 py-2">Size</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border">
                    {comparisonResult.removedFilesSample.length === 0 ? (
                      <tr>
                        <td colSpan={3} className="px-3 py-4 text-center text-muted">
                          {comparisonResult.filesComparable ? 'No removed files.' : NO_FILES_KEPT}
                        </td>
                      </tr>
                    ) : (
                      comparisonResult.removedFilesSample.map((file) => (
                        <tr key={file.id} className="hover:bg-elevated/40">
                          <td className="px-3 py-2 font-medium text-primary">
                            <File className="w-3.5 h-3.5 text-danger inline mr-1.5" />
                            {file.name}
                          </td>
                          <td className="px-3 py-2 tabular-nums text-secondary truncate max-w-md" title={file.path}>
                            {file.path}
                          </td>
                          <td className="px-3 py-2 tabular-nums text-danger font-medium">{formatBytes(file.sizeBytes)}</td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            )}

            {/* Subtab 5: Modified files */}
            {activeDiffTab === 'modified' && (
              <div className="border border-border rounded overflow-hidden">
                <table className="w-full text-left text-xs">
                  <thead className="bg-elevated text-muted border-b border-border">
                    <tr>
                      <th className="px-3 py-2">File</th>
                      <th className="px-3 py-2">Location</th>
                      <th className="px-3 py-2">Before</th>
                      <th className="px-3 py-2">After</th>
                      <th className="px-3 py-2">Change</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border">
                    {comparisonResult.modifiedFilesSample.length === 0 ? (
                      <tr>
                        <td colSpan={5} className="px-3 py-4 text-center text-muted">
                          {comparisonResult.filesComparable ? 'No changed files.' : NO_FILES_KEPT}
                        </td>
                      </tr>
                    ) : (
                      comparisonResult.modifiedFilesSample.map((file) => (
                        <tr key={file.path} className="hover:bg-elevated/40">
                          <td className="px-3 py-2 font-medium text-primary">{file.name}</td>
                          <td className="px-3 py-2 tabular-nums text-secondary truncate max-w-xs" title={file.path}>
                            {file.path}
                          </td>
                          <td className="px-3 py-2 tabular-nums text-secondary">{formatBytes(file.baselineSizeBytes)}</td>
                          <td className="px-3 py-2 tabular-nums text-secondary">{formatBytes(file.targetSizeBytes)}</td>
                          <td
                            className={`px-3 py-2 tabular-nums font-medium ${
                              file.sizeDeltaBytes > 0 ? 'text-warning' : 'text-success'
                            }`}
                          >
                            {file.sizeDeltaBytes > 0 ? `+${formatBytes(file.sizeDeltaBytes)}` : `-${formatBytes(Math.abs(file.sizeDeltaBytes))}`}
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </Card>
      )}

      {/* 4. Filter Toolbar & Table Area */}
      <div className="space-y-3">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <h2 className="text-xs font-semibold text-primary ">
              Scans
            </h2>
            {sessionsPage && (
              <Badge variant="neutral" size="sm">
                {formatNumber(sessionsPage.totalCount)} total
              </Badge>
            )}
          </div>

          {/* Filters */}
          <div className="flex items-center gap-2 text-xs">
            <div className="flex items-center gap-1.5">
              <HardDrive className="w-3.5 h-3.5 text-muted" />
              <select
                value={filterDriveId || 'ALL'}
                onChange={(e) => handleFilterDrive(e.target.value)}
                className="bg-panel border border-border rounded px-2 py-1 text-xs text-primary focus:outline-none focus:border-accent"
              >
                <option value="ALL">All drives</option>
                {drives.map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.name} ({d.driveLetter || d.mountPoint})
                  </option>
                ))}
              </select>
            </div>

            <select
              value={filterStatus || 'ALL'}
              onChange={(e) => handleFilterStatus(e.target.value)}
              className="bg-panel border border-border rounded px-2 py-1 text-xs text-primary focus:outline-none focus:border-accent"
            >
              <option value="ALL">Any status</option>
              <option value="completed">Completed</option>
              <option value="completed_with_errors">With skipped items</option>
              <option value="interrupted">Interrupted</option>
              <option value="cancelled">Cancelled</option>
            </select>

            {/* Pagination Controls */}
            {sessionsPage && sessionsPage.totalPages > 1 && (
              <div className="flex items-center gap-1 ml-2">
                <span className="text-muted tabular-nums text-2xs mr-1">
                  {currentPage} / {sessionsPage.totalPages}
                </span>
                <Button
                  size="sm"
                  variant="outline"
                  icon={<ChevronLeft className="w-3 h-3" />}
                  onClick={() => handlePageChange(currentPage - 1)}
                  disabled={currentPage <= 1}
                />
                <Button
                  size="sm"
                  variant="outline"
                  icon={<ChevronRight className="w-3 h-3" />}
                  onClick={() => handlePageChange(currentPage + 1)}
                  disabled={currentPage >= sessionsPage.totalPages}
                />
              </div>
            )}
          </div>
        </div>

        <DataTable
          columns={columns}
          data={sessionsPage?.items || []}
          emptyMessage="Your finished scans appear here."
        />
      </div>

      {/* 5. Session Details Modal */}
      {selectedSessionDetails && (
        <Modal
          isOpen={true}
          onClose={clearSelectedSession}
          title="Scan details"
          description={selectedSessionDetails.session.rootPath}
          maxWidth="lg"
          footer={
            <div className="flex items-center justify-between w-full">
              <div className="flex items-center gap-2">
                <button
                  onClick={() => {
                    setBaselineSessionId(selectedSessionDetails.session.id);
                    clearSelectedSession();
                  }}
                  className="px-2.5 py-1 text-xs tabular-nums bg-elevated hover:bg-accent hover:text-on-accent rounded border border-border text-secondary transition-colors"
                >
                  Set as Baseline (A)
                </button>
                <button
                  onClick={() => {
                    setTargetSessionId(selectedSessionDetails.session.id);
                    clearSelectedSession();
                  }}
                  className="px-2.5 py-1 text-xs tabular-nums bg-elevated hover:bg-warning hover:text-black rounded border border-border text-secondary transition-colors"
                >
                  Set as Target (B)
                </button>
              </div>
              <Button variant="ghost" onClick={clearSelectedSession}>
                Close
              </Button>
            </div>
          }
        >
          <div className="space-y-4">
            {/* Overview Stats */}
            <div className="grid grid-cols-3 gap-2 text-xs">
              <div className="p-2.5 bg-elevated border border-border rounded">
                <span className="text-muted block text-3xs ">Total size</span>
                <span className="font-semibold tabular-nums text-primary text-sm mt-0.5 block">
                  {formatBytes(selectedSessionDetails.session.totalBytes)}
                </span>
              </div>
              <div className="p-2.5 bg-elevated border border-border rounded">
                <span className="text-muted block text-3xs ">Files</span>
                <span className="font-semibold tabular-nums text-primary text-sm mt-0.5 block">
                  {formatNumber(selectedSessionDetails.session.totalFiles)}
                </span>
              </div>
              <div className="p-2.5 bg-elevated border border-border rounded">
                <span className="text-muted block text-3xs ">Status</span>
                <div className="mt-1">{getStatusBadge(selectedSessionDetails.session.status)}</div>
              </div>
            </div>

            {/* Category Breakdown */}
            <div className="space-y-2">
              <h3 className="text-xs font-semibold text-primary ">
                Category Distribution
              </h3>
              <div className="space-y-1.5">
                {selectedSessionDetails.categories.map((c) => (
                  <div key={c.category} className="p-2 bg-elevated border border-border rounded text-xs space-y-1">
                    <div className="flex justify-between items-center">
                      <span className="font-medium text-primary capitalize">{categoryLabel(c.category)}</span>
                      <div className="tabular-nums text-secondary flex items-center gap-2">
                        <span>{formatBytes(c.totalBytes)}</span>
                        <span className="text-muted">({c.percentageBytes.toFixed(1)}%)</span>
                      </div>
                    </div>
                    <div className="w-full bg-panel h-1.5 rounded overflow-hidden">
                      <div
                        className="bg-accent h-full rounded"
                        style={{ width: `${Math.min(c.percentageBytes, 100)}%` }}
                      />
                    </div>
                  </div>
                ))}
              </div>
            </div>

            {/* Top Directories */}
            {selectedSessionDetails.topDirectories.length > 0 && (
              <div className="space-y-2">
                <h3 className="text-xs font-semibold text-primary ">
                  Largest Directories
                </h3>
                <div className="border border-border rounded overflow-hidden">
                  <table className="w-full text-left text-xs">
                    <thead className="bg-elevated text-muted border-b border-border">
                      <tr>
                        <th className="px-3 py-1.5">Directory</th>
                        <th className="px-3 py-1.5">Files</th>
                        <th className="px-3 py-1.5">Size</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-border">
                      {selectedSessionDetails.topDirectories.map((dir) => (
                        <tr key={dir.path} className="hover:bg-elevated/40">
                          <td className="px-3 py-1.5 tabular-nums text-primary truncate max-w-xs" title={dir.path}>
                            {dir.name || dir.path}
                          </td>
                          <td className="px-3 py-1.5 tabular-nums text-secondary">{formatNumber(dir.fileCount)}</td>
                          <td className="px-3 py-1.5 tabular-nums text-accent font-medium">
                            {formatBytes(dir.totalSizeBytes)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            )}
          </div>
        </Modal>
      )}

      {/* 6. Snapshot Creation Modal */}
      <Modal
        isOpen={isSnapshotModalOpen}
        onClose={() => setIsSnapshotModalOpen(false)}
        title="Save a snapshot"
        description="Saves today's totals so you can compare them later."
        maxWidth="md"
        footer={
          <div className="flex items-center justify-end gap-2">
            <Button variant="ghost" onClick={() => setIsSnapshotModalOpen(false)}>
              Cancel
            </Button>
            <Button
              variant="primary"
              icon={<Plus className="w-3.5 h-3.5" />}
              onClick={handleCreateSnapshot}
              disabled={!snapshotLabel.trim()}
            >
              Save Snapshot
            </Button>
          </div>
        }
      >
        <div className="space-y-3">
          <div className="space-y-1">
            <label className="text-xs font-medium text-secondary">Drive</label>
            <select
              value={snapshotDriveId}
              onChange={(e) => setSnapshotDriveId(e.target.value)}
              className="w-full bg-elevated border border-border rounded px-3 py-2 text-xs text-primary focus:outline-none focus:border-accent"
            >
              {drives.map((d) => (
                <option key={d.id} value={d.id}>
                  {d.name} ({d.driveLetter || d.mountPoint})
                </option>
              ))}
            </select>
          </div>

          <div className="space-y-1">
            <label className="text-xs font-medium text-secondary">Name</label>
            <input
              type="text"
              value={snapshotLabel}
              onChange={(e) => setSnapshotLabel(e.target.value)}
              placeholder="e.g. Pre-cleanup baseline or Weekly Snapshot"
              className="w-full bg-elevated border border-border rounded px-3 py-2 text-xs text-primary focus:outline-none focus:border-accent font-sans"
            />
          </div>
        </div>
      </Modal>

      {/* 7. Session Deletion Confirmation Modal */}
      <Modal
        isOpen={Boolean(pendingDeleteSessionId)}
        onClose={() => setPendingDeleteSessionId(null)}
        title="Delete this scan?"
        description="Removes this scan from your history. Your files are not touched."
        maxWidth="sm"
        footer={
          <div className="flex items-center justify-end gap-2">
            <Button variant="ghost" onClick={() => setPendingDeleteSessionId(null)}>
              Cancel
            </Button>
            <Button
              variant="danger"
              icon={<Trash2 className="w-3.5 h-3.5" />}
              onClick={async () => {
                if (pendingDeleteSessionId) {
                  await deleteSession(pendingDeleteSessionId);
                  setPendingDeleteSessionId(null);
                }
              }}
            >
              Delete Session
            </Button>
          </div>
        }
      >
        <p className="text-xs text-secondary leading-relaxed">
          Permanently purge indexed records for session{' '}
          <code className="tabular-nums text-primary font-semibold">
            {pendingDeleteSessionId?.slice(0, 8)}
          </code>
          ? Files on disk are unaffected.
        </p>
      </Modal>
    </div>
  );
};
