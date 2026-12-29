import React, { useEffect, useMemo, useState } from 'react';
import { ArrowRight, ArrowUpRight, ChevronLeft, Play, Sparkles } from 'lucide-react';
import { AnimatedNumber } from '../../components/common/AnimatedNumber';
import { Button } from '../../components/common/Button';
import { Card } from '../../components/common/Card';
import { DiskAccessBanner } from '../../components/common/DiskAccess';
import { FolderAccess } from '../../components/common/FolderAccess';
import { useAnalysisStore } from '../../stores/analysisStore';
import { useDriveStore } from '../../stores/driveStore';
import { useIntelligenceStore } from '../../stores/intelligenceStore';
import { useScanStore } from '../../stores/scanStore';
import { useUIStore } from '../../stores/uiStore';
import { useVisualizationStore } from '../../stores/visualizationStore';
import { CATEGORY_GROUPS, categoryGroup, categoryLabel } from '../../utils/categories';
import { formatBytes, formatNumber, formatTimestamp } from '../../utils/formatters';
import { openInExplorer } from '../../utils/paths';
import { isIOS, isMobile } from '../../utils/platform';
import { useRefresh } from '../../utils/refresh';
import { DriveList } from '../drives/DriveList';
import { ChangesCard } from './ChangesCard';
import { RankedList } from './RankedList';
import { ScanBanner } from './ScanBanner';
import { StorageRing, type RingSegment } from './StorageRing';
import { TrendChart } from './TrendChart';

