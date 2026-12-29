import React, { useEffect, useRef } from 'react';
import { isMobile, isWindows } from '../../utils/platform';
import { FILE_MANAGER } from '../../utils/paths';
import { PageHeader } from '../../components/common/PageHeader';
import { SessionSelect } from '../../components/common/SessionSelect';
import { Card } from '../../components/common/Card';
import { Button } from '../../components/common/Button';
import { Badge } from '../../components/common/Badge';
import { DataTable } from '../../components/common/DataTable';
import type { ColumnDef } from '@tanstack/react-table';
import type { HiddenItem } from '../../types/bindings';
import { useAdvancedAnalysisStore } from '../../stores/advancedAnalysisStore';
import { useHistoryStore } from '../../stores/historyStore';
import { useRefresh } from '../../utils/refresh';
import { LoadError } from '../../components/common/LoadError';
import { formatBytes, formatNumber } from '../../utils/formatters';
import {
  EyeOff,
  ShieldAlert,
  ShieldCheck,
  RotateCw,
  Search,
  ChevronLeft,
  ChevronRight,
  SlidersHorizontal,
  FolderLock,
  FileCode,
} from 'lucide-react';

export const HiddenFilesView: React.FC = () => {
  const {
    hiddenFiles,
    hiddenFilesLoading,
    hiddenFilesQuery,
    setHiddenFilesQuery,
    fetchHiddenFiles,
    selectedSessionId,
    setSelectedSessionId,
    error,
  } = useAdvancedAnalysisStore();

  const { fetchSessions } = useHistoryStore();
  const isFirstSearchRender = useRef(true);

  useEffect(() => {
    fetchSessions(1, 20);
    fetchHiddenFiles();
  }, [fetchSessions, fetchHiddenFiles]);
  useRefresh(() => void fetchHiddenFiles());

  useEffect(() => {
    if (isFirstSearchRender.current) {
      isFirstSearchRender.current = false;
      return;
    }
    const timer = setTimeout(() => {
      fetchHiddenFiles();
    }, 250);
    return () => clearTimeout(timer);
  }, [hiddenFilesQuery.search, fetchHiddenFiles]);

  const handleSessionChange = (sid: string) => {
    setSelectedSessionId(sid || null);
    fetchHiddenFiles(sid || undefined);
  };

  const handleFilterChange = (filterType: string) => {
    setHiddenFilesQuery({ filterType, page: 1 });
    fetchHiddenFiles();
  };

  const handleSearchChange = (search: string) => {
    setHiddenFilesQuery({ search, page: 1 });
  };

  const handlePageChange = (newPage: number) => {
    setHiddenFilesQuery({ page: newPage });
    fetchHiddenFiles();
  };

  const getAttributeBadge = (hiddenType: string) => {
    switch (hiddenType) {
      case 'system_protected':
        return <Badge variant="danger" size="sm">System</Badge>;
      case 'app_hidden':
        return <Badge variant="warning" size="sm">App data</Badge>;
      case 'dotfile':
        return <Badge variant="accent" size="sm">Dotfile</Badge>;
      default:
        return <Badge variant="neutral" size="sm">Hidden by you</Badge>;
    }
  };

  const getProtectionBadge = (protectionLevel: string) => {
    switch (protectionLevel) {
      case 'system_protected':
        return (
          <div className="flex items-center gap-1.5 text-danger text-xs font-medium">
            <FolderLock className="w-3.5 h-3.5 shrink-0" />
            <span>System</span>
          </div>
        );
      case 'app_managed':
        return (
          <div className="flex items-center gap-1.5 text-warning text-xs font-medium">
            <SlidersHorizontal className="w-3.5 h-3.5 shrink-0" />
            <span>App</span>
          </div>
        );
      default:
        return (
          <div className="flex items-center gap-1.5 text-secondary text-xs">
            <FileCode className="w-3.5 h-3.5 shrink-0 text-muted" />
            <span>You</span>
          </div>
        );
    }
  };

  const columns: ColumnDef<HiddenItem>[] = [
    {
      accessorKey: 'name',
      header: 'Name',
      cell: ({ row }) => (
        <div className="flex items-center gap-2 max-w-xs">
          <EyeOff className="w-3.5 h-3.5 text-muted shrink-0" />
          <span className="tabular-nums text-primary font-medium truncate" title={row.original.path}>
            {row.original.name}
          </span>
        </div>
      ),
    },
    {
      accessorKey: 'hiddenType',
      header: 'Category',
      cell: ({ row }) => getAttributeBadge(row.original.hiddenType),
    },
    {
      accessorKey: 'protectionLevel',
      header: 'Belongs to',
      cell: ({ row }) => getProtectionBadge(row.original.protectionLevel),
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
      header: 'Location',
      cell: ({ row }) => (
        <div className="space-y-0.5 max-w-md">
          <span className="tabular-nums text-secondary text-2xs truncate block" title={row.original.path}>
            {row.original.path}
          </span>
          <span className="text-3xs text-muted block truncate italic" title={row.original.safetyNote}>
            {row.original.safetyNote}
          </span>
        </div>
      ),
    },
  ];

  // The list holds larger files only, so its own total would come out below these parts.
  const totalHiddenBytes =
    (hiddenFiles?.systemProtectedBytes ?? 0) + (hiddenFiles?.dotfilesBytes ?? 0) + (hiddenFiles?.userHiddenBytes ?? 0);

  return (
    <div className="space-y-5">
      {/* 1. Header & Actions */}
      <PageHeader
        title="Hidden Files"
        description={
          isMobile
            ? 'Files and folders whose name starts with a dot. File apps usually do not show them.'
            : `Hidden files and app data ${FILE_MANAGER} does not show. System files are listed but can never be removed.`
        }
      >
          <SessionSelect value={selectedSessionId} onChange={handleSessionChange} />

          <Button
            variant="secondary"
            size="sm"
            icon={<RotateCw className={`w-3.5 h-3.5 ${hiddenFilesLoading ? 'animate-spin' : ''}`} />}
            onClick={() => fetchHiddenFiles()}
            disabled={hiddenFilesLoading}
          >
            Refresh
          </Button>
      </PageHeader>

      <LoadError error={error} onRetry={() => void fetchHiddenFiles()} />

      {/* 3. Metric Cards */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
        <Card padding="md">
          <span className="flex h-5 items-center gap-1.5 text-2xs font-medium text-secondary">Total hidden</span>
          <div className="text-xl font-semibold tabular-nums tracking-tight text-primary mt-1">
            {hiddenFiles || !hiddenFilesLoading ? formatBytes(totalHiddenBytes) : '—'}
          </div>
          <span className="mt-1 block text-2xs text-muted tabular-nums">
            {hiddenFiles || !hiddenFilesLoading ? `${formatNumber(hiddenFiles?.totalItems ?? 0)} larger files listed below` : 'Looking…'}
          </span>
        </Card>

        <Card padding="md">
          <span className="flex h-5 items-center gap-1.5 text-2xs font-medium text-secondary">
            <ShieldAlert className="w-3 h-3 text-danger" />
            System
          </span>
          <div className="text-xl font-semibold tabular-nums tracking-tight text-primary mt-1">
            {hiddenFiles || !hiddenFilesLoading ? formatBytes(hiddenFiles?.systemProtectedBytes ?? 0) : '—'}
          </div>
          <span className="mt-1 block text-2xs text-muted">Used by {isMobile ? 'the phone' : isWindows ? 'Windows' : 'macOS'}</span>
        </Card>

        <Card padding="md">
          <span className="flex h-5 items-center gap-1.5 text-2xs font-medium text-secondary">Dotfiles</span>
          <div className="text-xl font-semibold tabular-nums tracking-tight text-primary mt-1">
            {hiddenFiles || !hiddenFilesLoading ? formatBytes(hiddenFiles?.dotfilesBytes ?? 0) : '—'}
          </div>
          <span className="mt-1 block text-2xs text-muted">Tools and shell settings</span>
        </Card>

        <Card padding="md">
          <span className="flex h-5 items-center gap-1.5 text-2xs font-medium text-secondary">
            <ShieldCheck className="w-3 h-3 text-success" />
            App data and other
          </span>
          <div className="text-xl font-semibold tabular-nums tracking-tight text-primary mt-1">
            {hiddenFiles || !hiddenFilesLoading ? formatBytes(hiddenFiles?.userHiddenBytes ?? 0) : '—'}
          </div>
          <span className="mt-1 block text-2xs text-muted">Hidden by you or an app</span>
        </Card>
      </div>

      {/* 4. Filter Bar & Search */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-2">
        <div className="flex items-center gap-1.5 overflow-x-auto">
          {[
            { id: 'all', label: 'All' },
            { id: 'system_protected', label: 'System' },
            { id: 'app_hidden', label: 'App data' },
            { id: 'dotfile', label: 'Dotfiles' },
            { id: 'user_hidden', label: 'Hidden by you' },
          ].map((f) => (
            <button
              key={f.id}
              onClick={() => handleFilterChange(f.id)}
              className={`px-2.5 py-1 text-xs rounded transition-colors whitespace-nowrap ${
                hiddenFilesQuery.filterType === f.id
                  ? 'bg-accent text-on-accent font-medium'
                  : 'bg-elevated text-secondary hover:text-primary hover:bg-elevated/80'
              }`}
            >
              {f.label}
            </button>
          ))}
        </div>

        {/* Search input */}
        <div className="relative min-w-[220px]">
          <Search className="w-3.5 h-3.5 text-muted absolute left-2.5 top-2.5 pointer-events-none" />
          <input
            type="text"
            placeholder="Find a file"
            value={hiddenFilesQuery.search || ''}
            onChange={(e) => handleSearchChange(e.target.value)}
            className="w-full bg-panel border border-border rounded pl-8 pr-3 py-1.5 text-xs text-primary placeholder-muted focus:outline-none focus:border-accent tabular-nums"
          />
        </div>
      </div>

      {error && (
        <div className="p-3 rounded border border-danger/30 bg-danger/10 text-xs text-danger">
          {error}
        </div>
      )}

      {/* 5. Data Table */}
      <div className="space-y-2">
        <DataTable
          columns={columns}
          getPath={(row) => row.path}
          data={hiddenFiles?.items ?? []}
          emptyMessage={
            hiddenFilesLoading
              ? 'Looking for hidden files…'
              : 'No hidden files match this filter.'
          }
        />

        {/* Pagination Bar */}
        {hiddenFiles && hiddenFiles.totalPages > 1 && (
          <div className="flex items-center justify-between px-2 pt-2 text-xs text-secondary border-t border-border">
            <span>
              Page {hiddenFiles.page} of {hiddenFiles.totalPages} ({formatNumber(hiddenFiles.totalItems)} total items)
            </span>
            <div className="flex items-center gap-2">
              <Button
                variant="outline"
                size="sm"
                icon={<ChevronLeft className="w-3.5 h-3.5" />}
                onClick={() => handlePageChange(hiddenFiles.page - 1)}
                disabled={hiddenFiles.page <= 1}
              >
                Previous
              </Button>
              <Button
                variant="outline"
                size="sm"
                icon={<ChevronRight className="w-3.5 h-3.5" />}
                onClick={() => handlePageChange(hiddenFiles.page + 1)}
                disabled={hiddenFiles.page >= hiddenFiles.totalPages}
              >
                Next
              </Button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
