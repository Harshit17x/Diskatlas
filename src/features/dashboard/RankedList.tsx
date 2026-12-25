import React, { useState } from 'react';
import { Tabs } from '../../components/common/Tabs';
import type { StorageAnalyticsData } from '../../types/bindings';
import { formatBytes, formatNumber } from '../../utils/formatters';

type RankedView = 'folders' | 'apps' | 'types';

interface RankedListProps {
  data: StorageAnalyticsData;
  onOpenFolder: (path: string) => void;
}

/** Folders that only hold everything else: the drive itself, the users folder and a home folder. */
const isContainer = (path: string) =>
  /^([A-Z]:)?[\\/]*((Users|home)([\\/][^\\/]+)?[\\/]*)?$/i.test(path) ||
  /^\/storage(\/emulated(\/\d+)?|\/[^/]+)?\/?$/.test(path);

/** Leaves out folders that are nearly all of a larger folder already in the list. */
function withoutRepeats<T extends { path: string; totalBytes: number }>(folders: T[]): T[] {
  const kept: T[] = [];
  for (const folder of folders) {
    const repeats = kept.some(
      (k) => /[\\/]/.test(folder.path.charAt(k.path.length)) && folder.path.startsWith(k.path) && folder.totalBytes > k.totalBytes * 0.9
    );
    if (!repeats) kept.push(folder);
  }
  return kept;
}

/** The largest folders, apps or file types, with bars on one shared scale. */
export const RankedList: React.FC<RankedListProps> = ({ data, onOpenFolder }) => {
  const [view, setView] = useState<RankedView>('folders');

  const rows = {
    folders: withoutRepeats(data.largestDirectories.filter((d) => !isContainer(d.path))).map((d) => ({
      key: d.path, label: d.name || d.path, detail: d.path, files: d.fileCount, bytes: d.totalBytes, path: d.path as string | null,
    })),
    apps: data.applicationStorage.map((a) => ({
      key: a.appName, label: a.appName, detail: '', files: a.fileCount, bytes: a.totalBytes, path: null,
    })),
    types: data.extensionDistribution.map((e) => ({
      key: e.extension, label: e.extension ? `.${e.extension.replace(/^\./, '')}` : 'No extension', detail: '', files: e.fileCount, bytes: e.totalBytes, path: null,
    })),
  }[view].slice(0, 7);
  const max = Math.max(...rows.map((r) => r.bytes), 1);

  return (
    <>
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-sm font-semibold tracking-tight">Largest items</h2>
        <Tabs
          activeTab={view}
          onChange={(id) => setView(id as RankedView)}
          tabs={[
            { id: 'folders', label: 'Folders' },
            { id: 'apps', label: 'Apps' },
            { id: 'types', label: 'File types' },
          ]}
        />
      </div>
      <div key={view} className="-mx-2">
        {rows.length === 0 && <p className="px-2 py-8 text-center text-2xs text-muted">Nothing found in the last scan.</p>}
        {rows.map((row, i) => {
          const content = (
            <>
              <span className="flex items-baseline justify-between gap-4 text-xs">
                <span className="min-w-0 truncate">
                  <span className="font-medium">{row.label}</span>
                  {row.detail && <span className="ml-2 text-3xs text-muted">{row.detail}</span>}
                </span>
                <span className="flex-shrink-0 tabular-nums">
                  <span className="mr-3 text-3xs text-muted opacity-0 transition-opacity group-hover:opacity-100 group-focus-visible:opacity-100">
                    {formatNumber(row.files)} files
                  </span>
                  <span className="font-medium">{formatBytes(row.bytes, 1)}</span>
                </span>
              </span>
              <span className="mt-1.5 block h-1.5 overflow-hidden rounded-full bg-elevated">
                <span
                  className="anim-grow-x block h-full rounded-full bg-primary/80 transition-colors group-hover:bg-primary"
                  style={{ width: `${(row.bytes / max) * 100}%`, animationDelay: `${i * 45}ms` }}
                />
              </span>
            </>
          );
          const base = 'group block w-full rounded px-2 py-2 text-left transition-colors hover:bg-elevated/70';
          return row.path ? (
            <button key={row.key} title={`Open ${row.path}`} onClick={() => onOpenFolder(row.path!)} className={base}>
              {content}
            </button>
          ) : (
            <div key={row.key} className={base}>
              {content}
            </div>
          );
        })}
      </div>
    </>
  );
};
