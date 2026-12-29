import React from 'react';
import { AlertTriangle, Check, Loader2, X } from 'lucide-react';
import { useNoticeStore } from '../../stores/noticeStore';

export const NoticeBar: React.FC = () => {
  const { notice, dismiss } = useNoticeStore();
  return (
    <div role="status" className="pointer-events-none fixed inset-x-0 bottom-[calc(6rem+var(--safe-bottom))] z-50 flex justify-center px-4 md:bottom-6 md:px-6">
      {notice && (
        <div
          key={notice.id}
          className="anim-rise pointer-events-auto flex max-w-xl items-center gap-3 rounded-lg border border-border bg-panel py-2 pl-4 pr-2 text-xs shadow-float"
        >
          {notice.tone === 'error' ? (
            <AlertTriangle className="h-4 w-4 flex-shrink-0 text-danger" />
          ) : notice.tone === 'busy' ? (
            <Loader2 className="h-4 w-4 flex-shrink-0 animate-spin text-muted" />
          ) : (
            <Check className="h-4 w-4 flex-shrink-0 text-success" />
          )}
          <span className="min-w-0 break-words">{notice.text}</span>
          {notice.action && (
            <button
              onClick={() => {
                notice.action!.run();
                dismiss();
              }}
              className="flex-shrink-0 rounded px-2 py-1 font-medium transition-colors hover:bg-elevated"
            >
              {notice.action.label}
            </button>
          )}
          <button
            onClick={dismiss}
            aria-label="Dismiss"
            className="flex-shrink-0 rounded p-1.5 text-muted transition-colors hover:bg-elevated hover:text-primary"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}
    </div>
  );
};
