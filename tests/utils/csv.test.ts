import { describe, it, expect } from 'vitest';
import { navHistoryToCSV, navHistoryToJSON } from '../../src/utils/csv.js';
import type { NAVSnapshot } from '../../src/portfolio/types.js';

function makeSnap(date: string, nav: number, cash: number, invested: number): NAVSnapshot {
  return { date, nav, cash, invested };
}

describe('navHistoryToCSV', () => {
  it('produces header + rows with toFixed(2)', () => {
    const snaps = [
      makeSnap('2026-03-15', 20000, 20000, 0),
      makeSnap('2026-03-16', 20150.5, 18000, 2150.5),
    ];
    const csv = navHistoryToCSV(snaps);
    const lines = csv.split('\n');
    expect(lines[0]).toBe('date,nav,cash,invested');
    expect(lines[1]).toBe('2026-03-15,20000.00,20000.00,0.00');
    expect(lines[2]).toBe('2026-03-16,20150.50,18000.00,2150.50');
  });

  it('produces header-only for empty NAV history', () => {
    const csv = navHistoryToCSV([]);
    expect(csv).toBe('date,nav,cash,invested');
  });

  it('handles single snapshot', () => {
    const snaps = [makeSnap('2026-03-15', 20000, 20000, 0)];
    const csv = navHistoryToCSV(snaps);
    const lines = csv.split('\n');
    expect(lines).toHaveLength(2);
    expect(lines[0]).toBe('date,nav,cash,invested');
    expect(lines[1]).toBe('2026-03-15,20000.00,20000.00,0.00');
  });
});

describe('navHistoryToJSON', () => {
  it('produces valid JSON array with 2-space indent', () => {
    const snaps = [
      makeSnap('2026-03-15', 20000, 20000, 0),
    ];
    const json = navHistoryToJSON(snaps);
    const parsed = JSON.parse(json);
    expect(Array.isArray(parsed)).toBe(true);
    expect(parsed).toHaveLength(1);
    expect(parsed[0].date).toBe('2026-03-15');
    expect(parsed[0].nav).toBe(20000);
  });

  it('produces empty JSON array for empty NAV history', () => {
    const json = navHistoryToJSON([]);
    expect(JSON.parse(json)).toEqual([]);
  });

  it('preserves all fields', () => {
    const snaps = [
      makeSnap('2026-03-16', 20150.5, 18000, 2150.5),
    ];
    const json = navHistoryToJSON(snaps);
    const parsed = JSON.parse(json);
    expect(parsed[0]).toEqual({
      date: '2026-03-16',
      nav: 20150.5,
      cash: 18000,
      invested: 2150.5,
    });
  });
});
