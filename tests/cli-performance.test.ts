import { describe, it, expect } from 'vitest';
import { formatPerformanceReport, type PerformanceReportData } from '../src/utils/format.js';
import { navHistoryToCSV, navHistoryToJSON } from '../src/utils/csv.js';
import {
  computeDailyReturns,
  sharpeRatio,
  sortinoRatio,
  maxDrawdown,
  calmarRatio,
  tradeExpectancy,
} from '../src/analysis/performance.js';
import type { NAVSnapshot } from '../src/portfolio/types.js';

function makeSnap(date: string, nav: number): NAVSnapshot {
  return { date, nav, cash: nav * 0.5, invested: nav * 0.5 };
}

describe('performance-report integration', () => {
  it('produces output with data gate warnings for empty NAV history', () => {
    const dailyReturns = computeDailyReturns([]);
    const reportData: PerformanceReportData = {
      sharpe: sharpeRatio(dailyReturns, 0.035),
      sortino: sortinoRatio(dailyReturns, 0.035),
      calmar: calmarRatio([], 0.035),
      maxDD: maxDrawdown([]),
      expectancy: tradeExpectancy([]),
      benchmarks: [],
      warnings: [
        'Sharpe: Insufficient data: 0 returns, need at least 30',
        'Sortino: Insufficient data: 0 returns, need at least 30',
        'Calmar: Insufficient data: need at least 2 snapshots',
        'Expectancy: No trades to compute expectancy',
      ],
    };

    const output = formatPerformanceReport(reportData);
    expect(output).toContain('PERFORMANCE REPORT');
    expect(output).toContain('Insufficient data');
    expect(output).toContain('Data Gate Warnings');
    expect(output).toContain('No benchmark data available');
  });

  it('produces output with section headers for sample NAV history', () => {
    // 35 snapshots with some variation
    const snaps: NAVSnapshot[] = [];
    for (let i = 0; i < 40; i++) {
      const d = new Date('2026-01-01');
      d.setDate(d.getDate() + i);
      const dateStr = d.toISOString().slice(0, 10);
      const nav = 10000 + (i * 50) + (i % 3 === 0 ? -30 : 20);
      snaps.push(makeSnap(dateStr, nav));
    }

    const dailyReturns = computeDailyReturns(snaps);
    const sharpeResult = sharpeRatio(dailyReturns, 0.035);
    const sortinoResult = sortinoRatio(dailyReturns, 0.035);
    const calmarResult = calmarRatio(snaps, 0.035);
    const ddResult = maxDrawdown(snaps);

    const reportData: PerformanceReportData = {
      sharpe: sharpeResult,
      sortino: sortinoResult,
      calmar: calmarResult,
      maxDD: ddResult,
      expectancy: tradeExpectancy([{ pnl: 100 }, { pnl: -30 }]),
      benchmarks: [{
        ticker: '^GSPC',
        portfolioReturnPct: 15.5,
        benchmarkReturnPct: 12.3,
        alphaPct: 3.2,
        periodDays: 39,
        currency: 'USD',
      }],
      warnings: [],
    };

    const output = formatPerformanceReport(reportData);
    expect(output).toContain('PERFORMANCE REPORT');
    expect(output).toContain('Portfolio Metrics');
    expect(output).toContain('Sharpe');
    expect(output).toContain('Sortino');
    expect(output).toContain('Risk Metrics');
    expect(output).toContain('Drawdown');
    expect(output).toContain('Benchmark Comparison');
    expect(output).toContain('^GSPC');
    expect(output).toContain('Trade Statistics');
    // Should NOT have data gate warnings section when no warnings
    expect(output).not.toContain('Data Gate Warnings');
  });
});

describe('export-equity integration', () => {
  const sampleSnaps = [
    makeSnap('2026-03-15', 20000),
    makeSnap('2026-03-16', 20150),
  ];

  it('CSV format starts with header line', () => {
    const csv = navHistoryToCSV(sampleSnaps);
    const lines = csv.split('\n');
    expect(lines[0]).toBe('date,nav,cash,invested');
    expect(lines.length).toBeGreaterThan(1);
  });

  it('JSON format produces valid parseable JSON', () => {
    const json = navHistoryToJSON(sampleSnaps);
    expect(() => JSON.parse(json)).not.toThrow();
    const parsed = JSON.parse(json);
    expect(Array.isArray(parsed)).toBe(true);
    expect(parsed).toHaveLength(2);
  });

  it('CSV with empty history produces header only', () => {
    const csv = navHistoryToCSV([]);
    expect(csv).toBe('date,nav,cash,invested');
  });

  it('JSON with empty history produces empty array', () => {
    const json = navHistoryToJSON([]);
    expect(JSON.parse(json)).toEqual([]);
  });
});
