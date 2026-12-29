import React from 'react';
import { useCleanupStore } from '../../stores/cleanupStore';
import { formatBytes, countOf } from '../../utils/formatters';
import { BIN } from '../../utils/platform';
import { CheckCircle2, AlertTriangle, X, ShieldAlert } from 'lucide-react';

const STATUS: Record<string, string> = {
  success: 'removed',
  blocked_security: 'protected',
  permission_denied: 'no permission',
  in_use: 'in use',
  not_found: 'already gone',
  last_copy: 'last copy, kept',
};

export const CleanupResultsBanner: React.FC = () => {
  const { executionResponse, resetExecutionResponse } = useCleanupStore();

  if (!executionResponse) return null;

  const { successfulCount, failedCount, bytesReclaimed, results } = executionResponse;
  const inBin = results.some((r) => r.cleanupMethod === 'recycle_bin' && r.status === 'success');
  const blockedItems = results.filter((r) => r.status === 'blocked_security');

  return (
    <div className="p-4 bg-panel border border-border rounded shadow-lg space-y-3 animate-in fade-in duration-200">
      <div className="flex items-start justify-between">
        <div className="flex items-center gap-2.5">
          {failedCount === 0 && successfulCount > 0 ? (
            <div className="p-1.5 bg-success/20 text-success rounded-full">
              <CheckCircle2 className="w-5 h-5" />
            </div>
          ) : (
            <div className="p-1.5 bg-warning/20 text-warning rounded-full">
              <AlertTriangle className="w-5 h-5" />
            </div>
          )}
          <div>
            <h3 className="text-sm font-semibold text-primary">
              {successfulCount === 0
                ? 'Nothing was removed'
                : inBin
                ? `Moved ${formatBytes(bytesReclaimed)} to the ${BIN}`
                : `Deleted ${formatBytes(bytesReclaimed)}`}
            </h3>
            <p className="text-xs text-secondary mt-0.5">
              {countOf(successfulCount, 'item')} removed
              {failedCount > 0 && `, ${countOf(failedCount, 'item')} failed or were blocked`}
              {inBin && `. Empty the ${BIN} to free the space.`}
            </p>
          </div>
        </div>

        <button
          onClick={resetExecutionResponse}
          className="text-muted hover:text-primary transition-colors p-1"
          title="Dismiss"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      {blockedItems.length > 0 && (
        <div className="p-2.5 bg-warning/10 border border-warning/20 rounded text-xs space-y-1">
          <div className="flex items-center gap-1.5 font-semibold text-warning">
            <ShieldAlert className="w-4 h-4" />
            <span>{countOf(blockedItems.length, 'protected item')} left alone</span>
          </div>
          <p className="text-secondary text-2xs">
            They belong to the system or hold data DiskAtlas never deletes.
          </p>
        </div>
      )}

      {/* Item results scroll list */}
      <div className="max-h-32 overflow-y-auto border border-border rounded divide-y divide-border bg-elevated text-xs">
        {results.map((r, i) => (
          <div key={i} title={r.errorMessage ?? undefined} className="p-2 flex items-center justify-between gap-2">
            <div className="truncate">
              <span className="tabular-nums text-primary text-2xs block truncate">{r.name}</span>
              <span className="tabular-nums text-secondary text-3xs block truncate" title={r.path}>
                {r.path}
              </span>
            </div>
            <div className="shrink-0 flex items-center gap-2">
              <span className="tabular-nums text-2xs text-accent">{formatBytes(r.sizeBytes)}</span>
              <span
                className={`text-3xs uppercase tabular-nums px-1.5 py-0.5 rounded ${
                  r.status === 'success'
                    ? 'bg-success/20 text-success'
                    : r.status === 'blocked_security'
                    ? 'bg-warning/20 text-warning'
                    : 'bg-danger/20 text-danger'
                }`}
              >
                {STATUS[r.status] ?? 'failed'}
              </span>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
};
