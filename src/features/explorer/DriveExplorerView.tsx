import React, { useEffect, useRef, useState } from 'react';
import { ExportMenu } from '../../components/common/ExportMenu';
import { useDriveStore } from '../../stores/driveStore';
import { useShallow } from 'zustand/react/shallow';
import { useScanStore } from '../../stores/scanStore';
import { useVisualizationStore } from '../../stores/visualizationStore';
import { useUIStore } from '../../stores/uiStore';
import { PageHeader } from '../../components/common/PageHeader';
import { Tabs } from '../../components/common/Tabs';
import { Card } from '../../components/common/Card';
import { Button } from '../../components/common/Button';
import { Badge } from '../../components/common/Badge';
import { DataTable } from '../../components/common/DataTable';
import { TreemapChart } from '../../components/visualizations/TreemapChart';
import { SunburstChart } from '../../components/visualizations/SunburstChart';
import { StorageAnalyticsDashboard } from '../../components/visualizations/StorageAnalyticsDashboard';
import { useRefresh } from '../../utils/refresh';
import { formatBytes, formatNumber } from '../../utils/formatters';
import type { ColumnDef } from '@tanstack/react-table';
import type { ScanFileItem } from '../../types/bindings';
import {
  File,
  Play,
  FolderTree,
  ChevronLeft,
  ChevronRight as ChevronRightIcon,
  ArrowUpDown,
  FileCode,
  Archive,
  Image,
  Video,
  Music,
} from 'lucide-react';