export const DashboardView: React.FC = () => {
  const { drives, selectedDriveId } = useDriveStore();
  const { setActiveTab, setRequestedCleanupTab } = useUIStore();
  const isScanning = useScanStore((state) => state.isScanning);
  const openScanModal = useScanStore((state) => state.openScanModal);
  const { analyticsData, fetchAnalytics, isLoadingAnalytics } = useVisualizationStore();
  const { activeProfile, fetchAnalysis, selectCategory } = useAnalysisStore();
  const { profile, fetchProfile } = useIntelligenceStore();

  const [hoveredId, setHoveredId] = useState<string | null>(null);
  const [openGroupId, setOpenGroupId] = useState<string | null>(null);

  useEffect(() => {
    fetchAnalytics();
    fetchProfile();
  }, [fetchAnalytics, fetchProfile]);
  useRefresh((change) => {
    // A finished scan loads the dashboard itself.
    if (change === 'deleted') void fetchAnalytics(analyticsData?.sessionId);
    void fetchProfile();
  });

  const drive = drives.find((d) => d.id === selectedDriveId) ?? drives[0];
  const capacity = drive?.totalBytes ?? 0;
  const used = drive?.usedBytes ?? 0;
  const free = drive?.availableBytes ?? 0;
  const lastScan = analyticsData?.historyTrends.find((s) => s.sessionId === analyticsData.sessionId);
  // The latest scan may be of another drive. Its files say nothing about this one.
  const isOtherDrive = Boolean(drive && lastScan && lastScan.driveId !== drive.id && drives.some((d) => d.id === lastScan.driveId));
  const ownScanId = isOtherDrive
    ? analyticsData?.historyTrends.filter((s) => s.driveId === drive?.id).at(-1)?.sessionId
    : undefined;
  useEffect(() => {
    if (ownScanId) void fetchAnalytics(ownScanId);
  }, [ownScanId, fetchAnalytics]);
  const hasScan = !isOtherDrive && Boolean(analyticsData?.categoryDistribution?.length);

  const segments = useMemo<RingSegment[]>(() => {
    if (!hasScan) {
      return used > 0 ? [{ id: 'used', label: 'Used', bytes: used, color: 'rgb(var(--primary))' }] : [];
    }
    const totals = new Map<string, number>();
    for (const item of analyticsData!.categoryDistribution) {
      const { id } = categoryGroup(item.category);
      totals.set(id, (totals.get(id) ?? 0) + item.totalBytes);
    }
    const list: RingSegment[] = CATEGORY_GROUPS.filter((g) => (totals.get(g.id) ?? 0) > 0).map((g) => ({
      id: g.id,
      label: g.label,
      color: g.color,
      bytes: totals.get(g.id)!,
    }));
    // System volumes, snapshots and protected folders use space a scan cannot read. On Android
    // that is the apps, their private data and the system.
    const unscanned = used - list.reduce((sum, s) => sum + s.bytes, 0);
    if (unscanned > capacity * 0.001) {
      list.push({ id: 'unscanned', label: isMobile ? 'Apps & system' : 'Not scanned', bytes: unscanned, color: 'var(--cat-unscanned)' });
    }
    return list;
  }, [analyticsData, hasScan, used, capacity]);

  const ranked = useMemo(() => [...segments].sort((a, b) => b.bytes - a.bytes), [segments]);
  const openGroup = CATEGORY_GROUPS.find((g) => g.id === openGroupId) ?? null;
  const openSegment = segments.find((s) => s.id === openGroupId);

  const openDetail = (id: string) => {
    if (!CATEGORY_GROUPS.some((g) => g.id === id)) return;
    if (!activeProfile || activeProfile.sessionId !== analyticsData?.sessionId) fetchAnalysis();
    setOpenGroupId(id === openGroupId ? null : id);
  };

  const trend = useMemo(() => {
    const all = analyticsData?.historyTrends ?? [];
    const latest = all.filter((s) => !drive || s.driveId === drive.id).at(-1) ?? all.at(-1);
    // Only scans of the same place can be compared.
    return latest ? all.filter((s) => s.rootPath === latest.rootPath && s.driveId === latest.driveId) : [];
  }, [analyticsData, drive]);

  const startScan = () => openScanModal(drive?.mountPoint ?? '/', drive?.id ?? 'DRIVE_PRIMARY');
  const openCleanup = () => {
    setRequestedCleanupTab('plan');
    setActiveTab('cleanup');
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">{drive?.name ?? 'Storage'}</h1>
          <p className="mt-1 text-xs text-secondary">
            {hasScan
              ? `${formatNumber(analyticsData!.totalFiles)} files${
                  lastScan ? `, scanned ${formatTimestamp(lastScan.createdAt)}` : ''
                }`
              : isLoadingAnalytics
              ? 'Loading your last scan'
              : 'Not scanned yet'}
          </p>
        </div>
        <Button variant="primary" icon={<Play className="h-3.5 w-3.5" />} onClick={startScan} disabled={isScanning}>
          {hasScan ? 'Scan again' : isMobile ? 'Scan' : 'Scan drive'}
        </Button>
      </div>

      {isScanning && <ScanBanner />}
      <DiskAccessBanner />
      {isIOS && <FolderAccess />}

      <div className="grid grid-cols-1 gap-5 lg:grid-cols-3">
        <Card padding="lg" className="lg:col-span-2">
          <div className="grid grid-cols-1 items-center gap-6 md:grid-cols-[minmax(0,5fr)_minmax(0,6fr)] xl:grid-cols-[minmax(0,280px)_minmax(0,1fr)] xl:gap-8">
            <StorageRing
              segments={segments}
              freeBytes={free}
              capacity={capacity}
              activeId={hoveredId ?? openGroupId}
              onHover={setHoveredId}
              onSelect={openDetail}
            />
            {openGroup && openSegment ? (
              <CategoryDetail
                key={openGroup.id}
                segment={openSegment}
                rows={
                  activeProfile && activeProfile.sessionId === analyticsData?.sessionId
                    ? openGroup.categories.flatMap((id) => {
                        const item = activeProfile.categories.find((c) => c.category === id);
                        if (!item) return [];
                        return item.subcategories.length > 1
                          ? item.subcategories.map((s) => ({ label: s.subcategory.replace(/_/g, ' '), bytes: s.totalBytes }))
                          : [{ label: categoryLabel(id), bytes: item.totalBytes }];
                      })
                    : null
                }
                onBack={() => setOpenGroupId(null)}
                onOpen={() => {
                  selectCategory(openGroup.categories[0]);
                  setActiveTab('analysis');
                }}
              />
            ) : (
              <ul className="anim-fade -mx-2" onMouseLeave={() => setHoveredId(null)}>
                {ranked.map((segment) => {
                  const canOpen = CATEGORY_GROUPS.some((g) => g.id === segment.id);
                  return (
                    <li key={segment.id}>
                      <button
                        disabled={!canOpen}
                        onClick={() => openDetail(segment.id)}
                        onMouseEnter={() => setHoveredId(segment.id)}
                        onFocus={() => setHoveredId(segment.id)}
                        onBlur={() => setHoveredId(null)}
                        className={`group flex w-full items-center gap-3 rounded px-2 py-[5px] text-xs transition ${
                          hoveredId === segment.id ? 'bg-elevated' : ''
                        } ${hoveredId && hoveredId !== segment.id ? 'opacity-50' : ''}`}
                      >
                        <span className="h-2.5 w-2.5 flex-shrink-0 rounded-[3px]" style={{ backgroundColor: segment.color }} />
                        <span className="flex-1 truncate text-left">{segment.label}</span>
                        <span className="whitespace-nowrap font-medium tabular-nums">{formatBytes(segment.bytes, 1)}</span>
                        <ArrowRight
                          className={`h-3.5 w-3.5 text-muted transition duration-200 ease-out ${
                            canOpen ? 'opacity-0 -translate-x-1 group-hover:translate-x-0 group-hover:opacity-100' : 'invisible'
                          }`}
                        />
                      </button>
                    </li>
                  );
                })}
                {!hasScan && !isLoadingAnalytics && (
                  <li className="px-2 pt-3 text-2xs text-secondary">Scan this drive to see what is using the space.</li>
                )}
              </ul>
            )}
          </div>
        </Card>

        <div className="grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-1">
          <Card padding="lg" className="flex flex-col justify-between gap-6">
            <div>
              <h2 className="text-2xs text-secondary">Free space</h2>
              <p className="mt-1.5 text-3xl font-semibold tracking-tight">
                <AnimatedNumber value={free} format={(v) => formatBytes(v, 1)} />
              </p>
            </div>
            <div>
              <div className="h-2 overflow-hidden rounded-full bg-elevated">
                <div
                  className="anim-grow-x h-full rounded-full bg-primary transition-[width] duration-700 ease-out"
                  style={{ width: `${capacity > 0 ? (used / capacity) * 100 : 0}%` }}
                />
              </div>
              <div className="mt-2 flex justify-between text-3xs tabular-nums text-muted">
                <span>{formatBytes(used, 1)} used</span>
                <span>{formatBytes(capacity, 1)}</span>
              </div>
            </div>
          </Card>

          <button
            onClick={openCleanup}
            className="group flex flex-col justify-between gap-6 rounded-xl bg-accent p-6 text-left text-on-accent transition duration-200 ease-out hover:-translate-y-0.5 hover:shadow-float active:translate-y-0 active:scale-[0.99]"
          >
            <span className="flex w-full items-start justify-between">
              <span>
                <span className="block text-2xs opacity-70">Safe to clean up</span>
                <span className="mt-1.5 block text-3xl font-semibold tracking-tight">
                  {profile ? <AnimatedNumber value={profile.safeReclaimableBytes} format={(v) => formatBytes(v, 1)} /> : '—'}
                </span>
              </span>
              <Sparkles className="h-5 w-5 opacity-70 transition duration-300 ease-out group-hover:rotate-12 group-hover:scale-110 group-hover:opacity-100" />
            </span>
            <span className="flex items-center gap-1.5 text-2xs">
              Review before anything moves
              <ArrowUpRight className="h-3.5 w-3.5 transition-transform duration-200 ease-out group-hover:-translate-y-0.5 group-hover:translate-x-0.5" />
            </span>
          </button>
        </div>
      </div>

      {hasScan && (
        <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
          <Card padding="lg">
            <RankedList data={analyticsData!} onOpenFolder={openInExplorer} />
          </Card>
          <Card padding="lg" className="flex flex-col">
            <div className="mb-4 flex h-9 items-center justify-between">
              <h2 className="text-sm font-semibold tracking-tight">Storage over time</h2>
              <Button size="sm" variant="ghost" onClick={() => setActiveTab('history')}>
                Compare scans
              </Button>
            </div>
            <TrendChart snapshots={trend} />
          </Card>
          <ChangesCard sessionId={analyticsData!.sessionId} />
        </div>
      )}

      {drives.length !== 1 && (
        <section className="space-y-3">
          <h2 className="text-sm font-semibold tracking-tight">Drives</h2>
          <DriveList />
        </section>
      )}
    </div>
  );
};

