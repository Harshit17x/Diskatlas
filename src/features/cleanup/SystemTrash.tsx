import React, { useCallback, useEffect, useState } from 'react';
import { Trash2 } from 'lucide-react';
import { Button } from '../../components/common/Button';
import { Card } from '../../components/common/Card';
import { useNoticeStore } from '../../stores/noticeStore';
import { formatBytes } from '../../utils/formatters';
import { BIN } from '../../utils/platform';
import { useRefresh } from '../../utils/refresh';
import { safeInvoke } from '../../utils/tauri';

/** Files in the Trash still use space, which is easy to forget. Hidden when it is empty. */
export const SystemTrash: React.FC = () => {
  const [bytes, setBytes] = useState<number | null>(null);

  const load = useCallback(async () => {
    const res = await safeInvoke<number | null>('get_system_trash_size');
    if (res.ok) setBytes(res.data);
  }, []);

  useEffect(() => {
    void load();
    // The person may have emptied it in the meantime.
    window.addEventListener('focus', load);
    return () => window.removeEventListener('focus', load);
  }, [load]);
  useRefresh((change) => {
    if (change === 'deleted') void load();
  });

  const open = async () => {
    const res = await safeInvoke<void>('open_system_trash');
    if (!res.ok) useNoticeStore.getState().show(res.error.message, { tone: 'error' });
  };

  if (!bytes) return null;
  return (
    <Card padding="sm" className="anim-fade flex flex-wrap items-center gap-3 px-4 text-xs">
      <Trash2 className="h-4 w-4 flex-shrink-0 text-muted" />
      <p className="min-w-[200px] flex-1 text-secondary">
        The {BIN} holds <strong className="tabular-nums text-primary">{formatBytes(bytes)}</strong>. Empty it to free
        the space.
      </p>
      <Button size="sm" variant="outline" onClick={open}>
        Open {BIN}
      </Button>
    </Card>
  );
};