export const DriveExplorerView: React.FC = () => {
  const { drives, selectedDriveId } = useDriveStore();
  const selectedDrive = drives.find((d) => d.id === selectedDriveId) || drives[0];

  const [viewMode, setViewMode] = useState<'treemap' | 'sunburst' | 'analytics' | 'table'>('treemap');
  const [fileScope, setFileScope] = useState<'auto' | 'all' | 'folder'>('auto');
  const { requestedExplorerView, setRequestedExplorerView } = useUIStore();

  const {
    openScanModal,
    filePage,
    currentPage,
    pageSize,
    sortBy,
    sortDesc,
    isLoadingFiles,
    fetchScanFiles,
    activeSessionId,
    summary,
  } = useScanStore(
    useShallow((state) => ({
      openScanModal: state.openScanModal,
      filePage: state.filePage,
      currentPage: state.currentPage,
      pageSize: state.pageSize,
      sortBy: state.sortBy,
      sortDesc: state.sortDesc,
      isLoadingFiles: state.isLoadingFiles,
      fetchScanFiles: state.fetchScanFiles,
      // A running scan is incomplete, so the last complete one stays on screen.
      activeSessionId: state.isScanning ? null : state.activeSessionId,
      summary: state.summary,
    })),
  );

  const {
    tree,
    isLoadingTree,
    currentSessionId,
    sessionRootPath,
    currentRootPath,
    breadcrumbs,
    maxDepth,
    error: vizError,
    fetchTree,
    drillDown,
    navigateUp,
    resetDrilldown,
    setMaxDepth,
  } = useVisualizationStore();

  useEffect(() => {
    if (requestedExplorerView) {
      setViewMode(requestedExplorerView);
      if (requestedExplorerView === 'table') {
        setFileScope('all');
      }
      setRequestedExplorerView(null);
    }
  }, [requestedExplorerView, setRequestedExplorerView]);

  // Folder another screen or the search sent the user to. A new object opens the same path again.
  const requestedPath = useUIStore((state) => state.requestedExplorerPath);
  const [start, setStart] = useState({ path: requestedPath });
  const isFirst = useRef(true);
  useEffect(() => {
    if (requestedPath) {
      useUIStore.getState().setRequestedExplorerPath(null);
      if (!isFirst.current) setStart({ path: requestedPath });
    }
    isFirst.current = false;
  }, [requestedPath]);
  useEffect(() => {
    let current = true;
    void fetchTree(activeSessionId || undefined, undefined).then(() => {
      if (current && start.path) return drillDown(start.path);
    });
    return () => {
      current = false;
    };
  }, [fetchTree, drillDown, activeSessionId, start]);

  const effectiveParentPath =
    fileScope === 'all'
      ? undefined
      : fileScope === 'folder'
      ? currentRootPath || undefined
      : !currentRootPath || currentRootPath === sessionRootPath
      ? undefined
      : currentRootPath;

  useEffect(() => {
    const targetSid = currentSessionId || activeSessionId || undefined;
    fetchScanFiles(targetSid, 1, pageSize, effectiveParentPath, sortBy, sortDesc);
  }, [currentSessionId, effectiveParentPath, activeSessionId, pageSize, sortBy, sortDesc, fetchScanFiles]);

  useRefresh(async (change) => {
    // A finished scan already opens here, because it becomes the active one.
    if (change !== 'deleted') return;
    await drillDown(currentRootPath ?? '');
    // The open folder itself was deleted.
    if (useVisualizationStore.getState().error) await resetDrilldown();
    void fetchScanFiles(currentSessionId || undefined, currentPage, pageSize, effectiveParentPath, sortBy, sortDesc);
  });

  const getFileCategoryIcon = (ext: string | null) => {
    if (!ext) return <File className="w-3.5 h-3.5 text-secondary flex-shrink-0" />;
    const lower = ext.toLowerCase();
    if (['png', 'jpg', 'jpeg', 'gif', 'svg', 'webp', 'bmp'].includes(lower)) {
      return <Image className="w-3.5 h-3.5 text-accent flex-shrink-0" />;
    }
    if (['mp4', 'mkv', 'mov', 'avi', 'wmv'].includes(lower)) {
      return <Video className="w-3.5 h-3.5 text-warning flex-shrink-0" />;
    }
    if (['mp3', 'wav', 'flac', 'aac', 'ogg'].includes(lower)) {
      return <Music className="w-3.5 h-3.5 text-success flex-shrink-0" />;
    }
    if (['zip', 'tar', 'gz', '7z', 'rar', 'bz2'].includes(lower)) {
      return <Archive className="w-3.5 h-3.5 text-warning flex-shrink-0" />;
    }
    if (['ts', 'tsx', 'js', 'jsx', 'rs', 'py', 'json', 'toml', 'sql'].includes(lower)) {
      return <FileCode className="w-3.5 h-3.5 text-accent flex-shrink-0" />;
    }
    return <File className="w-3.5 h-3.5 text-secondary flex-shrink-0" />;
  };

  const formatTimestamp = (ts: number | null) => {
    if (!ts) return '—';
    try {
      return new Date(ts * 1000).toLocaleString(undefined, {
        dateStyle: 'short',
        timeStyle: 'short',
      });
    } catch {
      return '—';
    }
  };

  const handleSortChange = (newSortBy: string) => {
    const isSame = sortBy === newSortBy;
    const nextDesc = isSame ? !sortDesc : true;
    fetchScanFiles(
      currentSessionId || activeSessionId || undefined,
      1,
      pageSize,
      effectiveParentPath,
      newSortBy,
      nextDesc
    );
  };

  const handlePageChange = (newPage: number) => {
    fetchScanFiles(
      currentSessionId || activeSessionId || undefined,
      newPage,
      pageSize,
      effectiveParentPath,
      sortBy,
      sortDesc
    );
  };

  const columns: ColumnDef<ScanFileItem>[] = [
    {
      accessorKey: 'name',
      header: 'Name',
      cell: ({ row }) => (
        <div className="flex items-center gap-2 max-w-[280px]">
          {getFileCategoryIcon(row.original.extension)}
          <span className="font-sans font-medium text-primary truncate" title={row.original.path}>
            {row.original.name}
          </span>
          {row.original.isHidden && (
            <Badge variant="warning" size="sm">
              Hidden
            </Badge>
          )}
          {row.original.isSystem && (
            <Badge variant="danger" size="sm">
              System
            </Badge>
          )}
        </div>
      ),
    },
    {
      accessorKey: 'extension',
      header: 'Type',
      cell: ({ getValue }) => {
        const ext = getValue() as string | null;
        return ext ? (
          <Badge variant="neutral" size="sm">
            .{ext.toLowerCase()}
          </Badge>
        ) : (
          <span className="text-muted text-xs">—</span>
        );
      },
    },
    {
      accessorKey: 'sizeBytes',
      enableSorting: false,
      header: () => (
        <button
          onClick={() => handleSortChange('size')}
          className="flex items-center gap-1 hover:text-primary transition-colors text-xs font-semibold"
        >
          <span>Size</span>
          <ArrowUpDown className="w-3 h-3 text-muted" />
        </button>
      ),
      cell: ({ getValue }) => (
        <span className="tabular-nums text-accent font-medium text-xs">
          {formatBytes(Number(getValue()))}
        </span>
      ),
    },
    {
      accessorKey: 'path',
      header: 'Location',
      cell: ({ getValue }) => (
        <span
          className="text-secondary tabular-nums text-2xs truncate block max-w-[260px]"
          title={String(getValue())}
        >
          {String(getValue())}
        </span>
      ),
    },
    {
      accessorKey: 'modifiedAt',
      enableSorting: false,
      header: () => (
        <button
          onClick={() => handleSortChange('modified')}
          className="flex items-center gap-1 hover:text-primary transition-colors text-xs font-semibold"
        >
          <span>Modified</span>
          <ArrowUpDown className="w-3 h-3 text-muted" />
        </button>
      ),
      cell: ({ getValue }) => (
        <span className="text-muted text-xs tabular-nums">
          {formatTimestamp(getValue() as number | null)}
        </span>
      ),
    },
  ];

  const hasFiles = filePage && filePage.items.length > 0;

  return (
    <div className="space-y-5">
      <PageHeader
        title="Drive Explorer"
        description={
          summary
            ? `${formatNumber(summary.totalFiles)} files, ${formatBytes(summary.totalBytes)}`
            : 'Open any folder to see what is inside it.'
        }
      >
        <ExportMenu />
        {selectedDrive && (
          <Button variant="outline" onClick={() => useDriveStore.getState().openDetailModal(selectedDrive.id)}>
            Drive details
          </Button>
        )}
        <Button
          variant="primary"
          icon={<Play className="w-3.5 h-3.5" />}
          onClick={() => openScanModal(selectedDrive?.mountPoint || '/', selectedDrive?.id)}
        >
          Scan
        </Button>
      </PageHeader>

      <Tabs
        tabs={[
          { id: 'treemap', label: 'Treemap' },
          { id: 'sunburst', label: 'Sunburst' },
          { id: 'analytics', label: 'Breakdown' },
          { id: 'table', label: 'Files' },
        ]}
        activeTab={viewMode}
        onChange={(id) => setViewMode(id as typeof viewMode)}
      />

      {vizError && (
        <div className="rounded bg-danger-muted px-4 py-3 text-xs text-danger">{vizError}</div>
      )}

      {(viewMode === 'treemap' || viewMode === 'sunburst') &&
        (tree ? (
          // Keep the current chart on screen while the next folder loads.
          <div className={`transition-opacity duration-200 ${isLoadingTree ? 'opacity-60' : ''}`}>
            {viewMode === 'treemap' ? (
              <TreemapChart
                data={tree}
                onDrillDown={drillDown}
                onNavigateUp={navigateUp}
                onReset={resetDrilldown}
                breadcrumbs={breadcrumbs}
                maxDepth={maxDepth}
                onSetMaxDepth={setMaxDepth}
              />
            ) : (
              <SunburstChart
                data={tree}
                onDrillDown={drillDown}
                onNavigateUp={navigateUp}
                onReset={resetDrilldown}
                breadcrumbs={breadcrumbs}
              />
            )}
          </div>
        ) : (
          <Card padding="lg" className="py-16 text-center">
            <h3 className="text-sm font-semibold">{isLoadingTree ? 'Loading folders' : 'Nothing to show yet'}</h3>
            {!isLoadingTree && (
              <p className="mt-1 text-xs text-secondary">Scan this drive to see its folders here.</p>
            )}
          </Card>
        ))}

      {viewMode === 'analytics' && <StorageAnalyticsDashboard />}

      {viewMode === 'table' && (
        <div className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-xs font-semibold text-primary ">
                Files
              </h2>
              {filePage && (
                <Badge variant="neutral" size="sm">
                  {formatNumber(filePage.totalCount)} files
                </Badge>
              )}
              {filePage && filePage.smallFileCount > 0 && (
                <span className="text-2xs text-muted">
                  + {formatNumber(filePage.smallFileCount)} under 1 MB (
                  {formatBytes(filePage.smallFileBytes)} total)
                </span>
              )}
              {currentRootPath && (
                <div className="flex items-center gap-1 ml-1 bg-elevated border border-border rounded p-0.5 text-2xs">
                  <button
                    type="button"
                    onClick={() => setFileScope('all')}
                    className={`px-2 py-0.5 rounded transition-colors ${
                      effectiveParentPath === undefined
                        ? 'bg-accent text-on-accent font-medium'
                        : 'text-secondary hover:text-primary'
                    }`}
                  >
                    All files
                  </button>
                  <button
                    type="button"
                    onClick={() => setFileScope('folder')}
                    className={`px-2 py-0.5 rounded transition-colors truncate max-w-[200px] ${
                      effectiveParentPath !== undefined
                        ? 'bg-accent text-on-accent font-medium'
                        : 'text-secondary hover:text-primary'
                    }`}
                    title={`Filter to direct files in ${currentRootPath}`}
                  >
                    Folder: {currentRootPath}
                  </button>
                </div>
              )}
            </div>

            {hasFiles && (
              <div className="flex items-center gap-2 text-xs">
                <span className="text-muted tabular-nums text-2xs">
                  Page {currentPage} of {filePage.totalPages || 1}
                </span>
                <div className="flex items-center gap-1">
                  <Button
                    size="sm"
                    variant="outline"
                    icon={<ChevronLeft className="w-3 h-3" />}
                    onClick={() => handlePageChange(currentPage - 1)}
                    disabled={currentPage <= 1 || isLoadingFiles}
                  >
                    Prev
                  </Button>
                  <Button
                    size="sm"
                    variant="outline"
                    icon={<ChevronRightIcon className="w-3 h-3" />}
                    onClick={() => handlePageChange(currentPage + 1)}
                    disabled={currentPage >= (filePage?.totalPages || 1) || isLoadingFiles}
                  >
                    Next
                  </Button>
                </div>
              </div>
            )}
          </div>

          {!hasFiles && !isLoadingFiles && effectiveParentPath ? (
            <Card padding="lg" className="text-center py-8 space-y-3">
              <FolderTree className="w-7 h-7 text-muted mx-auto" />
              <div className="space-y-1">
                <h3 className="text-sm font-semibold text-primary">
                  {filePage?.smallFileCount
                    ? `Only small files in ${effectiveParentPath}`
                    : `No direct files in ${effectiveParentPath}`}
                </h3>
                <p className="text-xs text-muted max-w-md mx-auto">
                  {filePage?.smallFileCount
                    ? `${formatNumber(filePage.smallFileCount)} files under 1 MB, ${formatBytes(filePage.smallFileBytes)} in total. They are counted but not listed one by one.`
                    : 'This folder only holds other folders.'}
                </p>
              </div>
              <Button size="sm" variant="primary" onClick={() => setFileScope('all')}>
                Show all files
              </Button>
            </Card>
          ) : (
            <DataTable
              columns={columns}
              getPath={(row) => row.path}
              data={filePage?.items || []}
              emptyMessage={
                isLoadingFiles
                  ? 'Loading files'
                  : 'Scan this drive to list its files.'
              }
            />
          )}
        </div>
      )}
    </div>
  );
};
