import React, { useEffect, useState } from 'react';
import { Card } from '../../components/common/Card';
import { PathActions } from '../../components/common/PathActions';
import type { DirectoryDeltaItem, FolderChanges } from '../../types/bindings';
import { formatBytes, formatTimestamp } from '../../utils/formatters';
import { openInExplorer } from '../../utils/paths';
import { safeInvoke } from '../../utils/tauri';

const ROWS = 5;

/** The folders that grew and shrank most since the scan before. Empty until two can be compared. */
export const ChangesCard: React.FC<{ sessionId: string }> = ({ sessionId }) => {
  const [changes, setChanges] = useState<FolderChanges | null>(null);

  useEffect(() => {
    let current = true;
    void safeInvoke<FolderChanges | null>('get_folder_changes').then((res) => {
      if (current) setChanges(res.ok ? res.data : null);
    });
    return () => {
      current = false;
    };
  }, [sessionId]);

  if (!changes) return null;
  const grew = changes.folders.filter((f) => f.deltaBytes > 0).slice(0, ROWS);
  const shrank = changes.folders.filter((f) => f.deltaBytes < 0).slice(0, ROWS);
  const max = Math.max(...[...grew, ...shrank].map((f) => Math.abs(f.deltaBytes)), 1);
  const total = changes.sizeDeltaBytes;

  return (
    <Card padding="lg" className="lg:col-span-2">
      <div className="mb-4 flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
        <h2 className="text-sm font-semibold tracking-tight">What changed</h2>
        <p className="text-2xs tabular-nums text-secondary">
          {total === 0 ? 'No change' : `${formatBytes(Math.abs(total), 1)} ${total > 0 ? 'more' : 'less'}`} than on{' '}
          {formatTimestamp(changes.previousScanAt)}
        </p>
      </div>
      <div className="grid grid-cols-1 gap-x-10 gap-y-6 md:grid-cols-2">
        <ChangeList title="Grew" folders={grew} max={max} />
        <ChangeList title="Shrank" folders={shrank} max={max} />
      </div>
    </Card>
  );
};

const ChangeList: React.FC<{ title: string; folders: DirectoryDeltaItem[]; max: number }> = ({ title, folders, max }) => (
  <section>
    <h3 className="mb-1 text-2xs text-secondary">{title}</h3>
    {folders.length === 0 && <p className="py-2 text-2xs text-muted">No folder changed by 20 MB or more.</p>}
    <ul className="-mx-2">
      {folders.map((folder, i) => {
        const removed = folder.targetSizeBytes === 0;
        const content = (
          <>
            <span className="flex items-baseline justify-between gap-4 text-xs">
              <span className="min-w-0 truncate">
                <span className="font-medium">{folder.path.split(/[\\/]/).filter(Boolean).pop() ?? folder.path}</span>
                <span className="ml-2 text-3xs text-muted">{folder.path}</span>
              </span>
              <span className="flex-shrink-0 font-medium tabular-nums">
                {folder.deltaBytes > 0 ? '+' : '−'}
                {formatBytes(Math.abs(folder.deltaBytes), 1)}
              </span>
            </span>
            <span className="mt-1.5 block h-1.5 overflow-hidden rounded-full bg-elevated">
              <span
                className={`anim-grow-x block h-full rounded-full ${folder.deltaBytes > 0 ? 'bg-primary/80' : 'bg-muted'}`}
                style={{ width: `${(Math.abs(folder.deltaBytes) / max) * 100}%`, animationDelay: `${i * 45}ms` }}
              />
            </span>
          </>
        );
        return (
          <li key={folder.path} className="flex items-center gap-1 rounded pr-1 transition-colors hover:bg-elevated/70">
            {removed ? (
              <div className="min-w-0 flex-1 px-2 py-2" title={`${folder.path} is gone or almost empty`}>
                {content}
              </div>
            ) : (
              <button
                title={`Open ${folder.path}`}
                onClick={() => openInExplorer(folder.path)}
                className="min-w-0 flex-1 px-2 py-2 text-left"
              >
                {content}
              </button>
            )}
            {/* Kept in place when hidden, so every bar has the same scale. */}
            <PathActions path={folder.path} className={removed ? 'invisible' : ''} />
          </li>
        );
      })}
    </ul>
  </section>
);
