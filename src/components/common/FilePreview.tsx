import React, { useEffect, useState } from 'react';
import { ExternalLink, File, Folder, Loader2, Trash2 } from 'lucide-react';
import { useCleanupStore } from '../../stores/cleanupStore';
import { useNoticeStore } from '../../stores/noticeStore';
import { usePreviewStore } from '../../stores/previewStore';
import { useUIStore } from '../../stores/uiStore';
import type { FilePreview as Preview } from '../../types/bindings';
import { formatBytes, formatTimestamp } from '../../utils/formatters';
import { BIN, DEVICE } from '../../utils/platform';
import { safeInvoke } from '../../utils/tauri';
import { Button } from './Button';
import { Modal } from './Modal';
import { PathActions } from './PathActions';

/** A quick look at one file or folder, so you can tell whether you still need it. */
export const FilePreview: React.FC = () => {
  const { path, shownPath, close } = usePreviewStore();
  const [preview, setPreview] = useState<Preview | null>(null);
  const [error, setError] = useState<string | null>(null);
  const { cleanupPlan, selectedIds, toggleCandidateSelection, confirmationModalOpen } = useCleanupStore();

  const activeTab = useUIStore((state) => state.activeTab);

  useEffect(() => {
    setPreview(null);
    setError(null);
    if (!path) return;
    let current = true;
    void safeInvoke<Preview>('preview_file', { path }).then((res) => {
      if (!current) return;
      if (res.ok) setPreview(res.data);
      else setError(res.error.message);
    });
    return () => {
      current = false;
    };
  }, [path]);

  useEffect(() => {
    if (!path) return;
    // Close only the preview, not the window it was opened from.
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      e.stopImmediatePropagation();
      close();
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [path, close]);

  if (!path || !shownPath) return null;

  const inTrash = shownPath !== path;
  const planned = inTrash ? undefined : cleanupPlan?.candidates.find((c) => c.path === path);
  // In the Cleanup Center the preview adds to the selection. Elsewhere it deletes this one file.
  const candidate = activeTab === 'cleanup' && !confirmationModalOpen && !planned?.isBlocked ? planned : undefined;
  const canDelete =
    preview !== null && !preview.isDirectory && !inTrash && !candidate && !planned?.isBlocked && !confirmationModalOpen;
  const isSelected = candidate !== undefined && selectedIds.has(candidate.id);
  const openFile = async () => {
    const res = await safeInvoke<void>('open_file', { path });
    if (!res.ok) useNoticeStore.getState().show(res.error.message, { tone: 'error' });
  };

  return (
    <div className="relative z-[60]">
      <Modal
        isOpen
        onClose={close}
        title={shownPath.split(/[\\/]/).filter(Boolean).at(-1) ?? shownPath}
        description={preview ? details(preview) : undefined}
        maxWidth="xl"
        footer={
          (preview?.canOpen || candidate || canDelete) && <>
            {preview?.canOpen && (
              <Button variant="outline" icon={<ExternalLink className="h-4 w-4" />} onClick={() => void openFile()}>
                {preview.kind === 'video' || preview.kind === 'audio' ? 'Play' : 'Open'}
              </Button>
            )}
            {canDelete && (
              <Button variant="danger" icon={<Trash2 className="h-4 w-4" />} onClick={() => { close(); askToDelete(preview); }}>
                Delete…
              </Button>
            )}
            {candidate && (
              <Button variant={isSelected ? 'secondary' : 'danger'} onClick={() => { toggleCandidateSelection(candidate.id); close(); }}>
                {isSelected ? 'Keep it' : 'Select to clean up'}
              </Button>
            )}
          </>
        }
      >
        <div className="flex items-center justify-between gap-3">
          <p className="break-all text-2xs text-muted">{shownPath}</p>
          {!inTrash && <PathActions path={path} withPreview={false} className="-my-2" />}
        </div>
        {error ? (
          <Message>{error}</Message>
        ) : preview ? (
          <Contents preview={preview} />
        ) : (
          <div className="flex h-48 items-center justify-center text-muted" role="status" aria-label="Loading the preview">
            <Loader2 className="h-5 w-5 animate-spin" />
          </div>
        )}
      </Modal>
    </div>
  );
};

const CATEGORIES: Partial<Record<Preview['kind'], string>> = {
  image: 'images',
  video: 'videos',
  audio: 'audio',
  document: 'documents',
  text: 'documents',
};

/** Goes through the same review and safety checks as every other cleanup. */
function askToDelete({ path, name, sizeBytes, kind, inCloud }: Preview) {
  useCleanupStore.getState().openDirectCleanupConfirmation({
    title: `Delete ${name}`,
    source: 'preview',
    items: [
      {
        id: `preview-${path}`,
        path,
        name,
        sizeBytes,
        category: CATEGORIES[kind] ?? 'unknown',
        group: 'review_required',
        riskLevel: 'moderate',
        reason: 'You chose this file from its preview.',
        confidence: 1,
        recoverableBytes: sizeBytes,
        expectedConsequences: 'The file is no longer in its folder.',
        recommendedAction: `Move to the ${BIN}.`,
        isCloudSynced: inCloud,
        cloudWarning: null,
        isBlocked: false,
        blockReason: null,
        selected: true,
        existsOnDisk: true,
      },
    ],
    onSuccess: ({ results: [result] }) => {
      const { show } = useNoticeStore.getState();
      if (result?.status !== 'success') show(result?.errorMessage ?? `${name} could not be deleted.`, { tone: 'error' });
      else show(result.cleanupMethod === 'recycle_bin' ? `Moved ${name} to the ${BIN}.` : `Deleted ${name}.`);
    },
  });
}

function details(preview: Preview): string {
  const parts = preview.isDirectory ? ['Folder'] : [formatBytes(preview.sizeBytes, 1)];
  if (preview.modifiedAt) parts.push(`Changed ${formatTimestamp(new Date(preview.modifiedAt * 1000).toISOString())}`);
  return parts.join(' · ');
}

const Message: React.FC<{ children: React.ReactNode }> = ({ children }) => (
  <p className="rounded-lg border border-border bg-elevated/40 px-4 py-10 text-center text-secondary">{children}</p>
);

const Contents: React.FC<{ preview: Preview }> = ({ preview }) => {
  const { kind, dataUrl, text, entries, isCut } = preview;
  const [isBroken, setIsBroken] = useState(false);

  if (preview.inCloud) {
    return <Message>This file is only in the cloud. A preview would download it to this {DEVICE}.</Message>;
  }
  if (kind === 'folder') {
    if (entries.length === 0) return <Message>This folder is empty.</Message>;
    return (
      <div>
        <ul className="divide-y divide-border rounded-lg border border-border">
          {entries.map((entry) => (
            <li key={entry.name} className="flex items-center gap-2.5 px-3 py-2">
              {entry.isDirectory ? <Folder className="h-3.5 w-3.5 shrink-0 text-muted" /> : <File className="h-3.5 w-3.5 shrink-0 text-muted" />}
              <span className="min-w-0 flex-1 truncate">{entry.name}</span>
              {entry.sizeBytes !== null && <span className="tabular-nums text-secondary">{formatBytes(entry.sizeBytes, 1)}</span>}
            </li>
          ))}
        </ul>
        {isCut && <p className="mt-2 text-2xs text-muted">There is more in this folder.</p>}
      </div>
    );
  }
  if (text !== null) {
    return (
      <div>
        <pre className="max-h-[45vh] overflow-auto whitespace-pre-wrap break-words rounded-lg border border-border bg-elevated/40 p-3 font-mono text-2xs leading-relaxed">
          {text}
        </pre>
        {isCut && <p className="mt-2 text-2xs text-muted">This is only the beginning of the file.</p>}
      </div>
    );
  }
  if (dataUrl && !isBroken) {
    if (kind === 'audio') return <audio controls src={dataUrl} onError={() => setIsBroken(true)} className="w-full" />;
    return (
      <img
        src={dataUrl}
        alt={`Preview of ${preview.name}`}
        onError={() => setIsBroken(true)}
        className="mx-auto max-h-[50vh] max-w-full rounded-lg border border-border bg-elevated object-contain"
      />
    );
  }
  if (preview.sizeBytes === 0) return <Message>This file is empty.</Message>;
  if (preview.canOpen) return <Message>There is no preview, but you can open the file.</Message>;
  return <Message>There is no preview for this kind of file.</Message>;
};
