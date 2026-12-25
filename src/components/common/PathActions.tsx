import React from 'react';
import { Copy, Eye, FolderOpen } from 'lucide-react';
import { usePreviewStore } from '../../stores/previewStore';
import { FILE_MANAGER, copyPath, revealPath } from '../../utils/paths';

const BUTTON =
  'rounded p-2 text-muted md:p-1 transition-colors hover:bg-elevated hover:text-primary focus-visible:text-primary';

/** Buttons that preview a file or folder, show it in Finder and copy its path. */
export const PathActions: React.FC<{ path: string; className?: string; withPreview?: boolean }> = ({
  path,
  className = '',
  withPreview = true,
}) => {
  const act = (run: (path: string) => unknown) => (e: React.MouseEvent) => {
    e.stopPropagation();
    void run(path);
  };
  return (
    <span className={`inline-flex flex-shrink-0 items-center ${className}`}>
      {withPreview && (
        <button type="button" className={BUTTON} onClick={act((p) => usePreviewStore.getState().open(p))} title="Preview" aria-label={`Preview ${path}`}>
          <Eye className="h-3.5 w-3.5" />
        </button>
      )}
      <button type="button" className={BUTTON} onClick={act(revealPath)} title={`Show in ${FILE_MANAGER}`} aria-label={`Show ${path} in ${FILE_MANAGER}`}>
        <FolderOpen className="h-3.5 w-3.5" />
      </button>
      <button type="button" className={BUTTON} onClick={act(copyPath)} title="Copy path" aria-label={`Copy path ${path}`}>
        <Copy className="h-3.5 w-3.5" />
      </button>
    </span>
  );
};
