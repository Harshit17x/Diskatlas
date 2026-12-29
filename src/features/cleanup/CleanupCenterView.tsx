import React, { useEffect, useState, useMemo } from 'react';
import { usePreviewStore } from '../../stores/previewStore';
import { PathActions } from '../../components/common/PathActions';
import { PageHeader } from '../../components/common/PageHeader';
import { SessionSelect } from '../../components/common/SessionSelect';
import { categoryLabel } from '../../utils/categories';
import { PermissionHint } from '../../components/common/PermissionHint';
import { Card } from '../../components/common/Card';
import { Button } from '../../components/common/Button';
import { Badge } from '../../components/common/Badge';
import { Tabs } from '../../components/common/Tabs';
import { DataTable } from '../../components/common/DataTable';
import type { ColumnDef } from '@tanstack/react-table';
import type {
  ForgottenFileItem,
  CleanupAuditRecord,
  CleanupItemCandidate,
  QuickSweepItem,
} from '../../types/bindings';
import { useCleanupStore } from '../../stores/cleanupStore';
import { useAdvancedAnalysisStore } from '../../stores/advancedAnalysisStore';
import { useHistoryStore } from '../../stores/historyStore';
import { useUIStore } from '../../stores/uiStore';
import { useRefresh } from '../../utils/refresh';
import { formatBytes, formatTimestamp, countOf } from '../../utils/formatters';
import { BIN, isMobile } from '../../utils/platform';
import { AppTrash } from './AppTrash';
import { SystemTrash } from './SystemTrash';
import { CleanupResultsBanner } from '../../components/cleanup/CleanupResultsBanner';
import {
  CheckCircle2,
  RotateCw,
  Clock,
  Archive,
  Download,
  Terminal,
  FileCode,
  Package,
  ChevronLeft,
  ChevronRight,
  Info,
  Trash2,
  ShieldAlert,
  Search,
  CloudOff,
  Filter,
  CheckSquare,
  Square,
  Lock,
  Zap,
} from 'lucide-react';


