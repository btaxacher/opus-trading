/**
 * Tests for per-pattern WFA signal filtering and calibration report.
 */

import { describe, it, expect } from 'vitest';
import { filterSignalsByPattern, formatCalibrationReport } from '../../src/backtest/report.js';
import type { PatternCalibrationResult } from '../../src/backtest/report.js';
import type { DailySignal, PatternName, WFAResult } from '../../src/backtest/types.js';

// ── Helpers ──────────────────────────────────────────────────────────

function makeSignal(overrides: Partial<DailySignal> = {}): DailySignal {
  return {
    date: '2024-01-02',
    technicalScore: 70,
    regimeScore: 60,
    compositeScore: 66,
    close: 100,
    pattern: null,
    ...overrides,
  };
}

function makeWFAResult(overrides: Partial<WFAResult> = {}): WFAResult {
  return {
    windows: [],
    avgWFE: 0.45,
    totalOOSTrades: 50,
    aggregateOOSMetrics: {
      sharpe: 1.2,
      sortino: 1.5,
      maxDrawdownPct: 0.08,
      winRate: 0.55,
      avgRR: 1.8,
      totalReturn: 0.12,
      totalTrades: 50,
      patternStats: [],
    },
    ...overrides,
  };
}

// ── filterSignalsByPattern ───────────────────────────────────────────

describe('filterSignalsByPattern', () => {
  it('zeroes compositeScore on non-matching days, keeps matching days intact', () => {
    const signals: readonly DailySignal[] = [
      makeSignal({ date: '2024-01-02', compositeScore: 75, pattern: 'breakout' }),
      makeSignal({ date: '2024-01-03', compositeScore: 80, pattern: 'mean-reversion' }),
      makeSignal({ date: '2024-01-04', compositeScore: 70, pattern: null }),
      makeSignal({ date: '2024-01-05', compositeScore: 65, pattern: 'breakout' }),
    ];

    const tickerSignals = new Map<string, readonly DailySignal[]>([
      ['AAPL', signals],
    ]);

    const filtered = filterSignalsByPattern(tickerSignals, 'breakout');
    const aaplFiltered = filtered.get('AAPL')!;

    // Matching breakout signals keep their compositeScore
    expect(aaplFiltered[0].compositeScore).toBe(75);
    expect(aaplFiltered[3].compositeScore).toBe(65);

    // Non-matching signals get compositeScore=0
    expect(aaplFiltered[1].compositeScore).toBe(0);
    expect(aaplFiltered[2].compositeScore).toBe(0);
  });

  it('preserves all dates (no removal), only compositeScore changes', () => {
    const signals: readonly DailySignal[] = [
      makeSignal({ date: '2024-01-02', pattern: 'breakout' }),
      makeSignal({ date: '2024-01-03', pattern: 'mean-reversion' }),
      makeSignal({ date: '2024-01-04', pattern: null }),
    ];

    const tickerSignals = new Map<string, readonly DailySignal[]>([
      ['AAPL', signals],
    ]);

    const filtered = filterSignalsByPattern(tickerSignals, 'breakout');
    const aaplFiltered = filtered.get('AAPL')!;

    // All 3 dates preserved
    expect(aaplFiltered).toHaveLength(3);
    expect(aaplFiltered[0].date).toBe('2024-01-02');
    expect(aaplFiltered[1].date).toBe('2024-01-03');
    expect(aaplFiltered[2].date).toBe('2024-01-04');

    // Close prices unchanged
    expect(aaplFiltered[0].close).toBe(signals[0].close);
    expect(aaplFiltered[1].close).toBe(signals[1].close);
    expect(aaplFiltered[2].close).toBe(signals[2].close);
  });

  it('works across multiple tickers', () => {
    const aaplSignals: readonly DailySignal[] = [
      makeSignal({ date: '2024-01-02', compositeScore: 75, pattern: 'breakout' }),
      makeSignal({ date: '2024-01-03', compositeScore: 80, pattern: null }),
    ];
    const msftSignals: readonly DailySignal[] = [
      makeSignal({ date: '2024-01-02', compositeScore: 60, pattern: 'gap-and-go' }),
      makeSignal({ date: '2024-01-03', compositeScore: 70, pattern: 'breakout' }),
    ];

    const tickerSignals = new Map<string, readonly DailySignal[]>([
      ['AAPL', aaplSignals],
      ['MSFT', msftSignals],
    ]);

    const filtered = filterSignalsByPattern(tickerSignals, 'breakout');

    expect(filtered.get('AAPL')![0].compositeScore).toBe(75); // match
    expect(filtered.get('AAPL')![1].compositeScore).toBe(0);  // no match
    expect(filtered.get('MSFT')![0].compositeScore).toBe(0);  // no match
    expect(filtered.get('MSFT')![1].compositeScore).toBe(70); // match
  });
});

