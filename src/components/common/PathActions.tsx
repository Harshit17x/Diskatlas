import React from 'react';
import { Copy, FolderOpen } from 'lucide-react';
import { FILE_MANAGER, copyPath, revealPath } from '../../utils/paths';

const BUTTON =
  'rounded p-1 text-muted transition-colors hover:bg-elevated hover:text-primary focus-visible:text-primary';

/** Buttons that show a file or folder in Finder and copy its path. */
export const PathActions: React.FC<{ path: string; className?: string }> = ({ path, className = '' }) => {
  const act = (run: (path: string) => Promise<void>) => (e: React.MouseEvent) => {
    e.stopPropagation();
    void run(path);
  };
  return (
    <span className={`inline-flex flex-shrink-0 items-center ${className}`}>
      <button type="button" className={BUTTON} onClick={act(revealPath)} title={`Show in ${FILE_MANAGER}`} aria-label={`Show ${path} in ${FILE_MANAGER}`}>
        <FolderOpen className="h-3.5 w-3.5" />
      </button>
      <button type="button" className={BUTTON} onClick={act(copyPath)} title="Copy path" aria-label={`Copy path ${path}`}>
        <Copy className="h-3.5 w-3.5" />
      </button>
    </span>
  );
};
