/**
 * CSV and JSON export utilities for NAV history.
 */

import type { NAVSnapshot } from '../portfolio/types.js';

const CSV_HEADER = 'date,nav,cash,invested';

/**
 * Convert NAV snapshots to CSV string.
 * Header: date,nav,cash,invested
 * Values formatted with toFixed(2).
 */
export function navHistoryToCSV(snapshots: readonly NAVSnapshot[]): string {
  if (snapshots.length === 0) {
    return CSV_HEADER;
  }

  const rows = snapshots.map(
    (s) => `${s.date},${s.nav.toFixed(2)},${s.cash.toFixed(2)},${s.invested.toFixed(2)}`,
  );

  return [CSV_HEADER, ...rows].join('\n');
}

/**
 * Convert NAV snapshots to JSON string with 2-space indent.
 */
export function navHistoryToJSON(snapshots: readonly NAVSnapshot[]): string {
  return JSON.stringify(snapshots, null, 2);
}