interface CategoryDetailProps {
  segment: RingSegment;
  rows: { label: string; bytes: number }[] | null;
  onBack: () => void;
  onOpen: () => void;
}

/** What one part of the ring is made of. */
const CategoryDetail: React.FC<CategoryDetailProps> = ({ segment, rows, onBack, onOpen }) => {
  const top = rows ? [...rows].sort((a, b) => b.bytes - a.bytes).slice(0, 6) : [];
  const max = Math.max(...top.map((r) => r.bytes), 1);
  return (
    <div className="anim-rise">
      <button
        onClick={onBack}
        className="-ml-2 mb-3 flex items-center gap-1 rounded px-2 py-1 text-2xs text-secondary transition-colors hover:bg-elevated hover:text-primary"
      >
        <ChevronLeft className="h-3.5 w-3.5" />
        All types
      </button>
      <div className="flex items-baseline justify-between gap-3">
        <h2 className="text-sm font-semibold tracking-tight">{segment.label}</h2>
        <span className="text-xs tabular-nums text-secondary">{formatBytes(segment.bytes, 1)}</span>
      </div>
      <ul className="mt-3 min-h-[156px] space-y-2.5">
        {rows === null && <li className="text-2xs text-muted">Loading details</li>}
        {top.map((row, i) => (
          <li key={`${row.label}-${i}`}>
            <div className="flex justify-between gap-3 text-2xs">
              <span className="truncate">{row.label}</span>
              <span className="whitespace-nowrap tabular-nums text-secondary">{formatBytes(row.bytes, 1)}</span>
            </div>
            <div className="mt-1 h-1.5 rounded-full bg-elevated">
              <div
                className="anim-grow-x h-full rounded-full"
                style={{ width: `${(row.bytes / max) * 100}%`, backgroundColor: segment.color, animationDelay: `${i * 40}ms` }}
              />
            </div>
          </li>
        ))}
      </ul>
      <Button size="sm" variant="outline" className="mt-4" onClick={onOpen}>
        See these files
      </Button>
    </div>
  );
};
