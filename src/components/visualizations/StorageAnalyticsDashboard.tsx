import React, { useEffect } from 'react';
import { PathActions } from '../common/PathActions';
import { Card } from '../common/Card';
import { categoryColor, categoryLabel } from '../../utils/categories';
import { Badge } from '../common/Badge';
import { useVisualizationStore } from '../../stores/visualizationStore';
import { formatBytes, formatNumber } from '../../utils/formatters';
import {
  PieChart,
  FileCode,
  FolderTree,
  Box,
  Terminal,
  History,
  RotateCw,
} from 'lucide-react';

export const StorageAnalyticsDashboard: React.FC = () => {
  const { analyticsData, isLoadingAnalytics, fetchAnalytics } = useVisualizationStore();

  useEffect(() => {
    fetchAnalytics();
  }, [fetchAnalytics]);

  if (isLoadingAnalytics) {
    return (
      <Card padding="lg" className="text-center py-12 space-y-2">
        <RotateCw className="w-6 h-6 text-accent animate-spin mx-auto" />
        <h3 className="text-sm font-semibold text-primary">Loading breakdown</h3>
        <p className="text-xs text-muted max-w-sm mx-auto">
          Adding up folders, apps and file types.
        </p>
      </Card>
    );
  }

  if (!analyticsData) {
    return (
      <Card padding="lg" className="text-center py-12 space-y-2">
        <PieChart className="w-8 h-8 text-muted mx-auto" />
        <h3 className="text-sm font-semibold text-primary">Nothing to show yet</h3>
        <p className="text-xs text-muted max-w-sm mx-auto">
          Scan your drive to see what fills it.
        </p>
      </Card>
    );
  }

  return (
    <div className="space-y-4">
      {/* 1. Category & File Type Distributions Row */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        {/* Category Breakdown */}
        <Card padding="md" className="space-y-3">
          <div className="flex items-center justify-between">
            <h3 className="text-xs font-semibold text-primary flex items-center gap-1.5">
              <PieChart className="w-3.5 h-3.5 text-accent" />
              By type
            </h3>
            <span className="text-2xs text-muted">
              {analyticsData.categoryDistribution.length} categories
            </span>
          </div>

          <div className="space-y-2">
            {analyticsData.categoryDistribution.slice(0, 7).map((cat) => (
              <div key={cat.category} className="space-y-1">
                <div className="flex items-center justify-between text-xs">
                  <span className="capitalize font-medium text-primary">
                    {categoryLabel(cat.category)}
                  </span>
                  <div className="flex items-center gap-2 tabular-nums">
                    <span className="text-secondary">{formatBytes(cat.totalBytes)}</span>
                    <span className="text-muted text-2xs w-12 text-right">
                      {cat.percentage.toFixed(1)}%
                    </span>
                  </div>
                </div>

                <div className="w-full bg-elevated h-1.5 rounded-full overflow-hidden">
                  <div
                    className="anim-grow-x h-full rounded-full"
                    style={{ width: `${Math.min(cat.percentage, 100)}%`, backgroundColor: categoryColor(cat.category) }}
                  />
                </div>
              </div>
            ))}
          </div>
        </Card>

        {/* File Type / Extension Distribution */}
        <Card padding="md" className="space-y-3">
          <div className="flex items-center justify-between">
            <h3 className="text-xs font-semibold text-primary flex items-center gap-1.5">
              <FileCode className="w-3.5 h-3.5 text-warning" />
              By file extension
            </h3>
            <span className="text-2xs text-muted">Top 8 extensions</span>
          </div>

          <div className="space-y-2">
            {analyticsData.extensionDistribution.slice(0, 8).map((ext) => (
              <div key={ext.extension} className="space-y-1">
                <div className="flex items-center justify-between text-xs">
                  <div className="flex items-center gap-2">
                    <Badge variant="neutral" size="sm">.{ext.extension.toLowerCase()}</Badge>
                    <span className="text-2xs text-muted tabular-nums">{formatNumber(ext.fileCount)} files</span>
                  </div>
                  <div className="flex items-center gap-2 tabular-nums">
                    <span className="text-secondary">{formatBytes(ext.totalBytes)}</span>
                    <span className="text-muted text-2xs w-12 text-right">
                      {ext.percentage.toFixed(1)}%
                    </span>
                  </div>
                </div>

                <div className="w-full bg-elevated h-1.5 rounded-full overflow-hidden">
                  <div
                    className="anim-grow-x h-full rounded-full bg-primary/80"
                    style={{ width: `${Math.min(ext.percentage, 100)}%` }}
                  />
                </div>
              </div>
            ))}
          </div>
        </Card>
      </div>

      {/* 2. Largest Directories Ranking */}
      <Card padding="md" className="space-y-3">
        <div className="flex items-center justify-between">
          <h3 className="text-xs font-semibold text-primary flex items-center gap-1.5">
            <FolderTree className="w-3.5 h-3.5 text-accent" />
            Largest folders
          </h3>
        </div>

        <div className="border border-border rounded overflow-hidden text-xs">
          <table className="w-full text-left">
            <thead className="bg-elevated text-muted border-b border-border">
              <tr>
                <th className="px-3 py-2">Folder</th>
                <th className="px-3 py-2">Files</th>
                <th className="px-3 py-2">Subfolders</th>
                <th className="px-3 py-2">Size</th>
                <th className="px-3 py-2 text-right">Share</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {analyticsData.largestDirectories.map((dir) => (
                <tr key={dir.path} className="hover:bg-elevated/40 tabular-nums">
                  <td className="px-3 py-2 text-primary font-sans font-medium truncate max-w-sm" title={dir.path}>
                    <span className="flex items-center gap-1">
                      <span className="truncate">{dir.path}</span>
                      <PathActions path={dir.path} />
                    </span>
                  </td>
                  <td className="px-3 py-2 text-secondary">{formatNumber(dir.fileCount)}</td>
                  <td className="px-3 py-2 text-muted">{formatNumber(dir.dirCount)}</td>
                  <td className="px-3 py-2 text-accent font-semibold">{formatBytes(dir.totalBytes)}</td>
                  <td className="px-3 py-2 text-right text-secondary">{dir.percentage.toFixed(1)}%</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>

      {/* 3. Application & Developer Storage Row */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        {/* Application Storage */}
        <Card padding="md" className="space-y-3">
          <div className="flex items-center justify-between">
            <h3 className="text-xs font-semibold text-primary flex items-center gap-1.5">
              <Box className="w-3.5 h-3.5 text-primary" />
              Installed Application Footprint
            </h3>
            <span className="text-2xs text-muted">{analyticsData.applicationStorage.length} apps</span>
          </div>

          {analyticsData.applicationStorage.length === 0 ? (
            <p className="text-xs text-muted py-4 text-center">
              No application ownership signatures identified in this volume.
            </p>
          ) : (
            <div className="space-y-2">
              {analyticsData.applicationStorage.slice(0, 6).map((app) => (
                <div key={app.appName} className="flex items-center justify-between text-xs py-1 border-b border-border/40">
                  <span className="font-medium text-primary">{app.appName}</span>
                  <div className="flex items-center gap-3 tabular-nums">
                    <span className="text-muted text-2xs">{formatNumber(app.fileCount)} files</span>
                    <span className="text-accent font-semibold">{formatBytes(app.totalBytes)}</span>
                  </div>
                </div>
              ))}
            </div>
          )}
        </Card>

        {/* Developer Ecosystems */}
        <Card padding="md" className="space-y-3">
          <div className="flex items-center justify-between">
            <h3 className="text-xs font-semibold text-primary flex items-center gap-1.5">
              <Terminal className="w-3.5 h-3.5 text-warning" />
              Developer Ecosystem Allocation
            </h3>
            <span className="text-2xs text-muted">{analyticsData.developerStorage.length} ecosystems</span>
          </div>

          {analyticsData.developerStorage.length === 0 ? (
            <p className="text-xs text-muted py-4 text-center">
              No development project repositories detected on this volume.
            </p>
          ) : (
            <div className="space-y-2">
              {analyticsData.developerStorage.map((eco) => (
                <div key={eco.ecosystem} className="flex items-center justify-between text-xs py-1 border-b border-border/40">
                  <span className="font-medium text-primary">{eco.ecosystem}</span>
                  <div className="flex items-center gap-3 tabular-nums">
                    <span className="text-muted text-2xs">{eco.projectCount} projects</span>
                    <span className="text-warning font-semibold">{formatBytes(eco.totalBytes)}</span>
                  </div>
                </div>
              ))}
            </div>
          )}
        </Card>
      </div>

      {/* 4. Storage History Growth Over Time */}
      <Card padding="md" className="space-y-3">
        <div className="flex items-center justify-between">
          <h3 className="text-xs font-semibold text-primary flex items-center gap-1.5">
            <History className="w-3.5 h-3.5 text-secondary" />
            Storage History Snapshots Timeline
          </h3>
        </div>

        {analyticsData.historyTrends.length === 0 ? (
          <p className="text-xs text-muted py-4 text-center">
            No snapshots yet. One is saved after every scan.
          </p>
        ) : (
          <div className="border border-border rounded overflow-hidden text-xs">
            <table className="w-full text-left tabular-nums">
              <thead className="bg-elevated text-muted border-b border-border">
                <tr>
                  <th className="px-3 py-2 font-sans">Date</th>
                  <th className="px-3 py-2 font-sans">Name</th>
                  <th className="px-3 py-2 font-sans">Drive</th>
                  <th className="px-3 py-2 font-sans">Files</th>
                  <th className="px-3 py-2 font-sans text-right">Size</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {analyticsData.historyTrends.map((snap) => (
                  <tr key={snap.id} className="hover:bg-elevated/40">
                    <td className="px-3 py-2 text-secondary">{snap.createdAt}</td>
                    <td className="px-3 py-2 text-primary font-sans font-medium">{snap.label}</td>
                    <td className="px-3 py-2 text-muted">{snap.driveId}</td>
                    <td className="px-3 py-2 text-secondary">{formatNumber(snap.totalFiles)}</td>
                    <td className="px-3 py-2 text-right text-accent font-semibold">{formatBytes(snap.totalBytes)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>
    </div>
  );
};