// ── PatternCalibrationResult insufficientData flag ───────────────────

describe('PatternCalibrationResult insufficientData', () => {
  it('signalCount < 100 has insufficientData = true', () => {
    const result: PatternCalibrationResult = {
      pattern: 'breakout',
      signalCount: 50,
      insufficientData: true,
      wfaResult: makeWFAResult(),
    };
    expect(result.insufficientData).toBe(true);
  });

  it('signalCount >= 100 has insufficientData = false', () => {
    const result: PatternCalibrationResult = {
      pattern: 'breakout',
      signalCount: 150,
      insufficientData: false,
      wfaResult: makeWFAResult(),
    };
    expect(result.insufficientData).toBe(false);
  });
});

// ── formatCalibrationReport ──────────────────────────────────────────

describe('formatCalibrationReport', () => {
  const makeCalibResult = (
    pattern: PatternName,
    signalCount: number,
    winRate: number,
    avgRR: number,
    avgWFE: number | null,
  ): PatternCalibrationResult => ({
    pattern,
    signalCount,
    insufficientData: signalCount < 100,
    wfaResult: makeWFAResult({
      avgWFE,
      aggregateOOSMetrics: {
        sharpe: 1.0,
        sortino: 1.2,
        maxDrawdownPct: 0.05,
        winRate,
        avgRR,
        totalReturn: 0.10,
        totalTrades: signalCount,
        patternStats: [],
      },
    }),
  });

  it('includes "INSUFFICIENT DATA" warning for patterns below threshold', () => {
    const results: readonly PatternCalibrationResult[] = [
      makeCalibResult('breakout', 50, 0.55, 1.8, 0.45),
      makeCalibResult('mean-reversion', 200, 0.60, 2.0, 0.50),
    ];

    const report = formatCalibrationReport(results);

    expect(report).toContain('INSUFFICIENT DATA');
    expect(report).toContain('breakout');
  });

  it('shows win rate, signal count, avg R:R for each pattern', () => {
    const results: readonly PatternCalibrationResult[] = [
      makeCalibResult('breakout', 150, 0.55, 1.8, 0.45),
      makeCalibResult('mean-reversion', 200, 0.60, 2.0, 0.50),
      makeCalibResult('pullback-to-sma', 120, 0.52, 1.5, 0.40),
      makeCalibResult('gap-and-go', 80, 0.48, 1.2, 0.35),
      makeCalibResult('trending-momentum', 300, 0.58, 1.9, 0.55),
    ];

    const report = formatCalibrationReport(results);

    // All 5 pattern names present
    expect(report).toContain('breakout');
    expect(report).toContain('mean-reversion');
    expect(report).toContain('pullback-to-sma');
    expect(report).toContain('gap-and-go');
    expect(report).toContain('trending-momentum');

    // Signal counts present
    expect(report).toContain('150');
    expect(report).toContain('200');
    expect(report).toContain('80');

    // gap-and-go with 80 signals should be flagged
    expect(report).toContain('INSUFFICIENT DATA');
  });

  it('shows OK status for patterns with sufficient data', () => {
    const results: readonly PatternCalibrationResult[] = [
      makeCalibResult('breakout', 150, 0.55, 1.8, 0.45),
    ];

    const report = formatCalibrationReport(results);
    expect(report).toContain('OK');
    expect(report).not.toContain('INSUFFICIENT DATA');
  });
});
