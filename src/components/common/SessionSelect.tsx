import React from 'react';
import { useHistoryStore } from '../../stores/historyStore';
import { formatBytes, formatTimestamp } from '../../utils/formatters';

interface SessionSelectProps {
  value: string | null | undefined;
  onChange: (sessionId: string) => void;
}

/** Chooses which scan a screen shows. */
export const SessionSelect: React.FC<SessionSelectProps> = ({ value, onChange }) => {
  const sessions = useHistoryStore((state) => state.sessionsPage?.items);
  return (
    <select
      aria-label="Scan to show"
      value={value || ''}
      onChange={(e) => onChange(e.target.value)}
      className="h-8 max-w-[240px] cursor-pointer rounded border border-border bg-panel px-2.5 text-2xs text-primary transition-colors hover:border-border-light"
    >
      <option value="">Latest scan</option>
      {sessions?.map((s) => (
        <option key={s.id} value={s.id}>
          {formatTimestamp(s.startedAt)} · {formatBytes(s.totalBytes, 1)}
        </option>
      ))}
    </select>
  );
};
