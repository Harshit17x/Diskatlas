import React, { useEffect, useState } from 'react';
import { driveName, useDriveStore } from '../../stores/driveStore';
import { PageHeader } from '../../components/common/PageHeader';
import { SessionSelect } from '../../components/common/SessionSelect';
import { categoryColor, categoryLabel } from '../../utils/categories';
import { Card } from '../../components/common/Card';
import { Button } from '../../components/common/Button';
import { Badge } from '../../components/common/Badge';
import { Tabs } from '../../components/common/Tabs';
import { DataTable } from '../../components/common/DataTable';
import { Modal } from '../../components/common/Modal';
import type { ColumnDef } from '@tanstack/react-table';
import type { ScanFileItem, LargeFileItem, UnknownStorageItem } from '../../types/bindings';
import { useAnalysisStore } from '../../stores/analysisStore';
import { useHistoryStore } from '../../stores/historyStore';
import { useAdvancedAnalysisStore } from '../../stores/advancedAnalysisStore';
import { useRefresh } from '../../utils/refresh';
import { LoadError } from '../../components/common/LoadError';
import { formatBytes, formatNumber } from '../../utils/formatters';
import {
  Film,
  FileText,
  Terminal,
  Box,
  Archive,
  RotateCw,
  Server,
  Compass,
  Cloud,
  Gamepad2,
  Shield,
  Cpu,
  EyeOff,
  HelpCircle,
  Clock,
  Music,
  Image,
  ChevronLeft,
  ChevronRight,
  Plus,
  Trash2,
  FolderTree,
} from 'lucide-react';

