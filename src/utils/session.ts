import { useScanStore } from '../stores/scanStore';

/**
 * Resolves the best frontend session ID override if one is already active or loaded.
 * Returns `undefined` when none is known yet so backend commands can resolve the latest
 * completed session directly from SQLite.
 */
export function resolvePreferredSessionId(explicitSessionId?: string | null): string | undefined {
  if (explicitSessionId && explicitSessionId !== 'starting') {
    return explicitSessionId;
  }

  const scanState = useScanStore.getState();
  // While a scan is running its totals are incomplete, so keep showing the last complete one.
  if (
    scanState.activeSessionId &&
    scanState.activeSessionId !== 'starting' &&
    !scanState.isScanning
  ) {
    return scanState.activeSessionId;
  }
  if (scanState.summary?.sessionId) {
    return scanState.summary.sessionId;
  }

  return undefined;
}
