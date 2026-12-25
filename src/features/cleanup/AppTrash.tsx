import React, { useCallback, useEffect, useState } from 'react';
import { usePreviewStore } from '../../stores/previewStore';
import { File, Folder, RotateCcw, Trash2 } from 'lucide-react';
import { Button } from '../../components/common/Button';
import { Card } from '../../components/common/Card';
import { Modal } from '../../components/common/Modal';
import { useDriveStore } from '../../stores/driveStore';
import { useNoticeStore } from '../../stores/noticeStore';
import type { TrashItem } from '../../types/bindings';
import { formatBytes, formatTimestamp } from '../../utils/formatters';
import { safeInvoke } from '../../utils/tauri';

interface AppTrashProps {
  /** Changes when something may have been moved to the trash. */
  refreshKey: unknown;
  onCount: (count: number) => void;
}

/** Android has no trash for every kind of file, so DiskAtlas keeps its own. */
export const AppTrash: React.FC<AppTrashProps> = ({ refreshKey, onCount }) => {
  const [items, setItems] = useState<TrashItem[] | null>(null);
  const [toDelete, setToDelete] = useState<TrashItem[] | null>(null);
  const [busy, setBusy] = useState(false);
  const show = useNoticeStore((state) => state.show);

  const load = useCallback(async () => {
    const res = await safeInvoke<TrashItem[]>('get_app_trash');
    if (!res.ok) return show(res.error.message, { tone: 'error' });
    setItems(res.data);
    onCount(res.data.length);
  }, [onCount, show]);

  useEffect(() => {
    void load();
  }, [load, refreshKey]);

  const restore = async (item: TrashItem) => {
    setBusy(true);
    const res = await safeInvoke<void>('restore_app_trash', { id: item.id });
    setBusy(false);
    if (res.ok) show(`Put back ${item.name}. Scan again to count it.`);
    else show(res.error.message, { tone: 'error' });
    void load();
  };

  const deleteForGood = async () => {
    if (!toDelete) return;
    setBusy(true);
    const res = await safeInvoke<number>('delete_app_trash', { ids: toDelete.map((item) => item.id) });
    setBusy(false);
    if (res.ok) show(`Freed ${formatBytes(total(toDelete), 1)}`);
    else show(res.error.message, { tone: 'error' });
    setToDelete(null);
    void load();
    void useDriveStore.getState().fetchDrives();
  };

  if (!items) return null;
  if (items.length === 0) {
    return <Card className="p-8 text-center text-xs text-secondary">The trash is empty.</Card>;
  }
  return (
    <div className="space-y-3">
      <Card padding="md" className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="text-lg font-semibold tracking-tight">{formatBytes(total(items), 1)}</h2>
          <p className="mt-0.5 text-2xs text-secondary">Still uses space until you empty the trash.</p>
        </div>
        <Button variant="danger" icon={<Trash2 className="h-4 w-4" />} disabled={busy} onClick={() => setToDelete(items)}>
          Empty trash
        </Button>
      </Card>
      <Card padding="none" className="divide-y divide-border overflow-hidden">
        {items.map((item) => (
          <div key={item.id} className="flex items-center gap-3 px-4 py-3">
            {item.isDirectory ? (
              <Folder className="h-4 w-4 flex-shrink-0 text-muted" />
            ) : (
              <File className="h-4 w-4 flex-shrink-0 text-muted" />
            )}
            <button
              type="button"
              onClick={() => usePreviewStore.getState().open(item.contentPath, item.originalPath)}
              title="Preview"
              className="min-w-0 flex-1 text-left"
            >
              <p className="truncate text-xs font-medium">{item.name}</p>
              <p className="truncate text-3xs text-muted">{item.originalPath}</p>
              <p className="text-3xs tabular-nums text-secondary">
                {formatBytes(item.sizeBytes, 1)} · {formatTimestamp(new Date(item.trashedAt * 1000).toISOString())}
              </p>
            </button>
            <Button size="sm" variant="outline" disabled={busy} onClick={() => restore(item)} aria-label={`Put back ${item.name}`}>
              <RotateCcw className="h-4 w-4" />
            </Button>
            <Button size="sm" variant="ghost" disabled={busy} onClick={() => setToDelete([item])} aria-label={`Delete ${item.name} for good`}>
              <Trash2 className="h-4 w-4 text-danger" />
            </Button>
          </div>
        ))}
      </Card>

      <Modal
        isOpen={toDelete !== null}
        onClose={() => !busy && setToDelete(null)}
        title={toDelete?.length === 1 ? `Delete ${toDelete[0].name}?` : `Delete ${toDelete?.length} items?`}
        footer={
          <>
            <Button variant="ghost" disabled={busy} onClick={() => setToDelete(null)}>
              Cancel
            </Button>
            <Button variant="danger" loading={busy} onClick={deleteForGood}>
              Delete for good
            </Button>
          </>
        }
      >
        <p className="text-secondary">
          This frees {formatBytes(total(toDelete ?? []), 1)} and cannot be undone.
        </p>
      </Modal>
    </div>
  );
};

const total = (items: TrashItem[]) => items.reduce((sum, item) => sum + item.sizeBytes, 0);
