import React, { useEffect, useState } from 'react';
import { driveName, useDriveStore } from '../../stores/driveStore';
import { PathActions } from '../../components/common/PathActions';
import { PageHeader } from '../../components/common/PageHeader';
import { SessionSelect } from '../../components/common/SessionSelect';
import { categoryLabel } from '../../utils/categories';
import { Card } from '../../components/common/Card';
import { Button } from '../../components/common/Button';
import { Badge } from '../../components/common/Badge';
import { DataTable } from '../../components/common/DataTable';
import type { ColumnDef } from '@tanstack/react-table';
import type { StorageConsumer } from '../../types/bindings';
import { useIntelligenceStore } from '../../stores/intelligenceStore';
import { useHistoryStore } from '../../stores/historyStore';
import { useRefresh } from '../../utils/refresh';
import { LoadError } from '../../components/common/LoadError';
import { formatBytes, formatNumber } from '../../utils/formatters';
import {
  ShieldAlert,
  AlertTriangle,
  RotateCw,
  Search,
  Sparkles,
  ChevronDown,
  ChevronRight,
  HardDrive,
  Info,
  CheckCircle2,
  FolderLock,
  ArrowRight,
  ChevronLeft,
} from 'lucide-react';

export const StorageIntelligenceView: React.FC = () => {
  const drives = useDriveStore((s) => s.drives);
  const {
    profile,
    isLoadingProfile,
    recommendations,
    isLoadingRecommendations,
    query,
    setQuery,
    fetchProfile,
    fetchRecommendations,
    selectedSessionId,
    setSelectedSessionId,
    error,
  } = useIntelligenceStore();

  const { fetchSessions } = useHistoryStore();
  const [expandedRecId, setExpandedRecId] = useState<string | null>(null);

  useEffect(() => {
    fetchSessions(1, 20);
    fetchProfile();
  }, [fetchSessions, fetchProfile]);
  useRefresh(() => void fetchProfile());

  const handleSessionChange = (sid: string) => {
    setSelectedSessionId(sid || null);
    fetchProfile(sid || undefined);
  };

  const handleGroupFilter = (group: string) => {
    setQuery({ group, page: 1 });
    fetchRecommendations();
  };

  const handleRiskFilter = (riskLevel: string) => {
    setQuery({ riskLevel, page: 1 });
    fetchRecommendations();
  };

  const handleSearch = (search: string) => {
    setQuery({ search, page: 1 });
    fetchRecommendations();
  };

  const handlePageChange = (newPage: number) => {
    setQuery({ page: newPage });
    fetchRecommendations();
  };

  const getGroupBadge = (group: string) => {
    switch (group) {
      case 'safe_to_review':
        return <Badge variant="success" size="sm">Safe to clean up</Badge>;
      case 'review_required':
        return <Badge variant="warning" size="sm">Check first</Badge>;
      case 'system_protected':
        return <Badge variant="danger" size="sm">System</Badge>;
      case 'move_or_archive':
        return <Badge variant="accent" size="sm">Move elsewhere</Badge>;
      case 'uninstall_official':
        return <Badge variant="neutral" size="sm">Uninstall</Badge>;
      default:
        return <Badge variant="neutral" size="sm">{group}</Badge>;
    }
  };

  const getRiskBadge = (risk: string) => {
    switch (risk) {
      case 'none':
      case 'low':
        return <Badge variant="success" size="sm">Low risk</Badge>;
      case 'moderate':
        return <Badge variant="warning" size="sm">Medium risk</Badge>;
      case 'high':
        return <Badge variant="danger" size="sm">High risk</Badge>;
      case 'critical':
        return <Badge variant="danger" size="sm">Do not delete</Badge>;
      default:
        return <Badge variant="neutral" size="sm">{risk}</Badge>;
    }
  };

  const getConfidenceBadge = (confidence: number) => {
    const pct = Math.round(confidence * 100);
    if (confidence >= 0.95) {
      return <Badge variant="success" size="sm">{pct}% sure</Badge>;
    }
    if (confidence >= 0.8) {
      return <Badge variant="accent" size="sm">{pct}% sure</Badge>;
    }
    return <Badge variant="neutral" size="sm">{pct}% sure</Badge>;
  };

  const consumerColumns: ColumnDef<StorageConsumer>[] = [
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
      accessorKey: 'category',
      header: 'Category',
      cell: ({ getValue }) => <Badge variant="neutral" size="sm">{categoryLabel(String(getValue()))}</Badge>,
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
      accessorKey: 'percentageOfUsed',
      header: 'Share',
      cell: ({ getValue }) => (
        <span className="tabular-nums text-secondary text-xs">
          {Number(getValue()).toFixed(1)}%
        </span>
      ),
    },
    {
      accessorKey: 'explanation',
      header: 'Why it is large',
      cell: ({ row }) => (
        <div className="max-w-md space-y-0.5">
          <span className="text-secondary text-xs block">{row.original.explanation}</span>
          <span className="tabular-nums text-muted text-3xs truncate block" title={row.original.path}>
            {row.original.path}
          </span>
        </div>
      ),
    },
  ];

  return (
    <div className="space-y-5">
      {/* 1. Header & Controls */}
      <PageHeader
        title="Recommendations"
        description="What could be removed, and what would happen if you did. Nothing is deleted from here."
      >
          <SessionSelect value={selectedSessionId} onChange={handleSessionChange} />

          <Button
            variant="secondary"
            size="sm"
            icon={<RotateCw className={`w-3.5 h-3.5 ${isLoadingProfile ? 'animate-spin' : ''}`} />}
            onClick={() => fetchProfile(selectedSessionId, true)}
            disabled={isLoadingProfile}
          >
            Refresh
          </Button>
      </PageHeader>

      <LoadError error={error} onRetry={() => void fetchProfile()} />

      {/* 3. Reclaimable Metrics Overview */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
        <Card padding="md">
          <span className="flex h-5 items-center gap-1.5 text-2xs font-medium text-secondary">Scanned</span>
          <div className="text-xl font-semibold tabular-nums tracking-tight text-primary mt-1">
            {formatBytes(profile?.totalScannedBytes ?? 0)}
          </div>
          <span className="mt-1 block text-2xs text-muted tabular-nums">{driveName(drives, profile?.driveId)}</span>
        </Card>

        <Card padding="md">
          <span className="flex h-5 items-center gap-1.5 text-2xs font-medium text-secondary">
            <CheckCircle2 className="w-3.5 h-3.5 text-success" />
            Safe to clean up
          </span>
          <div className="text-xl font-semibold tabular-nums tracking-tight text-primary mt-1">
            {formatBytes(profile?.safeReclaimableBytes ?? 0)}
          </div>
          <span className="mt-1 block text-2xs text-muted">Can be created again</span>
        </Card>

        <Card padding="md">
          <span className="flex h-5 items-center gap-1.5 text-2xs font-medium text-secondary">
            <AlertTriangle className="w-3.5 h-3.5 text-warning" />
            Check first
          </span>
          <div className="text-xl font-semibold tabular-nums tracking-tight text-primary mt-1">
            {formatBytes(profile?.reviewRequiredBytes ?? 0)}
          </div>
          <span className="mt-1 block text-2xs text-muted">You decide</span>
        </Card>

        <Card padding="md">
          <span className="flex h-5 items-center gap-1.5 text-2xs font-medium text-secondary">
            <ShieldAlert className="w-3.5 h-3.5 text-danger" />
            System
          </span>
          <div className="text-xl font-semibold tabular-nums tracking-tight text-primary mt-1">
            {formatBytes(profile?.systemProtectedBytes ?? 0)}
          </div>
          <span className="mt-1 block text-2xs text-muted">Cannot be removed</span>
        </Card>
      </div>

      {/* 4. Main What stands out */}
      {profile?.findings && profile.findings.length > 0 && (
        <div className="space-y-2">
          <h2 className="text-xs font-semibold text-primary flex items-center gap-1.5">
            <Sparkles className="w-3.5 h-3.5 text-accent" />
            What stands out
          </h2>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            {profile.findings.map((finding) => (
              <div
                key={finding.id}
                className="p-3.5 rounded-lg border border-border bg-panel space-y-2 flex flex-col justify-between"
              >
                <div className="space-y-1">
                  <div className="flex items-center justify-between">
                    <span className="font-semibold text-primary text-xs">{finding.title}</span>
                    <Badge
                      variant={finding.severity === 'info' ? 'accent' : 'warning'}
                      size="sm"
                    >
                      {finding.severity === 'info' ? 'Note' : finding.severity === 'advisory' ? 'Worth a look' : 'Warning'}
                    </Badge>
                  </div>
                  <p className="text-2xs text-secondary leading-relaxed">
                    {finding.description}
                  </p>
                </div>

                <div className="pt-2 border-t border-border/60 flex items-center justify-between text-2xs text-muted tabular-nums">
                  <span>{formatBytes(finding.impactBytes)}</span>
                  <span>{finding.affectedItemsCount} {finding.affectedItemsCount === 1 ? 'item' : 'items'}</span>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* 5. Largest Storage Consumers */}
      {profile?.largestConsumers && profile.largestConsumers.length > 0 && (
        <div className="space-y-2 pt-1">
          <div className="flex items-center justify-between">
            <h2 className="text-xs font-semibold text-primary flex items-center gap-1.5">
              <HardDrive className="w-3.5 h-3.5 text-secondary" />
              Largest items
            </h2>
            <span className="text-2xs text-muted"></span>
          </div>

          <DataTable
            columns={consumerColumns}
            getPath={(row) => row.path}
            data={profile.largestConsumers}
          />
        </div>
      )}

      {/* 6. Storage Recommendations Engine */}
      <div className="space-y-3 pt-3 border-t border-border">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h2 className="text-xs font-semibold text-primary flex items-center gap-1.5">
              <FolderLock className="w-3.5 h-3.5 text-accent" />
              Evidence-Backed Recommendations ({recommendations?.totalItems ?? 0})
            </h2>
            <p className="text-2xs text-muted">
              What each item is, and what happens if you remove it
            </p>
          </div>

          <div className="flex items-center gap-2">
            {/* Risk filter */}
            <select
              value={query.riskLevel || 'all'}
              onChange={(e) => handleRiskFilter(e.target.value)}
              className="bg-panel border border-border rounded px-2 py-1 text-xs text-primary tabular-nums focus:outline-none focus:border-accent"
            >
              <option value="all">Any risk</option>
              <option value="low">Low risk</option>
              <option value="moderate">Medium risk</option>
              <option value="high">High risk</option>
              <option value="critical">System</option>
            </select>

            {/* Search */}
            <div className="relative min-w-[200px]">
              <Search className="w-3.5 h-3.5 text-muted absolute left-2.5 top-2 pointer-events-none" />
              <input
                type="text"
                placeholder="Find an item"
                value={query.search || ''}
                onChange={(e) => handleSearch(e.target.value)}
                className="w-full bg-panel border border-border rounded pl-8 pr-3 py-1 text-xs text-primary placeholder-muted focus:outline-none focus:border-accent tabular-nums"
              />
            </div>
          </div>
        </div>

        {/* Group Filter Chips */}
        <div className="flex items-center gap-1.5 overflow-x-auto pb-1">
          {[
            { id: 'all', label: 'All' },
            { id: 'safe_to_review', label: 'Safe to clean up' },
            { id: 'review_required', label: 'Check first' },
            { id: 'system_protected', label: 'System' },
            { id: 'move_or_archive', label: 'Move elsewhere' },
            { id: 'uninstall_official', label: 'Uninstall' },
          ].map((grp) => (
            <button
              key={grp.id}
              onClick={() => handleGroupFilter(grp.id)}
              className={`px-2.5 py-1 text-xs rounded transition-colors whitespace-nowrap ${
                (query.group || 'all') === grp.id
                  ? 'bg-accent text-on-accent font-medium'
                  : 'bg-elevated text-secondary hover:text-primary hover:bg-elevated/80'
              }`}
            >
              {grp.label}
            </button>
          ))}
        </div>

        {/* Recommendations Cards List */}
        {isLoadingRecommendations ? (
          <Card padding="lg" className="text-center py-10 space-y-2">
            <RotateCw className="w-6 h-6 text-accent animate-spin mx-auto" />
            <h3 className="text-sm font-semibold text-primary">Loading recommendations</h3>
            <p className="text-xs text-muted max-w-sm mx-auto">
              This takes a few seconds on a large drive.
            </p>
          </Card>
        ) : !recommendations || recommendations.items.length === 0 ? (
          <Card padding="lg" className="text-center py-10 space-y-2">
            <CheckCircle2 className="w-8 h-8 text-success mx-auto" />
            <h3 className="text-sm font-semibold text-primary">Nothing matches these filters</h3>
            <p className="text-xs text-muted max-w-sm mx-auto">
              Try another group or risk level.
            </p>
          </Card>
        ) : (
          <div className="space-y-2.5">
            {recommendations.items.map((rec) => {
              const isExpanded = expandedRecId === rec.id;
              return (
                <div
                  key={rec.id}
                  className="p-3.5 rounded-lg border border-border bg-panel hover:border-border/80 transition-colors space-y-2"
                >
                  {/* Top Bar: Name, Group, Risk, Recoverable */}
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                    <div className="flex items-center gap-2 overflow-hidden">
                      <span className="font-semibold text-primary text-xs tabular-nums truncate" title={rec.path}>
                        {rec.name}
                      </span>
                      {getGroupBadge(rec.group)}
                      {getRiskBadge(rec.riskLevel)}
                      {getConfidenceBadge(rec.confidence)}
                    </div>

                    <div className="flex items-center gap-4 text-xs tabular-nums shrink-0">
                      <div>
                        <span className="text-3xs text-muted block">Size</span>
                        <span className="text-secondary">{formatBytes(rec.sizeBytes)}</span>
                      </div>
                      <div>
                        <span className="text-3xs text-accent font-semibold block">Frees</span>
                        <span className={`font-semibold ${rec.recoverableBytes > 0 ? 'text-success' : 'text-muted'}`}>
                          {formatBytes(rec.recoverableBytes)}
                        </span>
                      </div>
                    </div>
                  </div>

                  {/* Reason & Path */}
                  <div className="space-y-1 text-xs">
                    <p className="text-primary font-medium text-2xs leading-relaxed">
                      {rec.reason}
                    </p>
                    <div className="flex items-center gap-1">
                      <span className="tabular-nums text-muted text-3xs truncate" title={rec.path}>
                        {rec.path}
                      </span>
                      <PathActions path={rec.path} />
                    </div>
                  </div>

                  {/* Collapsible Actionable Guidance & Expected Consequences */}
                  <div className="pt-2 border-t border-border/60">
                    <button
                      onClick={() => setExpandedRecId(isExpanded ? null : rec.id)}
                      className="flex items-center gap-1.5 text-2xs text-secondary hover:text-primary transition-colors font-medium"
                    >
                      {isExpanded ? (
                        <ChevronDown className="w-3.5 h-3.5 text-accent" />
                      ) : (
                        <ChevronRight className="w-3.5 h-3.5" />
                      )}
                      <span>What to do and what happens</span>
                    </button>

                    {isExpanded && (
                      <div className="mt-2 p-2.5 rounded bg-elevated border border-border/60 space-y-2 text-2xs">
                        <div className="space-y-0.5">
                          <span className="font-semibold text-primary flex items-center gap-1">
                            <ArrowRight className="w-3 h-3 text-accent" />
                            Recommended Action:
                          </span>
                          <p className="text-secondary pl-4">{rec.recommendedAction}</p>
                        </div>

                        <div className="space-y-0.5">
                          <span className="font-semibold text-primary flex items-center gap-1">
                            <Info className="w-3 h-3 text-warning" />
                            Expected Consequences:
                          </span>
                          <p className="text-secondary pl-4">{rec.expectedConsequences}</p>
                        </div>
                      </div>
                    )}
                  </div>
                </div>
              );
            })}

            {/* Pagination Controls */}
            {recommendations.totalPages > 1 && (
              <div className="flex items-center justify-between px-2 pt-2 text-xs text-secondary border-t border-border">
                <span>
                  Page {recommendations.page} of {recommendations.totalPages} ({formatNumber(recommendations.totalItems)} total items)
                </span>
                <div className="flex items-center gap-2">
                  <Button
                    variant="outline"
                    size="sm"
                    icon={<ChevronLeft className="w-3.5 h-3.5" />}
                    onClick={() => handlePageChange(recommendations.page - 1)}
                    disabled={recommendations.page <= 1}
                  >
                    Previous
                  </Button>
                  <Button
                    variant="outline"
                    size="sm"
                    icon={<ChevronRight className="w-3.5 h-3.5" />}
                    onClick={() => handlePageChange(recommendations.page + 1)}
                    disabled={recommendations.page >= recommendations.totalPages}
                  >
                    Next
                  </Button>
                </div>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
};
