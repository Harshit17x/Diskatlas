import { create } from 'zustand';
import { safeInvoke } from '../utils/tauri';
import { resolvePreferredSessionId } from '../utils/session';
import { dataChanged } from '../utils/refresh';
import type {
  CleanupPlan,
  CleanupItemCandidate,
  ExecuteCleanupRequest,
  ExecuteCleanupResponse,
  ExecuteDirectCleanupRequest,
  CleanupAuditRecord,
  CleanupAuditQuery,
  CleanupAuditResponse,
  QuickSweepItem,
  QuickSweepReport,
} from '../types/bindings';

export interface PendingDirectCleanup {
  title: string;
  sessionId?: string | null;
  items: CleanupItemCandidate[];
  source: 'quick_sweep' | 'applications' | 'preview';
  /** Called with the results. Items can still have failed. */
  onSuccess?: (response: ExecuteCleanupResponse) => void;
}

interface CleanupState {
  cleanupPlan: CleanupPlan | null;
  loadingPlan: boolean;
  executingCleanup: boolean;
  executionResponse: ExecuteCleanupResponse | null;
  error: string | null;

  // Selected candidate IDs for cleanup
  selectedIds: Set<string>;

  // Mole-style Quick Sweep state (read-only discovery; deletes only with explicit permission)
  quickSweepReport: QuickSweepReport | null;
  loadingQuickSweep: boolean;
  quickSweepSelectedIds: Set<string>;
  pendingDirectCleanup: PendingDirectCleanup | null;

  // Filters
  groupFilter: 'all' | 'safe_to_review' | 'review_required' | 'system_protected';
  riskFilter: 'all' | 'none' | 'low' | 'moderate' | 'high' | 'critical';
  searchQuery: string;

  // Cleanup Options
  useRecycleBin: boolean;
  confirmationModalOpen: boolean;

  // Audit History
  auditRecords: CleanupAuditRecord[];
  auditTotalItems: number;
  auditPage: number;
  auditTotalPages: number;
  auditLoading: boolean;
  auditStatusFilter: string | null;

  // Actions
  fetchCleanupPlan: (sessionId?: string | null) => Promise<void>;
  toggleCandidateSelection: (id: string) => void;
  selectAllSafe: () => void;
  deselectAll: () => void;

  runQuickSweep: () => Promise<void>;
  toggleQuickSweepSelection: (id: string) => void;
  selectAllSafeQuickSweep: () => void;
  deselectAllQuickSweep: () => void;
  openDirectCleanupConfirmation: (opts: PendingDirectCleanup) => void;
  clearPendingDirectCleanup: () => void;

  setGroupFilter: (group: 'all' | 'safe_to_review' | 'review_required' | 'system_protected') => void;
  setRiskFilter: (risk: 'all' | 'none' | 'low' | 'moderate' | 'high' | 'critical') => void;
  setSearchQuery: (query: string) => void;
  setUseRecycleBin: (val: boolean) => void;
  setConfirmationModalOpen: (open: boolean) => void;
  executeCleanup: (confirmationPhrase: string) => Promise<boolean>;
  executePendingDirectCleanup: (confirmationPhrase: string) => Promise<boolean>;
  fetchAuditHistory: (page?: number, status?: string) => Promise<void>;
  resetExecutionResponse: () => void;
}

/** The report with only these items, and totals that fit them. */
function summarizeSweep(report: QuickSweepReport, items: QuickSweepItem[]): QuickSweepReport {
  const bytes = (list: QuickSweepItem[]) => list.reduce((sum, item) => sum + item.sizeBytes, 0);
  const isSafe = (item: QuickSweepItem) => item.recGroup === 'safe_to_review';
  return {
    ...report,
    items,
    totalItems: items.length,
    totalBytes: bytes(items),
    safeBytes: bytes(items.filter(isSafe)),
    reviewBytes: bytes(items.filter((item) => !isSafe(item))),
    categoryTotals: report.categoryTotals
      .map((group) => {
        const own = items.filter((item) => item.sweepGroup === group.sweepGroup);
        return { ...group, itemCount: own.length, totalBytes: bytes(own) };
      })
      .filter((group) => group.itemCount > 0),
  };
}

