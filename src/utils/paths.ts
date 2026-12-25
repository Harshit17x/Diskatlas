import type { ExportResult } from '../types/bindings';
import { useNoticeStore } from '../stores/noticeStore';
import { useUIStore } from '../stores/uiStore';
import { formatNumber } from './formatters';
import { resolvePreferredSessionId } from './session';
import { isAndroid, isMac } from './platform';
import { safeInvoke } from './tauri';

export const FILE_MANAGER = isAndroid
  ? 'Files'
  : isMac
  ? 'Finder'
  : /Win/i.test(navigator.userAgent)
  ? 'File Explorer'
  : 'file manager';

export async function revealPath(path: string) {
  const res = await safeInvoke<void>('reveal_path', { path });
  if (!res.ok) useNoticeStore.getState().show(res.error.message, { tone: 'error' });
}

export async function copyPath(path: string) {
  const { show } = useNoticeStore.getState();
  try {
    await navigator.clipboard.writeText(path);
    show('Path copied');
  } catch {
    show('Could not copy the path', { tone: 'error' });
  }
}

export function openInExplorer(path: string) {
  const ui = useUIStore.getState();
  ui.setRequestedExplorerView('treemap');
  ui.setRequestedExplorerPath(path);
  ui.setActiveTab('explorer');
}

/** Saves the scan on screen, or the latest one, to the Downloads folder. */
export async function exportScan(format: 'csv' | 'json') {
  const { show } = useNoticeStore.getState();
  show('Exporting the scan', { tone: 'busy' });
  const res = await safeInvoke<ExportResult>('export_scan', {
    format,
    sessionId: resolvePreferredSessionId() ?? null,
  });
  if (!res.ok) return show(res.error.message, { tone: 'error' });
  const { path, folders, files } = res.data;
  show(`Saved ${formatNumber(folders)} folders and ${formatNumber(files)} files to Downloads`, {
    action: { label: `Show in ${FILE_MANAGER}`, run: () => void revealPath(path) },
  });
}
