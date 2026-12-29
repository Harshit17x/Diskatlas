/**
 * Utility functions for formatting storage bytes, numbers and dates
 */

/**
 * Formats bytes into human-readable string (e.g., "494.38 GB", "172.8 GB", "350 MB")
 * Uses decimal base-1000 standard (SI units: 1 KB = 1000 B, 1 MB = 1000 KB, 1 GB = 1000 MB)
 * to match Apple macOS System Settings, Finder, and physical hardware drive ratings.
 */
export function formatBytes(bytes: number, decimals: number = 2): string {
  if (bytes === 0) return '0\u00a0B';
  if (bytes < 0) return '-' + formatBytes(-bytes, decimals);

  const k = 1000;
  const dm = decimals < 0 ? 0 : decimals;
  const sizes = ['B', 'KB', 'MB', 'GB', 'TB', 'PB'];

  const i = Math.floor(Math.log(bytes) / Math.log(k));
  const safeIndex = Math.min(Math.max(i, 0), sizes.length - 1);
  const value = bytes / Math.pow(k, safeIndex);

  // A non-breaking space keeps the unit on the same line as its number.
  return `${parseFloat(value.toFixed(dm))}\u00a0${sizes[safeIndex]}`;
}

/**
 * Reads a database timestamp. SQLite stores UTC, sometimes without saying so.
 */
export function parseTimestamp(value: string | null | undefined): Date | null {
  if (!value) return null;
  const iso = value.trim().replace(' ', 'T');
  const date = new Date(/(Z|[+-]\d{2}:?\d{2})$/i.test(iso) ? iso : `${iso}Z`);
  return Number.isNaN(date.getTime()) ? null : date;
}

/** Formats a database timestamp in the user's own time zone. */
export function formatTimestamp(value: string | null | undefined): string {
  const date = parseTimestamp(value);
  if (!date) return value || '—';
  return date.toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' });
}

/**
 * Formats a percentage number with 1 decimal place (e.g., "78.4%")
 */
export function formatPercent(percent: number): string {
  return `${percent.toFixed(1)}%`;
}

/**
 * Formats large counts with commas (e.g. 1,425,890)
 */
export function formatNumber(count: number): string {
  return new Intl.NumberFormat().format(count);
}

/** A count with its word: "1 item", "3 items". */
export function countOf(count: number, word: string): string {
  return `${formatNumber(count)} ${word}${count === 1 ? '' : 's'}`;
}

/**
 * Formats duration milliseconds into elapsed human-readable clock format (e.g. "2m 14s", "45s")
 */
export function formatElapsed(millis: number): string {
  const totalSeconds = Math.floor(millis / 1000);
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  if (minutes > 0) {
    return `${minutes}m ${seconds}s`;
  }
  return `${seconds}s`;
}


/** 75 seconds is 1:15, and an hour more is 1:01:15. */
export function formatDuration(seconds: number): string {
  const total = Math.round(seconds);
  const parts = [Math.floor(total / 3600), Math.floor(total / 60) % 60, total % 60];
  return parts
    .slice(parts[0] ? 0 : 1)
    .map((part, i) => (i ? String(part).padStart(2, '0') : part))
    .join(':');
}
