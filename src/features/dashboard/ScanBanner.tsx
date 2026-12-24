import React from 'react';
import { Pause, Play, Square } from 'lucide-react';
import { Button } from '../../components/common/Button';
import { useScanStore } from '../../stores/scanStore';
import { formatBytes, formatElapsed, formatNumber } from '../../utils/formatters';

/** Live progress of the running scan. */
export const ScanBanner: React.FC = () => {
  const { isPaused, progress, pauseScan, resumeScan, cancelScan } = useScanStore();
  if (!progress) return null;

  const figures = [
    { label: 'Files', value: formatNumber(progress.filesScanned) },
    { label: 'Folders', value: formatNumber(progress.dirsScanned) },
    { label: 'Size', value: formatBytes(progress.bytesScanned, 1) },
    { label: 'Time', value: formatElapsed(progress.elapsedMillis) },
  ];

  return (
    <section className="overflow-hidden rounded-xl border border-border bg-panel shadow-card">
      <div className="h-0.5 overflow-hidden bg-elevated">
        {!isPaused && (
          <div className="h-full w-1/3 bg-primary" style={{ animation: 'slide-track 1.6s ease-in-out infinite' }} />
        )}
      </div>
      <div className="flex flex-wrap items-center gap-x-8 gap-y-4 px-5 py-4">
        <div className="min-w-0 flex-1 basis-56">
          <div className="flex items-center gap-2.5 text-xs font-medium">
            <span className={`h-2 w-2 rounded-full ${isPaused ? 'bg-warning' : 'live-dot bg-primary'}`} />
            {isPaused ? 'Scan paused' : 'Scanning'}
          </div>
          <p className="mt-1 truncate text-2xs text-muted" title={progress.currentPath}>
            {progress.currentFile || progress.currentPath}
          </p>
        </div>
        <dl className="flex gap-7">
          {figures.map(({ label, value }) => (
            <div key={label}>
              <dt className="text-3xs text-muted">{label}</dt>
              <dd className="text-sm font-semibold tabular-nums tracking-tight">{value}</dd>
            </div>
          ))}
        </dl>
        <div className="flex gap-2">
          <Button
            size="sm"
            variant="outline"
            icon={isPaused ? <Play className="h-3.5 w-3.5" /> : <Pause className="h-3.5 w-3.5" />}
            onClick={isPaused ? resumeScan : pauseScan}
          >
            {isPaused ? 'Resume' : 'Pause'}
          </Button>
          <Button size="sm" variant="ghost" icon={<Square className="h-3.5 w-3.5" />} onClick={cancelScan}>
            Stop
          </Button>
        </div>
      </div>
    </section>
  );
};