/** Takes what is gone out of the quick sweep. */
function dropFromSweep({ results }: ExecuteCleanupResponse) {
  const gone = new Set(results.filter((r) => r.status === 'success' || r.status === 'not_found').map((r) => r.path));
  useCleanupStore.setState(({ quickSweepReport, quickSweepSelectedIds }) => {
    if (!quickSweepReport) return {};
    const items = quickSweepReport.items.filter((item) => !gone.has(item.path));
    const ids = new Set(items.map((item) => item.id));
    return {
      quickSweepReport: summarizeSweep(quickSweepReport, items),
      quickSweepSelectedIds: new Set([...quickSweepSelectedIds].filter((id) => ids.has(id))),
    };
  });
}

export const useCleanupStore = create<CleanupState>((set, get) => ({
  cleanupPlan: null,
  loadingPlan: false,
  executingCleanup: false,
  executionResponse: null,
  error: null,

  selectedIds: new Set<string>(),

  quickSweepReport: null,
  loadingQuickSweep: false,
  quickSweepSelectedIds: new Set<string>(),
  pendingDirectCleanup: null,

  groupFilter: 'all',
  riskFilter: 'all',
  searchQuery: '',

  useRecycleBin: true,
  confirmationModalOpen: false,

  auditRecords: [],
  auditTotalItems: 0,
  auditPage: 1,
  auditTotalPages: 1,
  auditLoading: false,
  auditStatusFilter: null,

  fetchCleanupPlan: async (sessionId?: string | null) => {
    const sid = resolvePreferredSessionId(sessionId);
    set({ loadingPlan: true, error: null });
    const res = await safeInvoke<CleanupPlan>('get_cleanup_plan', {
      sessionId: sid || null,
    });
    if (res.ok) {
      const initialSelected = new Set<string>();
      res.data.candidates.forEach((c) => {
        if (c.selected && !c.isBlocked) {
          initialSelected.add(c.id);
        }
      });

      set({
        cleanupPlan: res.data,
        selectedIds: initialSelected,
        loadingPlan: false,
      });
    } else {
      set({
        error: res.error.message,
        loadingPlan: false,
      });
    }
  },

  toggleCandidateSelection: (id: string) => {
    const { selectedIds, cleanupPlan } = get();
    if (!cleanupPlan) return;

    const candidate = cleanupPlan.candidates.find((c) => c.id === id);
    if (!candidate || candidate.isBlocked) return;

    const nextSelected = new Set(selectedIds);
    if (nextSelected.has(id)) {
      nextSelected.delete(id);
    } else {
      nextSelected.add(id);
    }
    set({ selectedIds: nextSelected });
  },

  selectAllSafe: () => {
    const { cleanupPlan } = get();
    if (!cleanupPlan) return;

    const nextSelected = new Set<string>();
    cleanupPlan.candidates.forEach((c) => {
      if (!c.isBlocked && c.group === 'safe_to_review') {
        nextSelected.add(c.id);
      }
    });
    set({ selectedIds: nextSelected });
  },

  deselectAll: () => {
    set({ selectedIds: new Set() });
  },

  runQuickSweep: async () => {
    set({ loadingQuickSweep: true, error: null });
    const res = await safeInvoke<QuickSweepReport>('run_quick_sweep');
    if (res.ok) {
      const initialSelected = new Set<string>();
      res.data.items.forEach((item) => {
        if (item.selected && !item.isBlocked) {
          initialSelected.add(item.id);
        }
      });
      set({
        quickSweepReport: res.data,
        quickSweepSelectedIds: initialSelected,
        loadingQuickSweep: false,
      });
    } else {
      set({ loadingQuickSweep: false, error: res.error.message });
    }
  },

  toggleQuickSweepSelection: (id: string) => {
    const { quickSweepSelectedIds, quickSweepReport } = get();
    if (!quickSweepReport) return;
    const item = quickSweepReport.items.find((i) => i.id === id);
    if (!item || item.isBlocked) return;
    const next = new Set(quickSweepSelectedIds);
    if (next.has(id)) {
      next.delete(id);
    } else {
      next.add(id);
    }
    set({ quickSweepSelectedIds: next });
  },

  selectAllSafeQuickSweep: () => {
    const { quickSweepReport } = get();
    if (!quickSweepReport) return;
    const next = new Set<string>();
    quickSweepReport.items.forEach((i) => {
      if (!i.isBlocked && i.recGroup === 'safe_to_review' && !i.isCloudSynced) {
        next.add(i.id);
      }
    });
    set({ quickSweepSelectedIds: next });
  },

  deselectAllQuickSweep: () => {
    set({ quickSweepSelectedIds: new Set() });
  },

  openDirectCleanupConfirmation: (opts: PendingDirectCleanup) => {
    set({
      pendingDirectCleanup: opts,
      // Every new request starts with the choice that can be undone.
      useRecycleBin: true,
      error: null,
      confirmationModalOpen: true,
    });
  },

  clearPendingDirectCleanup: () => {
    set({ pendingDirectCleanup: null });
  },

  setGroupFilter: (group) => set({ groupFilter: group }),
  setRiskFilter: (risk) => set({ riskFilter: risk }),
  setSearchQuery: (query) => set({ searchQuery: query }),
  setUseRecycleBin: (val) => set({ useRecycleBin: val }),
  // Every new request starts with the choice that can be undone.
  setConfirmationModalOpen: (open) =>
    set(open ? { confirmationModalOpen: true, useRecycleBin: true, error: null } : { confirmationModalOpen: false }),

  executeCleanup: async (confirmationPhrase: string) => {
    const { cleanupPlan, selectedIds, useRecycleBin, fetchAuditHistory, fetchCleanupPlan } = get();
    if (!cleanupPlan || selectedIds.size === 0) return false;

    set({ executingCleanup: true, error: null });
    const request: ExecuteCleanupRequest = {
      batchId: cleanupPlan.batchId,
      sessionId: cleanupPlan.sessionId,
      itemIds: Array.from(selectedIds),
      useRecycleBin,
      confirmationPhrase,
    };

    const res = await safeInvoke<ExecuteCleanupResponse>('execute_cleanup', { request });
    if (res.ok) {
      set({
        executionResponse: res.data,
        executingCleanup: false,
        confirmationModalOpen: false,
      });

      dropFromSweep(res.data);
      dataChanged('deleted');
      await fetchAuditHistory(1);
      await fetchCleanupPlan(cleanupPlan.sessionId);
      import('./driveStore').then(({ useDriveStore }) => {
        useDriveStore.getState().fetchDrives();
        useDriveStore.getState().fetchDbHealth();
      });
      return true;
    }

    set({
      error: res.error.message,
      executingCleanup: false,
    });
    return false;
  },

  executePendingDirectCleanup: async (confirmationPhrase: string) => {
    const { pendingDirectCleanup, useRecycleBin, fetchAuditHistory } = get();
    if (!pendingDirectCleanup || pendingDirectCleanup.items.length === 0) return false;

    set({ executingCleanup: true, error: null });
    const request: ExecuteDirectCleanupRequest = {
      batchId: `direct-${Date.now()}`,
      sessionId: pendingDirectCleanup.sessionId || resolvePreferredSessionId() || null,
      items: pendingDirectCleanup.items.map((item) => ({
        id: item.id,
        path: item.path,
        name: item.name,
        sizeBytes: item.sizeBytes,
        category: item.category,
        riskLevel: item.riskLevel,
      })),
      useRecycleBin,
      confirmationPhrase,
    };

    const res = await safeInvoke<ExecuteCleanupResponse>('execute_direct_cleanup', { request });
    if (res.ok) {
      const onSuccess = pendingDirectCleanup.onSuccess;
      const source = pendingDirectCleanup.source;
      set({
        // A file deleted from its preview gets a short message instead of the results banner.
        executionResponse: source === 'preview' ? null : res.data,
        executingCleanup: false,
        confirmationModalOpen: false,
        pendingDirectCleanup: null,
      });

      // Measuring everything again takes a while, and what is left has not changed.
      dropFromSweep(res.data);
      dataChanged('deleted');
      onSuccess?.(res.data);
      await fetchAuditHistory(1);
      if (get().cleanupPlan) await get().fetchCleanupPlan(get().cleanupPlan?.sessionId);
      import('./driveStore').then(({ useDriveStore }) => {
        useDriveStore.getState().fetchDrives();
        useDriveStore.getState().fetchDbHealth();
      });
      return true;
    }

    set({
      error: res.error.message,
      executingCleanup: false,
    });
    return false;
  },

  fetchAuditHistory: async (page = 1, status) => {
    set({ auditLoading: true });
    const query: CleanupAuditQuery = {
      page,
      pageSize: 15,
      status: status || undefined,
    };
    const res = await safeInvoke<CleanupAuditResponse>('get_cleanup_audit_history', { query });
    if (res.ok) {
      set({
        auditRecords: res.data.items,
        auditTotalItems: res.data.totalItems,
        auditPage: res.data.page,
        auditTotalPages: res.data.totalPages,
        auditLoading: false,
        auditStatusFilter: status || null,
      });
    } else {
      set({ auditLoading: false, error: res.error.message });
    }
  },

  resetExecutionResponse: () => set({ executionResponse: null }),
}));
