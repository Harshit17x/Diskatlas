import React, { useEffect, useRef, useState } from 'react';
import { isAndroid, isWindows } from '../../utils/platform';
import { Download } from 'lucide-react';
import { exportScan } from '../../utils/paths';
import { Button } from './Button';

const FORMATS = [
  { id: 'csv', label: 'CSV', detail: isAndroid ? 'For Sheets or Excel' : isWindows ? 'For Excel' : 'For Excel or Numbers' },
  { id: 'json', label: 'JSON', detail: 'For scripts' },
] as const;

export const ExportMenu: React.FC = () => {
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const close = (e: PointerEvent) => {
      if (!ref.current?.contains(e.target as Node)) setOpen(false);
    };
    window.addEventListener('pointerdown', close);
    return () => window.removeEventListener('pointerdown', close);
  }, [open]);

  return (
    <div ref={ref} className="relative" onKeyDown={(e) => e.key === 'Escape' && setOpen(false)}>
      <Button
        variant="outline"
        icon={<Download className="h-3.5 w-3.5" />}
        loading={busy}
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => setOpen(!open)}
      >
        Export
      </Button>
      {open && (
        <div role="menu" className="anim-pop absolute right-0 top-full z-30 mt-2 w-52 rounded-lg border border-border bg-panel p-1 shadow-float">
          {FORMATS.map((format) => (
            <button
              key={format.id}
              role="menuitem"
              onClick={async () => {
                setOpen(false);
                setBusy(true);
                await exportScan(format.id);
                setBusy(false);
              }}
              className="flex w-full items-baseline justify-between rounded px-3 py-2 text-xs transition-colors hover:bg-elevated"
            >
              <span className="font-medium">{format.label}</span>
              <span className="text-2xs text-muted">{format.detail}</span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
};
