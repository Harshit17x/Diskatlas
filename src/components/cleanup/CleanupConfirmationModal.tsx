import React, { useState } from 'react';
import { usePreviewStore } from '../../stores/previewStore';
import { Modal } from '../common/Modal';
import { Button } from '../common/Button';
import { categoryLabel } from '../../utils/categories';
import { Badge } from '../common/Badge';
import { useCleanupStore } from '../../stores/cleanupStore';
import { formatBytes, countOf } from '../../utils/formatters';
import { isAndroid } from '../../utils/platform';
import {
  AlertTriangle,
  Trash2,
  CloudOff,
  RotateCcw,
  CheckCircle2,
  Loader2,
  FileText,
  AlertOctagon,
} from 'lucide-react';

const PHRASE = 'CONFIRM_CLEANUP';

export const CleanupConfirmationModal: React.FC = () => {
  const {
    cleanupPlan,
    selectedIds,
    pendingDirectCleanup,
    clearPendingDirectCleanup,
    useRecycleBin,
    setUseRecycleBin,
    confirmationModalOpen,
    setConfirmationModalOpen,
    executeCleanup,
    executePendingDirectCleanup,
    executingCleanup,
    error,
  } = useCleanupStore();

  const [inputPhrase, setInputPhrase] = useState('');

  if (!confirmationModalOpen) return null;

  const isDirectMode = pendingDirectCleanup !== null;
  const selectedCandidates = isDirectMode
    ? pendingDirectCleanup.items
    : cleanupPlan
    ? cleanupPlan.candidates.filter((c) => selectedIds.has(c.id))
    : [];

  if (selectedCandidates.length === 0) return null;

  const totalReclaimableBytes = selectedCandidates.reduce((acc, c) => acc + c.sizeBytes, 0);
  const cloudSyncedItems = selectedCandidates.filter((c) => c.isCloudSynced);
  const reviewRequiredItems = selectedCandidates.filter((c) => c.group === 'review_required');

  const isConfirmed = inputPhrase.trim() === PHRASE;
  const isFromPreview = pendingDirectCleanup?.source === 'preview';
  // Typing is awkward on a phone, and too much for one file that can be put back.
  const canTickToConfirm = useRecycleBin && (isAndroid || isFromPreview);

  const handleClose = () => {
    if (executingCleanup) return;
    setInputPhrase('');
    clearPendingDirectCleanup();
    setConfirmationModalOpen(false);
  };

  const handleExecute = async () => {
    if (!isConfirmed || executingCleanup) return;
    const success = isDirectMode
      ? await executePendingDirectCleanup(inputPhrase.trim())
      : await executeCleanup(inputPhrase.trim());
    if (success) {
      setInputPhrase('');
    }
  };

  return (
    <Modal
      isOpen={confirmationModalOpen}
      onClose={handleClose}
      title={isDirectMode ? pendingDirectCleanup.title : 'Review before cleaning'}
      description="Nothing is touched until you confirm below."
      maxWidth="lg"
      footer={
        <div className="flex items-center justify-between w-full">
          <Button
            variant="ghost"
            size="sm"
            onClick={handleClose}
            disabled={executingCleanup}
          >
            Cancel
          </Button>
          <Button
            variant="danger"
            size="sm"
            onClick={handleExecute}
            disabled={!isConfirmed || executingCleanup}
            icon={
              executingCleanup ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <Trash2 className="w-4 h-4" />
              )
            }
          >
            {executingCleanup ? 'Cleaning up...' : useRecycleBin ? 'Move items' : 'Delete for good'}
          </Button>
        </div>
      }
    >
      <div className="space-y-4 max-h-[68vh] overflow-y-auto pr-1">
        {/* Error notification */}
        {error && (
          <div className="p-3 bg-danger/10 border border-danger/30 rounded text-xs text-danger flex items-start gap-2">
            <AlertOctagon className="w-4 h-4 shrink-0 mt-0.5" />
            <span>{error}</span>
          </div>
        )}

        {/* 1. Summary Metrics */}
        <div className="grid grid-cols-2 gap-3 p-3 bg-elevated/40 border border-border rounded">
          <div>
            <span className="text-2xs text-secondary tabular-nums">Items</span>
            <div className="text-base font-semibold text-primary mt-0.5">
              {countOf(selectedCandidates.length, 'item')}
            </div>
          </div>
          <div>
            <span className="text-2xs text-secondary tabular-nums">{isAndroid && useRecycleBin ? 'Size' : 'Space freed'}</span>
            <div className="text-base font-semibold text-accent mt-0.5">
              {formatBytes(totalReclaimableBytes)}
            </div>
          </div>
        </div>

        {/* 2. Reversible Mode Toggle */}
        <div className="p-3 bg-panel border border-border rounded space-y-2">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <RotateCcw className="w-4 h-4 text-success" />
              <span className="text-xs font-semibold text-primary">
                Move to Trash
              </span>
            </div>
            <label className="relative inline-flex items-center cursor-pointer">
              <input
                type="checkbox"
                checked={useRecycleBin}
                onChange={(e) => {
                  setUseRecycleBin(e.target.checked);
                  // Agreeing to one is not agreeing to the other.
                  setInputPhrase('');
                }}
                className="sr-only peer"
              />
              <div className="w-9 h-5 bg-border peer-focus:outline-none rounded-full peer peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:border-gray-300 after:border after:rounded-full after:h-4 after:w-4 after:transition-all peer-checked:bg-success"></div>
            </label>
          </div>
          <p className="text-2xs text-secondary leading-relaxed">
            {useRecycleBin ? (
              <span className="text-success">
                {isAndroid
                  ? 'You can put items back from the Trash tab. The space is free once you empty it.'
                  : 'You can put items back from the Trash.'}
              </span>
            ) : (
              <span className="text-danger font-semibold">
                Items will be deleted for good. This cannot be undone.
              </span>
            )}
          </p>
        </div>

        {/* 3. Cloud Synchronization Warning */}
        {cloudSyncedItems.length > 0 && (
          <div className="p-3 bg-warning/10 border border-warning/30 rounded flex items-start gap-2.5">
            <CloudOff className="w-4 h-4 text-warning shrink-0 mt-0.5" />
            <div className="text-xs space-y-1">
              <span className="font-semibold text-warning">
                {countOf(cloudSyncedItems.length, 'item')} {cloudSyncedItems.length === 1 ? 'is' : 'are'} synced to the cloud
              </span>
              <p className="text-2xs text-secondary">
                Removing them here also removes them from OneDrive, Google Drive, Dropbox or iCloud, and from your other devices.
              </p>
            </div>
          </div>
        )}

        {/* 4. Review Required Notice */}
        {reviewRequiredItems.length > 0 && !isFromPreview && (
          <div className="p-3 bg-elevated border border-border rounded flex items-start gap-2.5">
            <AlertTriangle className="w-4 h-4 text-warning shrink-0 mt-0.5" />
            <div className="text-xs space-y-1">
              <span className="font-semibold text-primary">
                Check {countOf(reviewRequiredItems.length, 'item')} first
              </span>
              <p className="text-2xs text-secondary">
                You may need to build or download them again later.
              </p>
            </div>
          </div>
        )}

        {/* 5. Exact Files Selected Preview */}
        <div className="space-y-1.5">
          <div className="flex items-center justify-between text-xs text-secondary tabular-nums">
            <span>Items</span>
            <span>{formatBytes(totalReclaimableBytes)}</span>
          </div>
          <div className="max-h-44 overflow-y-auto border border-border rounded divide-y divide-border bg-elevated">
            {selectedCandidates.map((c) => (
              <div key={c.id} className="p-2 flex items-center justify-between gap-3 text-xs">
                <button
                  type="button"
                  onClick={() => usePreviewStore.getState().open(c.path)}
                  title="Preview"
                  className="flex min-w-0 items-center gap-2 text-left hover:underline"
                >
                  <FileText className="w-3.5 h-3.5 text-muted shrink-0" />
                  <div className="truncate">
                    <span className="font-medium text-primary block truncate">{c.name}</span>
                    <span className="text-3xs text-secondary tabular-nums block truncate" title={c.path}>
                      {c.path}
                    </span>
                  </div>
                </button>
                <div className="flex items-center gap-2 shrink-0">
                  <Badge variant="neutral" size="sm">
                    {categoryLabel(c.category)}
                  </Badge>
                  <span className="tabular-nums text-xs font-semibold text-accent">
                    {formatBytes(c.sizeBytes)}
                  </span>
                </div>
              </div>
            ))}
          </div>
        </div>

        {/* 6. Explicit Confirmation Phrase */}
        <div className="p-3 bg-elevated/70 border border-border rounded space-y-2">
          <div className="flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 text-accent" />
            <span className="text-xs font-semibold text-primary">
              Confirm
            </span>
          </div>
          {canTickToConfirm ? (
            <label className="flex items-center gap-3 py-1 text-xs">
              <input
                type="checkbox"
                className="h-5 w-5"
                checked={isConfirmed}
                onChange={(e) => setInputPhrase(e.target.checked ? PHRASE : '')}
              />
              {isFromPreview ? 'I do not need this file' : 'I checked this list'}
            </label>
          ) : (
            <>
              <p className="text-2xs text-secondary">
                To go ahead, type{' '}
                <code className="text-accent bg-panel px-1.5 py-0.5 rounded font-semibold tabular-nums tracking-tight">
                  CONFIRM_CLEANUP
                </code>{' '}
                below:
              </p>
              <input
                type="text"
                value={inputPhrase}
                onChange={(e) => setInputPhrase(e.target.value)}
                placeholder="Type CONFIRM_CLEANUP here"
                autoCapitalize="characters"
                autoCorrect="off"
                className="w-full bg-panel border border-border rounded px-3 py-1.5 text-xs text-primary tabular-nums focus:outline-none focus:border-accent"
              />
            </>
          )}
        </div>
      </div>
    </Modal>
  );
};