export const CleanupCenterView: React.FC = () => {
  const [activeTab, setActiveTab] = useState(isMobile ? 'plan' : 'quick_sweep');
  const [trashCount, setTrashCount] = useState<number | undefined>();
  const [sweepCategoryFilter, setSweepCategoryFilter] = useState<string>('all');
  const [sweepSearch, setSweepSearch] = useState('');
  const { requestedCleanupTab, setRequestedCleanupTab } = useUIStore();

  const {
    cleanupPlan,
    loadingPlan,
    fetchCleanupPlan,
    selectedIds,
    toggleCandidateSelection,
    selectAllSafe,
    deselectAll,
    quickSweepReport,
    loadingQuickSweep,
    quickSweepSelectedIds,
    runQuickSweep,
    toggleQuickSweepSelection,
    selectAllSafeQuickSweep,
    deselectAllQuickSweep,
    openDirectCleanupConfirmation,
    groupFilter,
    setGroupFilter,
    riskFilter,
    setRiskFilter,
    searchQuery,
    setSearchQuery,
    executionResponse,
    setConfirmationModalOpen,
    auditRecords,
    auditTotalItems,
    auditPage,
    auditTotalPages,
    fetchAuditHistory,
  } = useCleanupStore();

  const {
    forgottenFiles,
    forgottenFilesQuery,
    setForgottenFilesQuery,
    fetchForgottenFiles,
    selectedSessionId,
    setSelectedSessionId,
  } = useAdvancedAnalysisStore();

  const { fetchSessions } = useHistoryStore();

  useEffect(() => {
    if (requestedCleanupTab) {
      setActiveTab(requestedCleanupTab);
      setRequestedCleanupTab(null);
    }
  }, [requestedCleanupTab, setRequestedCleanupTab]);

  useEffect(() => {
    fetchSessions(1, 20);
    fetchAuditHistory(1);
    fetchForgottenFiles();
    fetchCleanupPlan(selectedSessionId);
  }, [fetchSessions, fetchAuditHistory, fetchForgottenFiles, fetchCleanupPlan, selectedSessionId]);

  // Once, when the page opens. The quick sweep knows where computers keep caches and build output.
  useEffect(() => {
    const { quickSweepReport: report, loadingQuickSweep: isLoading } = useCleanupStore.getState();
    if (!isMobile && !report && !isLoading) void runQuickSweep();
  }, [runQuickSweep]);

  useRefresh((change) => {
    void fetchForgottenFiles();
    if (change === 'scanned') void fetchCleanupPlan(selectedSessionId);
  });

  const handleSessionChange = (sid: string) => {
    const nextSid = sid || null;
    setSelectedSessionId(nextSid);
    fetchCleanupPlan(nextSid);
    fetchForgottenFiles(nextSid || undefined);
  };

  // Filter candidates based on group, risk, and search query
  const filteredCandidates = useMemo(() => {
    if (!cleanupPlan) return [];
    return cleanupPlan.candidates.filter((c) => {
      // Group filter
      if (groupFilter === 'safe_to_review' && c.group !== 'safe_to_review') return false;
      if (groupFilter === 'review_required' && c.group !== 'review_required') return false;
      if (groupFilter === 'system_protected' && !c.isBlocked) return false;

      // Risk filter
      if (riskFilter !== 'all' && c.riskLevel !== riskFilter) return false;

      // Search query
      if (searchQuery.trim()) {
        const q = searchQuery.toLowerCase();
        return (
          c.name.toLowerCase().includes(q) ||
          c.path.toLowerCase().includes(q) ||
          c.category.toLowerCase().includes(q) ||
          c.reason.toLowerCase().includes(q)
        );
      }
      return true;
    });
  }, [cleanupPlan, groupFilter, riskFilter, searchQuery]);

  // Selected candidates stats
  const selectedCandidates = useMemo(() => {
    if (!cleanupPlan) return [];
    return cleanupPlan.candidates.filter((c) => selectedIds.has(c.id));
  }, [cleanupPlan, selectedIds]);

  const selectedBytes = useMemo(() => {
    return selectedCandidates.reduce((acc, c) => acc + c.sizeBytes, 0);
  }, [selectedCandidates]);

  // Forgotten files table columns
  const getSignalBadge = (signal: string) => {
    switch (signal) {
      case 'old_download':
        return (
          <Badge variant="accent" size="sm" icon={<Download className="w-3 h-3" />}>
            Old Download
          </Badge>
        );
      case 'old_installer':
        return (
          <Badge variant="warning" size="sm" icon={<Package className="w-3 h-3" />}>
            Old Installer
          </Badge>
        );
      case 'old_archive':
        return (
          <Badge variant="neutral" size="sm" icon={<Archive className="w-3 h-3" />}>
            Old Archive
          </Badge>
        );
      case 'old_backup':
        return (
          <Badge variant="neutral" size="sm" icon={<FileCode className="w-3 h-3" />}>
            Old Backup
          </Badge>
        );
      case 'stale_build_artifact':
        return (
          <Badge variant="warning" size="sm" icon={<Terminal className="w-3 h-3" />}>
            Stale Build Output
          </Badge>
        );
      default:
        return <Badge variant="neutral" size="sm">{signal}</Badge>;
    }
  };

  const forgottenColumns: ColumnDef<ForgottenFileItem>[] = [
    {
      accessorKey: 'name',
      header: 'File Name',
      cell: ({ row }) => (
        <span className="font-sans font-medium text-primary truncate block max-w-xs" title={row.original.path}>
          {row.original.name}
        </span>
      ),
    },
    {
      accessorKey: 'signalType',
      header: 'Why it is listed',
      cell: ({ row }) => getSignalBadge(row.original.signalType),
    },
    {
      accessorKey: 'ageDays',
      header: 'Untouched Age',
      cell: ({ getValue }) => (
        <div className="flex items-center gap-1.5 text-secondary tabular-nums text-xs">
          <Clock className="w-3.5 h-3.5 text-muted shrink-0" />
          <span>{Number(getValue())} days</span>
        </div>
      ),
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
      accessorKey: 'path',
      header: 'Location & Advisory Note',
      cell: ({ row }) => (
        <div className="space-y-0.5 max-w-md">
          <span className="tabular-nums text-secondary text-2xs truncate block" title={row.original.path}>
            {row.original.path}
          </span>
          <span className="text-3xs text-muted block truncate italic" title={row.original.safetyHeuristic}>
            {row.original.safetyHeuristic}
          </span>
        </div>
      ),
    },
  ];

  const filteredQuickSweepItems = useMemo(() => {
    if (!quickSweepReport) return [];
    return quickSweepReport.items.filter((item) => {
      if (sweepCategoryFilter !== 'all' && item.sweepGroup !== sweepCategoryFilter) return false;
      if (sweepSearch.trim()) {
        const q = sweepSearch.toLowerCase();
        return (
          item.name.toLowerCase().includes(q) ||
          item.path.toLowerCase().includes(q) ||
          item.groupLabel.toLowerCase().includes(q)
        );
      }
      return true;
    });
  }, [quickSweepReport, sweepCategoryFilter, sweepSearch]);

  const selectedQuickSweepItems = useMemo(() => {
    if (!quickSweepReport) return [];
    return quickSweepReport.items.filter((i) => quickSweepSelectedIds.has(i.id));
  }, [quickSweepReport, quickSweepSelectedIds]);

  const selectedQuickSweepBytes = useMemo(() => {
    return selectedQuickSweepItems.reduce((acc, i) => acc + i.sizeBytes, 0);
  }, [selectedQuickSweepItems]);

  const handleConfirmQuickSweepCleanup = () => {
    if (selectedQuickSweepItems.length === 0) return;
    const candidates: CleanupItemCandidate[] = selectedQuickSweepItems.map((item: QuickSweepItem) => ({
      id: item.id,
      path: item.path,
      name: item.name,
      sizeBytes: item.sizeBytes,
      category: item.category,
      group: item.recGroup,
      riskLevel: item.riskLevel,
      reason: item.reason,
      confidence: 0.95,
      recoverableBytes: item.sizeBytes,
      expectedConsequences: item.expectedConsequences,
      recommendedAction: item.recommendedAction,
      isCloudSynced: item.isCloudSynced,
      cloudWarning: item.cloudWarning,
      isBlocked: item.isBlocked,
      blockReason: item.blockReason,
      selected: true,
      existsOnDisk: item.existsOnDisk,
    }));
    openDirectCleanupConfirmation({
      title: 'Review quick sweep',
      sessionId: selectedSessionId,
      items: candidates,
      source: 'quick_sweep',
    });
  };

  // Audit table columns
  const auditColumns: ColumnDef<CleanupAuditRecord>[] = [
    {
      accessorKey: 'createdAt',
      header: 'Date',
      cell: ({ getValue }) => (
        <span className="tabular-nums text-secondary text-xs">{formatTimestamp(String(getValue()))}</span>
      ),
    },
    {
      accessorKey: 'name',
      header: 'Item & Location',
      cell: ({ row }) => (
        <div className="space-y-0.5 max-w-sm">
          <span className="font-semibold text-primary text-xs block truncate">{row.original.name}</span>
          <span className="tabular-nums text-3xs text-muted block truncate" title={row.original.path}>
            {row.original.path}
          </span>
        </div>
      ),
    },
    {
      accessorKey: 'sizeBytes',
      header: 'Size',
      cell: ({ getValue }) => (
        <span className="tabular-nums text-accent text-xs font-semibold">
          {formatBytes(Number(getValue()))}
        </span>
      ),
    },
    {
      accessorKey: 'cleanupMethod',
      header: 'Method',
      cell: ({ getValue }) => (
        <Badge variant={getValue() === 'recycle_bin' ? 'success' : 'neutral'} size="sm">
          {getValue() === 'recycle_bin' ? BIN : getValue() === 'skipped' ? 'Left alone' : 'Deleted for good'}
        </Badge>
      ),
    },
    {
      accessorKey: 'status',
      header: 'Status',
      cell: ({ row }) => {
        const s = row.original.status;
        if (s === 'success') {
          return (
            <Badge variant="success" size="sm" icon={<CheckCircle2 className="w-3 h-3 text-success" />}>
              Removed
            </Badge>
          );
        }
        if (s === 'blocked_security') {
          return (
            <Badge variant="warning" size="sm" icon={<ShieldAlert className="w-3 h-3 text-warning" />}>
              Protected
            </Badge>
          );
        }
        if (s === 'permission_denied') {
          return (
            <Badge variant="danger" size="sm" icon={<Lock className="w-3 h-3 text-danger" />}>
              No permission
            </Badge>
          );
        }
        return (
          <Badge variant="neutral" size="sm">
            {s.replace(/_/g, ' ')}
          </Badge>
        );
      },
    },
    {
      accessorKey: 'isReversible',
      header: 'Reversible',
      cell: ({ getValue }) => (
        <span className={`text-2xs tabular-nums ${getValue() ? 'text-success' : 'text-muted'}`}>
          {getValue() ? `Yes (${BIN})` : 'No'}
        </span>
      ),
    },
  ];

  const getRiskBadge = (risk: string) => {
    switch (risk) {
      case 'none':
      case 'low':
        return <Badge variant="success" size="sm">Low risk</Badge>;
      case 'moderate':
        return <Badge variant="warning" size="sm">Medium risk</Badge>;
      case 'high':
      case 'critical':
        return <Badge variant="danger" size="sm">High risk</Badge>;
      default:
        return <Badge variant="neutral" size="sm">{risk}</Badge>;
    }
  };

  return (
    <div className="space-y-5">
      {/* 1. Header & Session Selector */}
      <PageHeader
        title="Cleanup Center"
        description={`You choose what goes. Items move to the ${BIN} and every removal is logged.`}
      >
          <SessionSelect value={selectedSessionId} onChange={handleSessionChange} />

          {!isMobile && (
            <Button
              variant="primary"
              size="sm"
              onClick={() => {
                setActiveTab('quick_sweep');
                runQuickSweep();
              }}
              disabled={loadingQuickSweep}
              icon={<Zap className={`w-3.5 h-3.5 ${loadingQuickSweep ? 'animate-pulse' : ''}`} />}
            >
              {loadingQuickSweep ? 'Sweeping...' : 'Quick sweep'}
            </Button>
          )}
          <Button
            variant="ghost"
            size="sm"
            onClick={() => {
              fetchCleanupPlan(selectedSessionId);
              fetchAuditHistory(1);
            }}
            icon={<RotateCw className="w-3.5 h-3.5" />}
          >
            Refresh
          </Button>
      </PageHeader>

      {/* Execution Results Banner */}
      <CleanupResultsBanner />
      {!isMobile && <SystemTrash />}

      {/* 2. Primary Tabs */}
      <Tabs
        tabs={[
          ...(isMobile ? [] : [{ id: 'quick_sweep', label: 'Quick sweep', count: quickSweepReport?.totalItems }]),
          { id: 'plan', label: 'From last scan', count: cleanupPlan?.totalItems },
          ...(isMobile ? [{ id: 'trash', label: 'Trash', count: trashCount }] : []),
          { id: 'audit', label: 'Removed items', count: auditTotalItems },
          { id: 'forgotten', label: 'Forgotten files', count: forgottenFiles?.totalItems },
        ]}
        activeTab={activeTab}
        onChange={setActiveTab}
      />

      {/* TAB 0: MOLE-STYLE FAST QUICK SWEEP (Read-only discovery; asks permission before delete) */}
      {activeTab === 'quick_sweep' && (
        <div className="space-y-4">
          <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
            <Card className="p-3">
              <span className="text-2xs text-secondary tabular-nums">Found</span>
              <div className="text-base font-bold text-primary mt-1">
                {quickSweepReport ? formatBytes(quickSweepReport.totalBytes) : '—'}
              </div>
              <div className="text-2xs text-muted tabular-nums mt-0.5">
                {quickSweepReport ? `Swept in ${(quickSweepReport.durationMillis / 1000).toFixed(2)}s` : 'Read-only scan'}
              </div>
            </Card>
            <Card className="p-3">
              <span className="text-2xs text-secondary tabular-nums">Safe to clean up</span>
              <div className="text-base font-bold text-success mt-1">
                {quickSweepReport ? formatBytes(quickSweepReport.safeBytes) : '—'}
              </div>
              <div className="text-2xs text-muted mt-0.5">Can be created again</div>
            </Card>
            <Card className="p-3">
              <span className="text-2xs text-secondary tabular-nums">Check first</span>
              <div className="text-base font-bold text-warning mt-1">
                {quickSweepReport ? formatBytes(quickSweepReport.reviewBytes) : '—'}
              </div>
              <div className="text-2xs text-muted mt-0.5">Installers, leftovers and projects</div>
            </Card>
            <Card className="p-3 border-accent/40 bg-accent/5">
              <span className="text-2xs text-accent tabular-nums">Selected</span>
              <div className="text-base font-bold text-accent mt-1">
                {countOf(selectedQuickSweepItems.length, 'item')}
              </div>
              <div className="text-2xs text-accent/80 tabular-nums mt-0.5">
                {formatBytes(selectedQuickSweepBytes)}
              </div>
            </Card>
          </div>

          <Card className="p-3 space-y-3">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="relative flex-1 max-w-sm">
                <Search className="w-3.5 h-3.5 text-muted absolute left-2.5 top-2.5" />
                <input
                  type="text"
                  placeholder="Find an item"
                  value={sweepSearch}
                  onChange={(e) => setSweepSearch(e.target.value)}
                  className="w-full bg-elevated border border-border rounded pl-8 pr-3 py-1.5 text-xs text-primary tabular-nums focus:outline-none focus:border-accent"
                />
              </div>
              <div className="flex items-center gap-2">
                <Button
                  variant="outline"
                  size="sm"
                  onClick={selectAllSafeQuickSweep}
                  icon={<CheckSquare className="w-3.5 h-3.5 text-success" />}
                >
                  Select safe items
                </Button>
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={deselectAllQuickSweep}
                  icon={<Square className="w-3.5 h-3.5" />}
                >
                  Clear
                </Button>
              </div>
            </div>

            {quickSweepReport && (
              <div className="flex flex-wrap items-center gap-1.5 pt-2 border-t border-border/40 text-xs">
                <button
                  type="button"
                  onClick={() => setSweepCategoryFilter('all')}
                  className={`px-2 py-0.5 rounded transition-colors ${
                    sweepCategoryFilter === 'all'
                      ? 'bg-accent text-on-accent font-medium'
                      : 'bg-elevated text-secondary hover:text-primary'
                  }`}
                >
                  All ({quickSweepReport.totalItems})
                </button>
                {quickSweepReport.categoryTotals.map((cat) => (
                  <button
                    key={cat.sweepGroup}
                    type="button"
                    onClick={() => setSweepCategoryFilter(cat.sweepGroup)}
                    className={`px-2 py-0.5 rounded transition-colors ${
                      sweepCategoryFilter === cat.sweepGroup
                        ? 'bg-accent text-on-accent font-medium'
                        : 'bg-elevated text-secondary hover:text-primary'
                    }`}
                  >
                    {cat.label} ({cat.itemCount} • {formatBytes(cat.totalBytes)})
                  </button>
                ))}
              </div>
            )}
          </Card>

          {loadingQuickSweep ? (
            <Card className="p-8 text-center text-secondary text-xs space-y-2">
              <Zap className="w-5 h-5 text-accent animate-pulse mx-auto" />
              <div>Looking for caches, build output and leftovers</div>
              <PermissionHint />
            </Card>
          ) : filteredQuickSweepItems.length === 0 ? (
            <Card className="p-8 text-center text-secondary text-xs">
              Nothing to clean up here.
            </Card>
          ) : (
            <div className="space-y-2">
              {filteredQuickSweepItems.map((item) => {
                const isSelected = quickSweepSelectedIds.has(item.id);
                return (
                  <Card
                    key={item.id}
                    className={`p-3.5 transition-all border ${
                      item.isBlocked
                        ? 'opacity-65 border-border bg-elevated/40'
                        : isSelected
                        ? 'border-accent/40 bg-elevated/80'
                        : 'border-border bg-panel hover:bg-elevated/40'
                    }`}
                  >
                    <div className="flex items-start gap-3">
                      <div className="pt-0.5">
                        {item.isBlocked ? (
                          <Lock className="w-4 h-4 text-muted shrink-0" />
                        ) : (
                          <input
                            type="checkbox"
                            checked={isSelected}
                            onChange={() => toggleQuickSweepSelection(item.id)}
                            aria-label={`Select ${item.name}`}
                            className="w-4 h-4 rounded border-border text-accent focus:ring-0 focus:outline-none cursor-pointer"
                          />
                        )}
                      </div>
                      <div className="flex-1 min-w-0 space-y-1">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="flex items-center gap-2 truncate">
                            <span className="font-semibold text-primary text-xs truncate">
                              {item.name}
                            </span>
                            <Badge variant="neutral" size="sm">
                              {item.groupLabel}
                            </Badge>
                            {getRiskBadge(item.riskLevel)}
                            {item.ageDays > 0 && (
                              <span className="text-3xs tabular-nums text-muted">
                                {item.ageDays}d old
                              </span>
                            )}
                          </div>
                          <span className="tabular-nums text-xs font-semibold text-accent shrink-0">
                            {formatBytes(item.sizeBytes)}
                          </span>
                        </div>
                        <div className="flex items-center gap-1 tabular-nums text-2xs text-secondary">
                          <span className="truncate" title={item.path}>{item.path}</span>
                          <PathActions path={item.path} />
                        </div>
                        <div className="text-2xs text-secondary flex items-start gap-1.5">
                          <Info className="w-3.5 h-3.5 text-muted shrink-0 mt-0.5" />
                          <span>
                            {item.reason} — <span className="text-muted">{item.expectedConsequences}</span>
                          </span>
                        </div>
                        {item.isCloudSynced && item.cloudWarning && (
                          <div className="p-2 bg-warning/10 border border-warning/20 rounded text-2xs text-warning flex items-start gap-1.5">
                            <CloudOff className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                            <span>{item.cloudWarning}</span>
                          </div>
                        )}
                      </div>
                    </div>
                  </Card>
                );
              })}
            </div>
          )}

          <div className="sticky bottom-0 p-3 bg-panel/95 backdrop-blur-md border border-border rounded-lg flex flex-wrap items-center justify-between gap-2 z-20 px-4 shadow-lg">
            <div className="flex items-center gap-4 text-xs">
              <span className="text-secondary">
                Selected:{' '}
                <strong className="text-primary tabular-nums">{selectedQuickSweepItems.length}</strong> items
              </span>
              <span className="text-secondary">
                Frees:{' '}
                <strong className="text-accent tabular-nums">{formatBytes(selectedQuickSweepBytes)}</strong>
              </span>
            </div>
            <Button
              variant="danger"
              size="md"
              onClick={handleConfirmQuickSweepCleanup}
              disabled={selectedQuickSweepItems.length === 0}
              icon={<Trash2 className="w-4 h-4" />}
            >
              Review and clean ({selectedQuickSweepItems.length})
            </Button>
          </div>
        </div>
      )}

      {/* TAB 1: CLEANUP PLAN */}
      {activeTab === 'plan' && (
        <div className="space-y-4">
          {/* Metrics summary cards */}
          <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
            <Card className="p-3">
              <span className="text-2xs text-secondary tabular-nums">Safe to clean up</span>
              <div className="text-base font-bold text-success mt-1">
                {countOf(cleanupPlan?.safeItems ?? 0, 'item')}
              </div>
              <div className="text-2xs text-muted tabular-nums mt-0.5">
                {formatBytes(cleanupPlan?.safeBytes ?? 0)}
              </div>
            </Card>

            <Card className="p-3">
              <span className="text-2xs text-secondary tabular-nums">Check first</span>
              <div className="text-base font-bold text-warning mt-1">
                {countOf(cleanupPlan?.reviewRequiredItems ?? 0, 'item')}
              </div>
              <div className="text-2xs text-muted tabular-nums mt-0.5">
                {formatBytes(cleanupPlan?.reviewRequiredBytes ?? 0)}
              </div>
            </Card>

            <Card className="p-3">
              <span className="text-2xs text-secondary tabular-nums">System</span>
              <div className="text-base font-bold text-primary mt-1">
                {countOf(cleanupPlan?.blockedItems ?? 0, 'item')}
              </div>
              <div className="text-2xs text-muted mt-0.5">Cannot be removed</div>
            </Card>

            <Card className="p-3 border-accent/40 bg-accent/5">
              <span className="text-2xs text-accent tabular-nums">Selected</span>
              <div className="text-base font-bold text-accent mt-1">
                {countOf(selectedCandidates.length, 'item')}
              </div>
              <div className="text-2xs text-accent/80 tabular-nums mt-0.5">
                {formatBytes(selectedBytes)}
              </div>
            </Card>
          </div>

          {/* Filtering Bar */}
          <Card className="p-3 space-y-3">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              {/* Search */}
              <div className="relative flex-1 max-w-sm">
                <Search className="w-3.5 h-3.5 text-muted absolute left-2.5 top-2.5" />
                <input
                  type="text"
                  placeholder="Find an item"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  className="w-full bg-elevated border border-border rounded pl-8 pr-3 py-1.5 text-xs text-primary tabular-nums focus:outline-none focus:border-accent"
                />
              </div>

              {/* Quick actions */}
              <div className="flex items-center gap-2">
                <Button
                  variant="outline"
                  size="sm"
                  onClick={selectAllSafe}
                  icon={<CheckSquare className="w-3.5 h-3.5 text-success" />}
                >
                  Select safe items
                </Button>
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={deselectAll}
                  icon={<Square className="w-3.5 h-3.5" />}
                >
                  Clear
                </Button>
              </div>
            </div>

            {/* Filter buttons */}
            <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-border/40 text-xs">
              <span className="text-secondary text-2xs mr-1 flex items-center gap-1 tabular-nums">
                <Filter className="w-3 h-3" /> Group:
              </span>
              <button
                onClick={() => setGroupFilter('all')}
                className={`px-2 py-0.5 rounded text-xs transition-colors ${
                  groupFilter === 'all' ? 'bg-accent text-on-accent' : 'bg-elevated text-secondary hover:text-primary'
                }`}
              >
                All ({cleanupPlan?.totalItems ?? 0})
              </button>
              <button
                onClick={() => setGroupFilter('safe_to_review')}
                className={`px-2 py-0.5 rounded text-xs transition-colors ${
                  groupFilter === 'safe_to_review' ? 'bg-success/20 text-success border border-success/30' : 'bg-elevated text-secondary hover:text-primary'
                }`}
              >
                Safe to Review ({cleanupPlan?.safeItems ?? 0})
              </button>
              <button
                onClick={() => setGroupFilter('review_required')}
                className={`px-2 py-0.5 rounded text-xs transition-colors ${
                  groupFilter === 'review_required' ? 'bg-warning/20 text-warning border border-warning/30' : 'bg-elevated text-secondary hover:text-primary'
                }`}
              >
                Review Required ({cleanupPlan?.reviewRequiredItems ?? 0})
              </button>
              <button
                onClick={() => setGroupFilter('system_protected')}
                className={`px-2 py-0.5 rounded text-xs transition-colors ${
                  groupFilter === 'system_protected' ? 'bg-panel text-primary border border-border' : 'bg-elevated text-secondary hover:text-primary'
                }`}
              >
                Protected ({cleanupPlan?.blockedItems ?? 0})
              </button>

              <div className="h-3 w-px bg-border mx-1" />

              <span className="text-secondary text-2xs mr-1 tabular-nums">Risk:</span>
              <select
                value={riskFilter}
                onChange={(e) => setRiskFilter(e.target.value as any)}
                className="bg-elevated border border-border rounded px-2 py-0.5 text-xs text-primary tabular-nums"
              >
                <option value="all">Any risk</option>
                <option value="none">No risk</option>
                <option value="low">Low risk</option>
                <option value="moderate">Medium risk</option>
                <option value="high">High risk</option>
                <option value="critical">Critical</option>
              </select>
            </div>
          </Card>

          {/* Candidates List */}
          {loadingPlan ? (
            <Card className="p-8 text-center text-secondary text-xs">
              Analyzing filesystem items and constructing cleanup plan...
            </Card>
          ) : filteredCandidates.length === 0 ? (
            <Card className="p-8 text-center text-secondary text-xs">
              No cleanup candidates match the active filters.
            </Card>
          ) : (
            <div className="space-y-2.5">
              {filteredCandidates.map((candidate: CleanupItemCandidate) => {
                const isSelected = selectedIds.has(candidate.id);
                return (
                  <Card
                    key={candidate.id}
                    className={`p-3.5 transition-all border ${
                      candidate.isBlocked
                        ? 'opacity-65 border-border bg-elevated/40'
                        : isSelected
                        ? 'border-accent/40 bg-elevated/80'
                        : 'border-border bg-panel hover:bg-elevated/40'
                    }`}
                  >
                    <div className="flex items-start gap-3">
                      {/* Checkbox or Blocked Icon */}
                      <div className="pt-0.5">
                        {candidate.isBlocked ? (
                          <div title="Belongs to the system and cannot be removed">
                            <Lock className="w-4 h-4 text-muted shrink-0" />
                          </div>
                        ) : (
                          <input
                            type="checkbox"
                            checked={isSelected}
                            onChange={() => toggleCandidateSelection(candidate.id)}
                            aria-label={`Select ${candidate.name}`}
                            className="w-4 h-4 rounded border-border text-accent focus:ring-0 focus:outline-none cursor-pointer"
                          />
                        )}
                      </div>

                      {/* Details */}
                      <div className="flex-1 min-w-0 space-y-1">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="flex items-center gap-2 truncate">
                            <button
                              type="button"
                              onClick={() => usePreviewStore.getState().open(candidate.path)}
                              title="Preview"
                              className="truncate text-xs font-semibold text-primary hover:underline"
                            >
                              {candidate.name}
                            </button>
                            <Badge variant="neutral" size="sm">
                              {categoryLabel(candidate.category)}
                            </Badge>
                            {getRiskBadge(candidate.riskLevel)}
                          </div>
                          <div className="flex items-center gap-2 shrink-0">
                            <span className="tabular-nums text-xs font-semibold text-accent">
                              {formatBytes(candidate.sizeBytes)}
                            </span>
                          </div>
                        </div>

                        {/* Location */}
                        <div className="flex items-center gap-1 tabular-nums text-2xs text-secondary">
                          <span className="truncate" title={candidate.path}>{candidate.path}</span>
                          <PathActions path={candidate.path} />
                        </div>

                        {/* Rationale and consequences */}
                        <div className="text-2xs text-secondary flex items-start gap-1.5 pt-0.5">
                          <Info className="w-3.5 h-3.5 text-muted shrink-0 mt-0.5" />
                          <span>{candidate.reason} — <span className="text-muted">{candidate.expectedConsequences}</span></span>
                        </div>

                        {/* Cloud sync warning */}
                        {candidate.isCloudSynced && candidate.cloudWarning && (
                          <div className="p-2 bg-warning/10 border border-warning/20 rounded text-2xs text-warning flex items-start gap-1.5">
                            <CloudOff className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                            <span>{candidate.cloudWarning}</span>
                          </div>
                        )}

                        {/* Blocked reason */}
                        {candidate.isBlocked && candidate.blockReason && (
                          <div className="p-2 bg-elevated/80 border border-border rounded text-2xs text-secondary flex items-start gap-1.5">
                            <ShieldAlert className="w-3.5 h-3.5 text-warning shrink-0 mt-0.5" />
                            <span>{candidate.blockReason}</span>
                          </div>
                        )}
                      </div>
                    </div>
                  </Card>
                );
              })}
            </div>
          )}

          {/* Sticky Bottom Action Bar */}
          <div className="sticky bottom-0 p-3 bg-panel/95 backdrop-blur-md border border-border rounded-lg flex flex-wrap items-center justify-between gap-2 z-20 px-4 shadow-lg">
            <div className="flex items-center gap-4 text-xs">
              <span className="text-secondary">
                Selected:{' '}
                <strong className="text-primary tabular-nums">{countOf(selectedCandidates.length, 'item')}</strong>
              </span>
              <span className="text-secondary">
                Frees:{' '}
                <strong className="text-accent tabular-nums">{formatBytes(selectedBytes)}</strong>
              </span>
            </div>

            <Button
              variant="danger"
              size="md"
              onClick={() => setConfirmationModalOpen(true)}
              disabled={selectedCandidates.length === 0}
              icon={<Trash2 className="w-4 h-4" />}
            >
              Review and clean ({selectedCandidates.length})
            </Button>
          </div>
        </div>
      )}

      {/* Stays mounted so its tab can show a count. */}
      {isMobile && (
        <div hidden={activeTab !== 'trash'}>
          <AppTrash refreshKey={executionResponse} onCount={setTrashCount} />
        </div>
      )}

      {/* TAB 2: AUDIT HISTORY */}
      {activeTab === 'audit' && (
        <Card className="p-4 space-y-3">
          <div className="flex items-center justify-between pb-2 border-b border-border">
            <div>
              <h2 className="text-xs font-semibold text-primary">Removed items</h2>
              <p className="text-2xs text-secondary mt-0.5">
                Everything that was removed, moved to the Trash or blocked
              </p>
            </div>
            <Badge variant="accent" size="sm">
              {auditTotalItems} recorded
            </Badge>
          </div>

          <DataTable
            data={auditRecords}
            columns={auditColumns}
            emptyMessage="Nothing removed yet."
          />

          {auditTotalPages > 1 && (
            <div className="flex items-center justify-between pt-2 border-t border-border text-xs text-secondary tabular-nums">
              <span>Page {auditPage} of {auditTotalPages}</span>
              <div className="flex items-center gap-1.5">
                <Button
                  variant="ghost"
                  size="sm"
                  disabled={auditPage <= 1}
                  onClick={() => fetchAuditHistory(auditPage - 1)}
                  icon={<ChevronLeft className="w-3.5 h-3.5" />}
                >
                  Previous
                </Button>
                <Button
                  variant="ghost"
                  size="sm"
                  disabled={auditPage >= auditTotalPages}
                  onClick={() => fetchAuditHistory(auditPage + 1)}
                  icon={<ChevronRight className="w-3.5 h-3.5" />}
                >
                  Next
                </Button>
              </div>
            </div>
          )}
        </Card>
      )}

      {/* TAB 3: FORGOTTEN FILES HEURISTICS */}
      {activeTab === 'forgotten' && (
        <Card className="p-4 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-border">
            <div>
              <h2 className="text-xs font-semibold text-primary">Files you have not opened in a while</h2>
              <p className="text-2xs text-secondary mt-0.5">
                Old downloads, installers, archives and build output
              </p>
            </div>
            <div className="flex items-center gap-2">
              <Button
                variant={forgottenFilesQuery.minAgeDays === 30 ? 'primary' : 'outline'}
                size="sm"
                onClick={() => {
                  setForgottenFilesQuery({ minAgeDays: 30, page: 1 });
                  fetchForgottenFiles(selectedSessionId || undefined);
                }}
              >
                &gt; 30 Days
              </Button>
              <Button
                variant={forgottenFilesQuery.minAgeDays === 60 ? 'primary' : 'outline'}
                size="sm"
                onClick={() => {
                  setForgottenFilesQuery({ minAgeDays: 60, page: 1 });
                  fetchForgottenFiles(selectedSessionId || undefined);
                }}
              >
                &gt; 60 Days
              </Button>
              <Button
                variant={forgottenFilesQuery.minAgeDays === 90 ? 'primary' : 'outline'}
                size="sm"
                onClick={() => {
                  setForgottenFilesQuery({ minAgeDays: 90, page: 1 });
                  fetchForgottenFiles(selectedSessionId || undefined);
                }}
              >
                &gt; 90 Days
              </Button>
            </div>
          </div>

          <DataTable
            data={forgottenFiles?.items || []}
            columns={forgottenColumns}
            getPath={(row) => row.path}
            emptyMessage="No files match this age."
          />

          {forgottenFiles && forgottenFiles.totalPages > 1 && (
            <div className="flex items-center justify-between pt-2 border-t border-border text-xs text-secondary tabular-nums">
              <span>
                Page {forgottenFiles.page} of {forgottenFiles.totalPages} ({countOf(forgottenFiles.totalItems, 'item')})
              </span>
              <div className="flex items-center gap-1.5">
                <Button
                  variant="ghost"
                  size="sm"
                  disabled={forgottenFiles.page <= 1}
                  onClick={() => {
                    setForgottenFilesQuery({ page: forgottenFiles.page - 1 });
                    fetchForgottenFiles(selectedSessionId || undefined);
                  }}
                  icon={<ChevronLeft className="w-3.5 h-3.5" />}
                >
                  Previous
                </Button>
                <Button
                  variant="ghost"
                  size="sm"
                  disabled={forgottenFiles.page >= forgottenFiles.totalPages}
                  onClick={() => {
                    setForgottenFilesQuery({ page: forgottenFiles.page + 1 });
                    fetchForgottenFiles(selectedSessionId || undefined);
                  }}
                  icon={<ChevronRight className="w-3.5 h-3.5" />}
                >
                  Next
                </Button>
              </div>
            </div>
          )}
        </Card>
      )}
    </div>
  );
};