export const StorageAnalysisView: React.FC = () => {
  const drives = useDriveStore((s) => s.drives);
  const [activeTab, setActiveTab] = useState('categories');
  const [isOverrideModalOpen, setIsOverrideModalOpen] = useState(false);
  const [overridePattern, setOverridePattern] = useState('');
  const [overrideCategory, setOverrideCategory] = useState('developer');
  const [overrideSubcategory, setOverrideSubcategory] = useState('');

  const {
    activeProfile,
    selectedCategory,
    categoryFilePage,
    currentPage,
    pageSize,
    overrides,
    isLoading,
    isLoadingFiles,
    fetchAnalysis,
    runClassification,
    fetchCategoryFiles,
    selectCategory,
    fetchOverrides,
    addOverride,
    deleteOverride,
    error: loadError,
  } = useAnalysisStore();

  const { fetchSessions } = useHistoryStore();

  const {
    largeFiles,
    largeFilesLoading,
    largeFilesQuery,
    setLargeFilesQuery,
    fetchLargeFiles,
    unknownStorage,
    unknownStorageLoading,
    fetchUnknownStorage,
    error: listError,
  } = useAdvancedAnalysisStore();

  useEffect(() => {
    fetchSessions(1, 20);
    fetchOverrides();
    fetchAnalysis();
  }, [fetchSessions, fetchOverrides, fetchAnalysis]);

  useEffect(() => {
    if (activeTab === 'large_files') {
      fetchLargeFiles(activeProfile?.sessionId);
    } else if (activeTab === 'unknown') {
      fetchUnknownStorage(activeProfile?.sessionId);
    }
  }, [activeTab, activeProfile?.sessionId, fetchLargeFiles, fetchUnknownStorage]);

  const reload = (sessionId?: string) => {
    void fetchAnalysis(sessionId);
    if (activeTab === 'large_files') void fetchLargeFiles(sessionId);
    if (activeTab === 'unknown') void fetchUnknownStorage(sessionId);
    if (selectedCategory) void fetchCategoryFiles(sessionId, selectedCategory);
  };
  useRefresh((change) => reload(change === 'deleted' ? activeProfile?.sessionId : undefined));

  const handleSelectSession = (sid: string) => {
    selectCategory(null);
    fetchAnalysis(sid || undefined);
    if (activeTab === 'large_files') {
      fetchLargeFiles(sid || undefined);
    } else if (activeTab === 'unknown') {
      fetchUnknownStorage(sid || undefined);
    }
  };

  const handleAddOverride = async () => {
    if (overridePattern.trim()) {
      await addOverride(overridePattern.trim(), overrideCategory, overrideSubcategory.trim() || undefined);
      setIsOverrideModalOpen(false);
      setOverridePattern('');
      setOverrideSubcategory('');
      if (activeProfile?.sessionId) {
        runClassification(activeProfile.sessionId);
      }
    }
  };

  const getCategoryIcon = (id: string) => {
    switch (id) {
      case 'os':
        return <Server className="w-4 h-4 text-accent" />;
      case 'applications':
        return <Box className="w-4 h-4 text-primary" />;
      case 'developer':
        return <Terminal className="w-4 h-4 text-warning" />;
      case 'temporary':
        return <Clock className="w-4 h-4 text-danger" />;
      case 'documents':
        return <FileText className="w-4 h-4 text-success" />;
      case 'images':
        return <Image className="w-4 h-4 text-accent" />;
      case 'videos':
        return <Film className="w-4 h-4 text-warning" />;
      case 'audio':
        return <Music className="w-4 h-4 text-success" />;
      case 'archives':
        return <Archive className="w-4 h-4 text-danger" />;
      case 'browsers':
        return <Compass className="w-4 h-4 text-accent" />;
      case 'cloud':
        return <Cloud className="w-4 h-4 text-accent" />;
      case 'gaming':
        return <Gamepad2 className="w-4 h-4 text-warning" />;
      case 'backups':
        return <Shield className="w-4 h-4 text-success" />;
      case 'vm_emulators':
        return <Cpu className="w-4 h-4 text-accent" />;
      case 'hidden':
        return <EyeOff className="w-4 h-4 text-muted" />;
      default:
        return <HelpCircle className="w-4 h-4 text-muted" />;
    }
  };

  const getConfidenceBadge = (confidence: number) => {
    if (confidence >= 0.85) {
      return <Badge variant="success" size="sm">{(confidence * 100).toFixed(0)}% sure</Badge>;
    }
    if (confidence >= 0.6) {
      return <Badge variant="accent" size="sm">{(confidence * 100).toFixed(0)}% sure</Badge>;
    }
    return <Badge variant="neutral" size="sm">{(confidence * 100).toFixed(0)}% sure</Badge>;
  };

  const fileColumns: ColumnDef<ScanFileItem>[] = [
    {
      accessorKey: 'name',
      header: 'Name',
      cell: ({ row }) => (
        <span className="font-sans font-medium text-primary truncate block max-w-xs" title={row.original.path}>
          {row.original.name}
        </span>
      ),
    },
    {
      accessorKey: 'extension',
      header: 'Ext',
      cell: ({ getValue }) => {
        const ext = getValue() as string | null;
        return ext ? (
          <Badge variant="neutral" size="sm">.{ext.toLowerCase()}</Badge>
        ) : (
          <span className="text-muted text-xs">—</span>
        );
      },
    },
    {
      accessorKey: 'sizeBytes',
      header: 'Size',
      cell: ({ getValue }) => (
        <span className="tabular-nums text-accent font-medium text-xs">
          {formatBytes(Number(getValue()))}
        </span>
      ),
    },
    {
      accessorKey: 'path',
      header: 'Full Location',
      cell: ({ getValue }) => (
        <span className="tabular-nums text-secondary text-2xs truncate block max-w-md" title={String(getValue())}>
          {String(getValue())}
        </span>
      ),
    },
  ];

  const largeFileColumns: ColumnDef<LargeFileItem>[] = [
    {
      accessorKey: 'name',
      header: 'Name',
      cell: ({ row }) => (
        <span className="font-sans font-medium text-primary truncate block max-w-xs" title={row.original.path}>
          {row.original.name}
        </span>
      ),
    },
    {
      accessorKey: 'extension',
      header: 'Ext',
      cell: ({ getValue }) => {
        const ext = getValue() as string | null;
        return ext ? (
          <Badge variant="neutral" size="sm">.{ext.toLowerCase()}</Badge>
        ) : (
          <span className="text-muted text-xs">—</span>
        );
      },
    },
    {
      accessorKey: 'sizeBytes',
      header: 'Size',
      cell: ({ getValue }) => (
        <span className="tabular-nums text-accent font-semibold text-xs">
          {formatBytes(Number(getValue()))}
        </span>
      ),
    },
    {
      accessorKey: 'category',
      header: 'Category',
      cell: ({ getValue }) => {
        const cat = (getValue() as string | null) || 'unknown';
        return <Badge variant="accent" size="sm">{cat}</Badge>;
      },
    },
    {
      accessorKey: 'path',
      header: 'Full Location',
      cell: ({ getValue }) => (
        <span className="tabular-nums text-secondary text-2xs truncate block max-w-md" title={String(getValue())}>
          {String(getValue())}
        </span>
      ),
    },
  ];

  const unknownDirColumns: ColumnDef<UnknownStorageItem>[] = [
    {
      accessorKey: 'path',
      header: 'Directory Location',
      cell: ({ row }) => (
        <span className="tabular-nums text-primary text-xs truncate block max-w-sm" title={row.original.path}>
          {row.original.path}
        </span>
      ),
    },
    {
      accessorKey: 'fileCount',
      header: 'Unclassified Files',
      cell: ({ getValue }) => <span className="tabular-nums text-secondary text-xs">{formatNumber(Number(getValue()))}</span>,
    },
    {
      accessorKey: 'sizeBytes',
      header: 'Unclassified Size',
      cell: ({ getValue }) => (
        <span className="tabular-nums text-warning font-semibold text-xs">
          {formatBytes(Number(getValue()))}
        </span>
      ),
    },
    {
      accessorKey: 'confidence',
      header: 'Avg Confidence',
      cell: ({ getValue }) => getConfidenceBadge(Number(getValue())),
    },
    {
      id: 'action',
      header: () => <span className="text-right block">Action</span>,
      cell: ({ row }) => (
        <div className="text-right">
          <Button
            size="sm"
            variant="outline"
            onClick={() => {
              setOverridePattern(row.original.path);
              setIsOverrideModalOpen(true);
            }}
          >
            Create Rule
          </Button>
        </div>
      ),
    },
  ];

  const unknownFileColumns: ColumnDef<UnknownStorageItem>[] = [
    {
      accessorKey: 'path',
      header: 'File Location',
      cell: ({ row }) => (
        <span className="tabular-nums text-primary text-xs truncate block max-w-md" title={row.original.path}>
          {row.original.path}
        </span>
      ),
    },
    {
      accessorKey: 'extension',
      header: 'Ext',
      cell: ({ getValue }) => {
        const ext = getValue() as string | null;
        return ext ? <Badge variant="neutral" size="sm">.{ext.toLowerCase()}</Badge> : <span className="text-muted text-xs">—</span>;
      },
    },
    {
      accessorKey: 'sizeBytes',
      header: 'Size',
      cell: ({ getValue }) => (
        <span className="tabular-nums text-accent font-semibold text-xs">
          {formatBytes(Number(getValue()))}
        </span>
      ),
    },
    {
      accessorKey: 'confidence',
      header: 'Confidence',
      cell: ({ getValue }) => getConfidenceBadge(Number(getValue())),
    },
    {
      id: 'action',
      header: () => <span className="text-right block">Action</span>,
      cell: ({ row }) => (
        <div className="text-right">
          <Button
            size="sm"
            variant="outline"
            onClick={() => {
              setOverridePattern(row.original.path);
              setIsOverrideModalOpen(true);
            }}
          >
            Create Rule
          </Button>
        </div>
      ),
    },
  ];

  return (
    <div className="space-y-5">
      {/* 1. Header & Controls */}
      <PageHeader
        title="Storage Analysis"
        description="What your files are, sorted into 16 types."
      >
          <SessionSelect value={activeProfile?.sessionId} onChange={handleSelectSession} />

          {activeProfile && (
            <Button
              variant="outline"
              size="sm"
              icon={<RotateCw className="w-3.5 h-3.5" />}
              onClick={() => runClassification(activeProfile.sessionId)}
              disabled={isLoading}
              title="Sort the files again"
            >
              Sort again
            </Button>
          )}

          <Button
            variant="primary"
            size="sm"
            icon={<Plus className="w-3.5 h-3.5" />}
            onClick={() => setIsOverrideModalOpen(true)}
          >
            Add rule
          </Button>
      </PageHeader>

      <LoadError error={loadError ?? listError} onRetry={() => reload(activeProfile?.sessionId)} />

      {/* 3. Top Metrics Banner */}
      {activeProfile && (
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
          <Card padding="md">
            <span className="flex h-5 items-center gap-1.5 text-2xs font-medium text-secondary">Total size</span>
            <div className="text-xl font-semibold tabular-nums tracking-tight text-primary mt-1">
              {formatBytes(activeProfile.totalBytes)}
            </div>
            <span className="mt-1 block text-2xs text-muted tabular-nums">
              {activeProfile.classifiedPercent.toFixed(1)}% identified
            </span>
          </Card>

          <Card padding="md">
            <span className="flex h-5 items-center gap-1.5 text-2xs font-medium text-secondary">Files</span>
            <div className="text-xl font-semibold tabular-nums tracking-tight text-primary mt-1">
              {formatNumber(activeProfile.totalFiles)}
            </div>
            <span className="mt-1 block text-2xs text-muted tabular-nums">16 types</span>
          </Card>

          <Card padding="md">
            <span className="flex h-5 items-center gap-1.5 text-2xs font-medium text-secondary">Average confidence</span>
            <div className="text-xl font-semibold tabular-nums tracking-tight text-primary mt-1">
              {(activeProfile.overallConfidence * 100).toFixed(0)}%
            </div>
            <span className="mt-1 block text-2xs text-muted tabular-nums">How sure the sorting is</span>
          </Card>

          <Card padding="md">
            <span className="flex h-5 items-center gap-1.5 text-2xs font-medium text-secondary">Drive</span>
            <div className="text-xl font-semibold tabular-nums tracking-tight text-primary mt-1 truncate">
              {driveName(drives, activeProfile.driveId)}
            </div>
            <span className="mt-1 block text-2xs text-muted tabular-nums">From this scan</span>
          </Card>
        </div>
      )}

      {/* 4. Tabs Area */}
      <div className="space-y-3 pt-1">
        <Tabs
          tabs={[
            { id: 'categories', label: `Types (${activeProfile?.categories.length ?? 0})` },
            { id: 'large_files', label: 'Large files' },
            { id: 'unknown', label: 'Unclassified' },
            { id: 'drilldown', label: selectedCategory ? categoryLabel(selectedCategory) : 'Files by type' },
            { id: 'overrides', label: `Rules (${overrides.length})` },
          ]}
          activeTab={activeTab}
          onChange={setActiveTab}
        />

        {/* Tab 1: Categories Cards Grid */}
        {activeTab === 'categories' && (
          <div className="space-y-4">
            {!activeProfile ? (
              <Card padding="lg" className="text-center py-10 space-y-2">
                <FolderTree className="w-8 h-8 text-muted mx-auto" />
                <h3 className="text-sm font-semibold text-primary">No scan to show yet</h3>
                <p className="text-xs text-muted max-w-sm mx-auto">
                  Scan a drive, or pick an earlier scan above.
                </p>
              </Card>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                {activeProfile.categories.map((cat) => {
                  const isSelected = selectedCategory === cat.category;
                  return (
                    <Card
                      key={cat.category}
                      padding="md"
                      hoverEffect
                      selected={isSelected}
                      onClick={() => {
                        selectCategory(cat.category);
                        setActiveTab('drilldown');
                      }}
                      className="cursor-pointer space-y-3 flex flex-col justify-between"
                    >
                      <div>
                        <div className="flex items-center justify-between">
                          <div className="flex items-center gap-2">
                            <div className="p-1.5 rounded bg-elevated [&_svg]:text-secondary">
                              {getCategoryIcon(cat.category)}
                            </div>
                            <h3 className="text-xs font-semibold text-primary">{categoryLabel(cat.category)}</h3>
                          </div>
                          {cat.avgConfidence < 0.85 && getConfidenceBadge(cat.avgConfidence)}
                        </div>

                        <div className="mt-3">
                          <div className="text-lg font-semibold tabular-nums tracking-tight text-primary">
                            {formatBytes(cat.totalBytes)}
                          </div>
                          <div className="flex justify-between items-center text-2xs text-muted tabular-nums mt-0.5">
                            <span>{formatNumber(cat.fileCount)} files</span>
                            <span className="text-accent">{cat.percentageBytes.toFixed(1)}%</span>
                          </div>
                        </div>

                        {/* Progress Bar */}
                        <div className="w-full bg-elevated h-1.5 rounded-full overflow-hidden mt-3">
                          <div
                            className="anim-grow-x h-full rounded-full"
                            style={{ width: `${Math.min(cat.percentageBytes, 100)}%`, backgroundColor: categoryColor(cat.category) }}
                          />
                        </div>
                      </div>

                      {/* Subcategory & App Preview */}
                      <div className="pt-2 border-t border-border/60 text-2xs text-muted space-y-1">
                        {cat.subcategories.length > 0 ? (
                          <div className="truncate">
                            {cat.subcategories.map((s) => s.subcategory.replace(/_/g, ' ')).join(', ')}
                          </div>
                        ) : null}
                        {cat.topApps.length > 0 ? (
                          <div className="truncate">
                            <span className="text-secondary font-medium">Apps:</span> {cat.topApps.map((a) => a.appName).join(', ')}
                          </div>
                        ) : null}
                      </div>
                    </Card>
                  );
                })}
              </div>
            )}
          </div>
        )}

        {/* Tab 2: Large Files Analyzer */}
        {activeTab === 'large_files' && (
          <div className="space-y-3">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs">
              <div className="flex items-center gap-1.5 flex-wrap">
                <span className="text-muted font-medium mr-1">At least</span>
                {[
                  { label: '≥ 10 MB', bytes: 10485760 },
                  { label: '≥ 50 MB', bytes: 52428800 },
                  { label: '≥ 100 MB', bytes: 104857600 },
                  { label: '≥ 500 MB', bytes: 524288000 },
                  { label: '≥ 1 GB', bytes: 1073741824 },
                ].map((s) => (
                  <button
                    key={s.label}
                    onClick={() => {
                      setLargeFilesQuery({ minSizeBytes: s.bytes, page: 1 });
                      fetchLargeFiles(activeProfile?.sessionId);
                    }}
                    className={`px-2 py-0.5 rounded text-2xs tabular-nums transition-colors ${
                      largeFilesQuery.minSizeBytes === s.bytes
                        ? 'bg-accent text-on-accent font-medium'
                        : 'bg-elevated text-secondary hover:text-primary hover:bg-elevated/80'
                    }`}
                  >
                    {s.label}
                  </button>
                ))}
              </div>

              <div className="flex items-center gap-2">
                <input
                  type="text"
                  placeholder="Ext (e.g. mp4)"
                  value={largeFilesQuery.extension || ''}
                  onChange={(e) => setLargeFilesQuery({ extension: e.target.value, page: 1 })}
                  onKeyDown={(e) => e.key === 'Enter' && fetchLargeFiles(activeProfile?.sessionId)}
                  className="bg-panel border border-border rounded px-2 py-1 text-xs text-primary tabular-nums placeholder-muted focus:outline-none focus:border-accent w-28"
                />

                <select
                  value={largeFilesQuery.sortBy || 'size_desc'}
                  onChange={(e) => {
                    setLargeFilesQuery({ sortBy: e.target.value as any, page: 1 });
                    fetchLargeFiles(activeProfile?.sessionId);
                  }}
                  className="bg-panel border border-border rounded px-2 py-1 text-xs text-primary tabular-nums focus:outline-none focus:border-accent"
                >
                  <option value="size_desc">Largest first</option>
                  <option value="size_asc">Smallest first</option>
                  <option value="modified_desc">Newest first</option>
                  <option value="name_asc">Name A-Z</option>
                </select>

                <Button
                  size="sm"
                  variant="secondary"
                  icon={<RotateCw className={`w-3.5 h-3.5 ${largeFilesLoading ? 'animate-spin' : ''}`} />}
                  onClick={() => fetchLargeFiles(activeProfile?.sessionId)}
                >
                  Apply
                </Button>
              </div>
            </div>

            <div className="flex items-center justify-between text-xs text-muted">
              <span>
                Matching Items: <strong className="text-primary tabular-nums">{formatNumber(largeFiles?.totalItems ?? 0)}</strong> • Storage Total: <strong className="text-accent tabular-nums">{formatBytes(largeFiles?.totalBytes ?? 0)}</strong>
              </span>
              {largeFiles && largeFiles.totalPages > 1 && (
                <div className="flex items-center gap-1">
                  <span className="mr-2">Page {largeFiles.page} of {largeFiles.totalPages}</span>
                  <Button
                    size="sm"
                    variant="outline"
                    icon={<ChevronLeft className="w-3 h-3" />}
                    onClick={() => {
                      setLargeFilesQuery({ page: largeFiles.page - 1 });
                      fetchLargeFiles(activeProfile?.sessionId);
                    }}
                    disabled={largeFiles.page <= 1}
                  />
                  <Button
                    size="sm"
                    variant="outline"
                    icon={<ChevronRight className="w-3 h-3" />}
                    onClick={() => {
                      setLargeFilesQuery({ page: largeFiles.page + 1 });
                      fetchLargeFiles(activeProfile?.sessionId);
                    }}
                    disabled={largeFiles.page >= largeFiles.totalPages}
                  />
                </div>
              )}
            </div>

            <DataTable
              columns={largeFileColumns}
              getPath={(row) => row.path}
              data={largeFiles?.items || []}
              emptyMessage={largeFilesLoading ? 'Loading large files…' : 'No files match this filter.'}
            />
          </div>
        )}

        {/* Tab 3: Unknown Storage Analyzer */}
        {activeTab === 'unknown' && (
          <div className="space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <Card padding="md">
                <span className="flex h-5 items-center gap-1.5 text-2xs font-medium text-secondary">Unclassified</span>
                <div className="text-xl font-semibold tabular-nums tracking-tight text-primary mt-1">
                  {formatBytes(unknownStorage?.totalUnknownBytes ?? 0)}
                </div>
                <span className="mt-1 block text-2xs text-muted tabular-nums">{formatNumber(unknownStorage?.totalUnknownFiles ?? 0)} files</span>
              </Card>

              <Card padding="md">
                <span className="flex h-5 items-center gap-1.5 text-2xs font-medium text-secondary">Counted as unknown below</span>
                <div className="text-xl font-semibold tabular-nums tracking-tight text-primary mt-1">&lt; 60%</div>
                <span className="mt-1 block text-2xs text-muted">Needs your judgement</span>
              </Card>

              <Card padding="md">
                <span className="flex h-5 items-center gap-1.5 text-2xs font-medium text-secondary">Removal</span>
                <div className="text-xs font-semibold text-success mt-2">Never automatic</div>
                <span className="text-2xs text-muted">Unknown files are left alone</span>
              </Card>
            </div>

            {/* Top Unknown Directories Rollup */}
            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <h3 className="text-xs font-semibold text-primary ">
                  Top Unclassified Directories (Rollup)
                </h3>
                <span className="text-2xs text-muted">By folder</span>
              </div>
              <DataTable
                columns={unknownDirColumns}
                getPath={(row) => row.path}
                data={unknownStorage?.topUnknownDirectories || []}
                emptyMessage={unknownStorageLoading ? 'Loading folders…' : 'No unclassified folders.'}
              />
            </div>

            {/* Unknown Files Detailed List */}
            <div className="space-y-2 pt-2">
              <div className="flex items-center justify-between">
                <h3 className="text-xs font-semibold text-primary ">
                  Unclassified files
                </h3>
                <span className="text-2xs text-muted">Create a rule to give these a type</span>
              </div>
              <DataTable
                columns={unknownFileColumns}
                getPath={(row) => row.path}
                data={unknownStorage?.items || []}
                emptyMessage={unknownStorageLoading ? 'Loading files…' : 'No unclassified files.'}
              />
            </div>
          </div>
        )}

        {/* Tab 2: Path Drilldown Table */}
        {activeTab === 'drilldown' && (
          <div className="space-y-3">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <h2 className="text-xs font-semibold text-primary ">
                  {selectedCategory ? categoryLabel(selectedCategory) : 'Pick a type first'}
                </h2>
                {categoryFilePage && (
                  <Badge variant="neutral" size="sm">
                    {formatNumber(categoryFilePage.totalCount)} files
                    {categoryFilePage.smallFileCount > 0 &&
                      ` + ${formatNumber(categoryFilePage.smallFileCount)} under 1 MB`}
                  </Badge>
                )}
              </div>

              {categoryFilePage && categoryFilePage.totalPages > 1 && (
                <div className="flex items-center gap-1">
                  <span className="text-muted tabular-nums text-2xs mr-1">
                    Page {currentPage} of {categoryFilePage.totalPages}
                  </span>
                  <Button
                    size="sm"
                    variant="outline"
                    icon={<ChevronLeft className="w-3 h-3" />}
                    onClick={() => {
                      if (activeProfile?.sessionId && selectedCategory) {
                        fetchCategoryFiles(activeProfile.sessionId, selectedCategory, currentPage - 1, pageSize);
                      }
                    }}
                    disabled={currentPage <= 1 || isLoadingFiles}
                  />
                  <Button
                    size="sm"
                    variant="outline"
                    icon={<ChevronRight className="w-3 h-3" />}
                    onClick={() => {
                      if (activeProfile?.sessionId && selectedCategory) {
                        fetchCategoryFiles(activeProfile.sessionId, selectedCategory, currentPage + 1, pageSize);
                      }
                    }}
                    disabled={currentPage >= categoryFilePage.totalPages || isLoadingFiles}
                  />
                </div>
              )}
            </div>

            <DataTable
              columns={fileColumns}
              getPath={(row) => row.path}
              data={categoryFilePage?.items || []}
              emptyMessage={
                selectedCategory
                  ? 'No files of this type in this scan.'
                  : 'Pick a type in the Types tab to see its files.'
              }
            />
          </div>
        )}

        {/* Tab 3: Classification Rules & Overrides */}
        {activeTab === 'overrides' && (
          <div className="space-y-3">
            <div className="flex items-center justify-between">
              <div>
                <h2 className="text-xs font-semibold text-primary ">
                  Active Rules
                </h2>
                <p className="text-2xs text-muted">
                  Your rules win over the built-in sorting.
                </p>
              </div>
              <Button
                size="sm"
                variant="primary"
                icon={<Plus className="w-3.5 h-3.5" />}
                onClick={() => setIsOverrideModalOpen(true)}
              >
                New Rule
              </Button>
            </div>

            <div className="border border-border rounded overflow-hidden">
              <table className="w-full text-left text-xs">
                <thead className="bg-elevated text-muted border-b border-border">
                  <tr>
                    <th className="px-3 py-2">Path contains</th>
                    <th className="px-3 py-2">Type</th>
                    <th className="px-3 py-2">Subcategory</th>
                    <th className="px-3 py-2">Created</th>
                    <th className="px-3 py-2 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {overrides.length === 0 ? (
                    <tr>
                      <td colSpan={5} className="px-3 py-4 text-center text-muted">
                        No rules yet.
                      </td>
                    </tr>
                  ) : (
                    overrides.map((rule) => (
                      <tr key={rule.id} className="hover:bg-elevated/40">
                        <td className="px-3 py-2 tabular-nums text-primary font-medium">{rule.pattern}</td>
                        <td className="px-3 py-2 capitalize">
                          <Badge variant="accent" size="sm">{categoryLabel(rule.category)}</Badge>
                        </td>
                        <td className="px-3 py-2 text-secondary tabular-nums">{rule.subcategory || '—'}</td>
                        <td className="px-3 py-2 text-muted tabular-nums">{rule.createdAt.slice(0, 10)}</td>
                        <td className="px-3 py-2 text-right">
                          <button
                            onClick={() => deleteOverride(rule.id)}
                            className="p-1 rounded text-muted hover:text-danger hover:bg-danger/10 transition-colors"
                            title="Delete rule"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </div>

      {/* 5. Add Override Rule Modal */}
      <Modal
        isOpen={isOverrideModalOpen}
        onClose={() => setIsOverrideModalOpen(false)}
        title="Add a rule"
        description="Files whose path contains this text will always get the type you choose."
        maxWidth="md"
        footer={
          <div className="flex items-center justify-end gap-2">
            <Button variant="ghost" onClick={() => setIsOverrideModalOpen(false)}>
              Cancel
            </Button>
            <Button
              variant="primary"
              onClick={handleAddOverride}
              disabled={!overridePattern.trim()}
            >
              Save Rule
            </Button>
          </div>
        }
      >
        <div className="space-y-3">
          <div className="space-y-1">
            <label className="text-xs font-medium text-secondary">Path contains</label>
            <input
              type="text"
              value={overridePattern}
              onChange={(e) => setOverridePattern(e.target.value)}
              placeholder="e.g. /my-custom-builds or D:\Databases"
              className="w-full bg-elevated border border-border rounded px-3 py-2 text-xs text-primary focus:outline-none focus:border-accent tabular-nums"
            />
          </div>

          <div className="space-y-1">
            <label className="text-xs font-medium text-secondary">Type</label>
            <select
              value={overrideCategory}
              onChange={(e) => setOverrideCategory(e.target.value)}
              className="w-full bg-elevated border border-border rounded px-3 py-2 text-xs text-primary focus:outline-none focus:border-accent"
            >
              <option value="os">{categoryLabel('os')}</option>
              <option value="applications">Applications</option>
              <option value="developer">Developer</option>
              <option value="temporary">Temporary files</option>
              <option value="documents">Documents</option>
              <option value="images">Images</option>
              <option value="videos">Videos</option>
              <option value="audio">Audio</option>
              <option value="archives">Archives</option>
              <option value="browsers">Browsers</option>
              <option value="cloud">Cloud sync</option>
              <option value="gaming">Gaming</option>
              <option value="backups">Backups & Recovery</option>
              <option value="vm_emulators">Virtual machines</option>
              <option value="hidden">Hidden files</option>
              <option value="unknown">Unclassified</option>
            </select>
          </div>

          <div className="space-y-1">
            <label className="text-xs font-medium text-secondary">Label (optional)</label>
            <input
              type="text"
              value={overrideSubcategory}
              onChange={(e) => setOverrideSubcategory(e.target.value)}
              placeholder="e.g. Experimental Models"
              className="w-full bg-elevated border border-border rounded px-3 py-2 text-xs text-primary focus:outline-none focus:border-accent font-sans"
            />
          </div>
        </div>
      </Modal>
    </div>
  );
};
