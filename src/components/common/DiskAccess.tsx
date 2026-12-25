import React, { useCallback, useEffect, useState } from 'react';
import { ShieldAlert, ShieldCheck, X } from 'lucide-react';
import { useNoticeStore } from '../../stores/noticeStore';
import type { DiskAccessState } from '../../types/bindings';
import { isAndroid } from '../../utils/platform';
import { safeInvoke } from '../../utils/tauri';
import { Button } from './Button';
import { Card } from './Card';

const DISMISSED_KEY = 'diskatlas_disk_access_dismissed';

const TEXT = isAndroid
  ? {
      name: 'All files access',
      title: 'DiskAtlas cannot see your files yet',
      banner: 'Turn on All files access, then come back and scan. Your file names and sizes stay on this phone.',
      on: 'Scans can read your shared storage.',
      off: 'Without it, scans find almost nothing.',
      button: 'Allow access',
    }
  : {
      name: 'Full Disk Access',
      title: 'Some folders are hidden from DiskAtlas',
      banner: 'Turn on Full Disk Access to count Mail, Messages and backups, and to stop the permission questions.',
      on: 'Scans can read your protected folders.',
      off: 'Scans skip Mail, Messages, backups and other protected folders. Turn on DiskAtlas in the list, then reopen it and scan again.',
      button: 'Open System Settings',
    };

/** Whether the system lets the app read everything. Checked again when the person comes back. */
export function useDiskAccess() {
  const [access, setAccess] = useState<DiskAccessState>('unknown');
  const check = useCallback(async () => {
    const res = await safeInvoke<DiskAccessState>('get_disk_access');
    if (res.ok) setAccess(res.data);
  }, []);
  useEffect(() => {
    void check();
    window.addEventListener('focus', check);
    document.addEventListener('visibilitychange', check);
    return () => {
      window.removeEventListener('focus', check);
      document.removeEventListener('visibilitychange', check);
    };
  }, [check]);
  return access;
}

const openSettings = async () => {
  const res = await safeInvoke<void>('open_disk_access_settings');
  if (!res.ok) useNoticeStore.getState().show(res.error.message, { tone: 'error' });
};

/** Dashboard message, shown until access is given or the message is closed. */
export const DiskAccessBanner: React.FC = () => {
  const access = useDiskAccess();
  const [dismissed, setDismissed] = useState(() => localStorage.getItem(DISMISSED_KEY) === '1');
  // On Android nothing works without it, so there the message stays.
  if (access !== 'limited' || (dismissed && !isAndroid)) return null;
  return (
    <Card padding="md" className="anim-fade flex flex-wrap items-center gap-4">
      <ShieldAlert className="h-5 w-5 flex-shrink-0 text-warning" />
      <div className="min-w-[200px] flex-1">
        <h2 className="text-xs font-semibold">{TEXT.title}</h2>
        <p className="mt-0.5 text-2xs text-secondary">
          {TEXT.banner}
        </p>
      </div>
      <Button size="sm" variant="outline" onClick={openSettings}>
        {TEXT.button}
      </Button>
      {!isAndroid && (
        <button
          aria-label="Dismiss"
          title="Dismiss"
          onClick={() => {
            localStorage.setItem(DISMISSED_KEY, '1');
            setDismissed(true);
          }}
          className="rounded p-1.5 text-muted transition-colors hover:bg-elevated hover:text-primary"
        >
          <X className="h-3.5 w-3.5" />
        </button>
      )}
    </Card>
  );
};

/** Settings row with the current state. Not shown on systems without this setting. */
export const DiskAccessSetting: React.FC = () => {
  const access = useDiskAccess();
  if (access === 'unknown') return null;
  const Icon = access === 'full' ? ShieldCheck : ShieldAlert;
  return (
    <Card padding="md" className="flex flex-wrap items-center justify-between gap-4">
      <div className="min-w-[200px] flex-1">
        <h2 className="flex items-center gap-2 text-xs font-semibold">
          <Icon className={`h-4 w-4 ${access === 'full' ? 'text-success' : 'text-warning'}`} />
          {TEXT.name} is {access === 'full' ? 'on' : 'off'}
        </h2>
        <p className="mt-0.5 text-2xs text-secondary">
          {access === 'full' ? TEXT.on : TEXT.off}
        </p>
      </div>
      <Button size="sm" variant="outline" onClick={openSettings}>
        {TEXT.button}
      </Button>
    </Card>
  );
};
