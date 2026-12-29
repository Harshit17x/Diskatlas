import React, { useEffect, useState } from 'react';
import { PathActions } from '../../components/common/PathActions';
import { PageHeader } from '../../components/common/PageHeader';
import { SessionSelect } from '../../components/common/SessionSelect';
import { PermissionHint } from '../../components/common/PermissionHint';
import { Card } from '../../components/common/Card';
import { Button } from '../../components/common/Button';
import { Badge } from '../../components/common/Badge';
import { useAdvancedAnalysisStore } from '../../stores/advancedAnalysisStore';
import { useHistoryStore } from '../../stores/historyStore';
import { useRefresh } from '../../utils/refresh';
import { formatBytes, formatNumber } from '../../utils/formatters';
import {
  Copy,
  Play,
  RotateCw,
  ShieldCheck,
  ChevronDown,
  ChevronRight,
  Hash,
  FileCheck2,
  Clock,
} from 'lucide-react';

export const DuplicateFinderView: React.FC = () => {
  const {
    duplicateResult,
    duplicatesLoading,
    duplicateQuery,
    setDuplicateQuery,
    searchDuplicates,
    stopDuplicateSearch,
    checkDuplicates,
    selectedSessionId,
    setSelectedSessionId,
    error,
  } = useAdvancedAnalysisStore();

  const { fetchSessions } = useHistoryStore();
  const [expandedHashes, setExpandedHashes] = useState<Record<string, boolean>>({});

  useEffect(() => {
    fetchSessions(1, 20);
    searchDuplicates();
  }, [fetchSessions, searchDuplicates]);
  useRefresh(() => void checkDuplicates());

  const toggleExpand = (hash: string) => {
    setExpandedHashes((prev) => ({
      ...prev,
      [hash]: !prev[hash],
    }));
  };

  const handleSessionChange = (sid: string) => {
    setSelectedSessionId(sid || null);
    searchDuplicates(sid || undefined);
  };

  const handleMinSizePreset = (bytes: number) => {
    setDuplicateQuery({ minSizeBytes: bytes });
    setTimeout(() => {
      searchDuplicates();
    }, 0);
  };

  return (
    <div className="space-y-5">
      {/* 1. Header & Controls */}
      <PageHeader
        title="Duplicate Finder"
        description="Files with exactly the same contents, whatever they are called."
      >
          <SessionSelect value={selectedSessionId} onChange={handleSessionChange} />

          <Button
            variant="primary"
            size="sm"
            icon={<Play className={`w-3.5 h-3.5 ${duplicatesLoading ? 'animate-spin' : ''}`} />}
            onClick={() => searchDuplicates()}
            disabled={duplicatesLoading}
          >
            {duplicatesLoading ? 'Comparing…' : 'Find duplicates'}
          </Button>
      </PageHeader>

      {/* 3. Top Metrics */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
        <Card padding="md">
          <span className="flex h-5 items-center gap-1.5 text-2xs font-medium text-secondary">Groups</span>
          <div className="text-xl font-semibold tabular-nums tracking-tight text-primary mt-1">
            {formatNumber(duplicateResult?.groupsCount ?? 0)}
          </div>
          <span className="mt-1 block text-2xs text-muted">Sets of identical files</span>
        </Card>

        <Card padding="md">
          <span className="flex h-5 items-center gap-1.5 text-2xs font-medium text-secondary">Wasted</span>
          <div className="text-xl font-semibold tabular-nums tracking-tight text-primary mt-1">
            {formatBytes(duplicateResult?.totalWastedBytes ?? 0)}
          </div>
          <span className="mt-1 block text-2xs text-muted">Used by extra copies</span>
        </Card>

        <Card padding="md">
          <span className="flex h-5 items-center gap-1.5 text-2xs font-medium text-secondary">Files</span>
          <div className="text-xl font-semibold tabular-nums tracking-tight text-primary mt-1">
            {formatNumber(duplicateResult?.totalDuplicateFiles ?? 0)}
          </div>
          <span className="mt-1 block text-2xs text-muted">In all groups</span>
        </Card>

        <Card padding="md">
          <span className="flex h-5 items-center gap-1.5 text-2xs font-medium text-secondary">Compared with</span>
          <div className="text-xs font-semibold text-primary mt-2">
            {duplicateResult?.hashingAlgorithm || 'SHA-256'}
          </div>
          <span className="text-2xs text-success">Contents match exactly</span>
        </Card>
      </div>

      {/* 4. Filter Toolbar */}
      <Card padding="md" className="space-y-2">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-muted font-medium">At least</span>
            {[
              { label: '≥ 1 MB', bytes: 1048576 },
              { label: '≥ 10 MB', bytes: 10485760 },
              { label: '≥ 50 MB', bytes: 52428800 },
              { label: '≥ 100 MB', bytes: 104857600 },
            ].map((p) => (
              <button
                key={p.label}
                onClick={() => handleMinSizePreset(p.bytes)}
                className={`whitespace-nowrap px-2 py-0.5 rounded text-2xs tabular-nums transition-colors ${
                  duplicateQuery.minSizeBytes === p.bytes
                    ? 'bg-accent text-on-accent font-semibold'
                    : 'bg-elevated text-secondary hover:text-primary hover:bg-elevated/80'
                }`}
              >
                {p.label}
              </button>
            ))}
          </div>

          <div className="flex items-center gap-2">
            <span className="text-muted font-medium">File type</span>
            <input
              type="text"
              placeholder="e.g. mp4, zip, iso..."
              value={duplicateQuery.extension || ''}
              onChange={(e) => setDuplicateQuery({ extension: e.target.value })}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  searchDuplicates();
                }
              }}
              className="bg-panel border border-border rounded px-2 py-0.5 text-xs text-primary tabular-nums placeholder-muted focus:outline-none focus:border-accent w-32"
            />
          </div>
        </div>
      </Card>

      {/* 5. Duplicate Clusters List */}
      <div className="space-y-3">
        <div className="flex items-center justify-between">
          <h2 className="text-xs font-semibold text-primary ">
            Identical files
          </h2>
          <span className="text-2xs text-muted">
            {duplicateResult && duplicateResult.groupsCount > duplicateResult.groups.length
              ? `The ${duplicateResult.groups.length} groups that waste the most`
              : 'Most wasted space first'}
          </span>
        </div>

        {duplicatesLoading && !duplicateResult?.groups.length ? (
          <Card padding="lg" className="text-center py-12 space-y-2">
            <RotateCw className="w-6 h-6 text-accent animate-spin mx-auto" />
            <h3 className="text-sm font-semibold text-primary">Comparing files</h3>
            <p className="text-xs text-muted max-w-sm mx-auto">
              Large files take longer. What was compared once is quick the next time.
            </p>
            <Button size="sm" variant="outline" onClick={stopDuplicateSearch}>
              Stop and show what was found
            </Button>
            <PermissionHint />
          </Card>
        ) : error ? (
          <Card padding="lg" className="text-center py-12 space-y-2">
            <ShieldCheck className="w-8 h-8 text-warning mx-auto" />
            <h3 className="text-sm font-semibold text-primary">Could not finish</h3>
            <p className="text-xs text-muted max-w-sm mx-auto">
              {error.includes('No completed scan')
                ? 'Scan your drive first, then look for duplicates.'
                : error}
            </p>
          </Card>
        ) : !duplicateResult || duplicateResult.groups.length === 0 ? (
          <Card padding="lg" className="text-center py-12 space-y-2">
            <FileCheck2 className="w-8 h-8 text-success mx-auto" />
            <h3 className="text-sm font-semibold text-primary">No duplicates found</h3>
            <p className="text-xs text-muted max-w-sm mx-auto">
              No two files of this size have the same contents.
            </p>
          </Card>
        ) : (
          <div className="space-y-2">
            {duplicateResult.groups.map((group) => {
              const isExpanded = expandedHashes[group.hash] ?? false;
              return (
                <div
                  key={group.hash}
                  className="border border-border rounded-lg bg-panel overflow-hidden transition-colors"
                >
                  {/* Group Header */}
                  <div
                    onClick={() => toggleExpand(group.hash)}
                    className="p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3 cursor-pointer hover:bg-elevated/60 transition-colors"
                  >
                    <div className="flex items-start sm:items-center gap-3">
                      <button className="text-muted hover:text-primary mt-0.5 sm:mt-0">
                        {isExpanded ? (
                          <ChevronDown className="w-4 h-4 text-accent" />
                        ) : (
                          <ChevronRight className="w-4 h-4" />
                        )}
                      </button>

                      <div className="p-2 rounded bg-elevated border border-border">
                        <Copy className="w-4 h-4 text-secondary" />
                      </div>

                      <div className="space-y-0.5">
                        <div className="flex items-center gap-2">
                          <span className="font-semibold text-primary text-xs tabular-nums">
                            {group.sampleName}
                          </span>
                          <Badge variant="neutral" size="sm">
                            {group.copiesCount} copies
                          </Badge>
                        </div>
                        <div className="flex items-center gap-2 text-2xs text-muted tabular-nums">
                          <Hash className="w-3 h-3 text-muted" />
                          <span>SHA-256: {group.hash.slice(0, 16)}...</span>
                        </div>
                      </div>
                    </div>

                    <div className="flex items-center gap-4 text-right pl-7 sm:pl-0">
                      <div>
                        <span className="text-3xs text-muted block font-medium">Each</span>
                        <span className="tabular-nums text-secondary text-xs">
                          {formatBytes(group.unitSizeBytes)}
                        </span>
                      </div>
                      <div>
                        <span className="text-3xs text-muted block font-medium">Wasted</span>
                        <span className="tabular-nums text-primary font-semibold text-xs">
                          {formatBytes(group.wastedBytes)}
                        </span>
                      </div>
                    </div>
                  </div>

                  {/* Expanded Duplicate File Paths */}
                  {isExpanded && (
                    <div className="border-t border-border bg-canvas/40 p-3 space-y-2">
                      <div className="text-2xs font-semibold text-secondary px-1 flex items-center justify-between">
                        <span>Where the copies are</span>
                        <span className="text-3xs text-muted italic">Open a preview to delete a copy</span>
                      </div>

                      <div className="space-y-1.5">
                        {group.files.map((file, idx) => (
                          <div
                            key={file.id || idx}
                            className="p-2 rounded bg-elevated/40 border border-border/60 flex flex-wrap items-center justify-between gap-x-3 gap-y-1 text-xs"
                          >
                            <div className="flex min-w-0 max-w-full items-center gap-2">
                              <span className="text-3xs tabular-nums text-muted w-5 shrink-0">#{idx + 1}</span>
                              <span className="tabular-nums text-primary text-2xs truncate" title={file.path}>
                                {file.path}
                              </span>
                              <PathActions path={file.path} />
                            </div>

                            <div className="flex items-center gap-3 shrink-0 text-muted tabular-nums text-3xs">
                              {file.modifiedAt && (
                                <div className="flex items-center gap-1">
                                  <Clock className="w-3 h-3" />
                                  <span>{new Date(file.modifiedAt * 1000).toLocaleDateString()}</span>
                                </div>
                              )}
                              <span>{formatBytes(file.sizeBytes)}</span>
                            </div>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
};
