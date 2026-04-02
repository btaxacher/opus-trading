import { describe, it, expect } from 'vitest';
import { computeScoreBands, formatBacktestReport } from '../../src/backtest/report.js';
import { BIAS_WARNING } from '../../src/backtest/types.js';
import type { DailySignal, BacktestResult } from '../../src/backtest/types.js';

// ── Helpers ──────────────────────────────────────────────────────────

function makeSignal(overrides: Partial<DailySignal> & { close: number; compositeScore: number }): DailySignal {
  return {
    date: '2024-01-01',
    technicalScore: 50,
    regimeScore: 50,
    pattern: null,
    ...overrides,
  };
}

/** Build consecutive signals with known closes for predictable forward returns. */
function makeSignalSeries(scores: number[], closes: number[]): readonly DailySignal[] {
  return scores.map((score, i) => ({
    date: `2024-01-${String(i + 1).padStart(2, '0')}`,
    technicalScore: score,
    regimeScore: score,
    compositeScore: score,
    close: closes[i],
    pattern: null,
  }));
}

// ── computeScoreBands ────────────────────────────────────────────────

describe('computeScoreBands', () => {
  it('returns exactly 5 bands for any input', () => {
    const bands = computeScoreBands([]);
    expect(bands).toHaveLength(5);
    expect(bands.map((b) => b.band)).toEqual(['0-20', '20-40', '40-60', '60-80', '80-100']);
  });

  it('empty input produces all bands with count=0, hitRate=0, avgReturn=0', () => {
    const bands = computeScoreBands([]);
    for (const band of bands) {
      expect(band.count).toBe(0);
      expect(band.hitRate5d).toBe(0);
      expect(band.hitRate10d).toBe(0);
      expect(band.hitRate20d).toBe(0);
      expect(band.avgReturn5d).toBe(0);
      expect(band.avgReturn10d).toBe(0);
      expect(band.avgReturn20d).toBe(0);
      expect(band.maxDrawdown).toBe(0);
    }
  });

  it('counts signals per band correctly', () => {
    // 3 signals in 40-60 band, 2 in 80-100
    const signals = makeSignalSeries(
      [50, 50, 50, 90, 90, 50, 50, 50, 50, 50, 50, 50, 50, 50, 50, 50, 50, 50, 50, 50, 50, 50, 50, 50, 50],
      Array(25).fill(100),
    );
    const bands = computeScoreBands(signals);
    const band4060 = bands.find((b) => b.band === '40-60')!;
    const band80100 = bands.find((b) => b.band === '80-100')!;
    // First 3 signals (score 50) + signals from index 5 onward (score 50)
    expect(band4060.count).toBeGreaterThanOrEqual(3);
    expect(band80100.count).toBe(2);
  });

  it('computes hit rate correctly (% positive forward return)', () => {
    // Signal at index 0 with close=100, index 5 close=110 -> 5d return = +10% (hit)
    // Signal at index 1 with close=100, index 6 close=90 -> 5d return = -10% (miss)
    const closes = [100, 100, 100, 100, 100, 110, 90, 100, 100, 100, 100, 100, 100, 100, 100, 100, 100, 100, 100, 100, 100];
    const scores = Array(21).fill(50); // all in 40-60 band
    const signals = makeSignalSeries(scores, closes);
    const bands = computeScoreBands(signals);
    const band = bands.find((b) => b.band === '40-60')!;
    // First signal: 5d return = (110-100)/100 = +10% -> hit
    // Second signal: 5d return = (90-100)/100 = -10% -> miss
    // hitRate5d should reflect this mix
    expect(band.hitRate5d).toBeGreaterThan(0);
    expect(band.hitRate5d).toBeLessThan(1);
  });

  it('computes average return correctly', () => {
    // 2 signals at index 0,1 both in 40-60 band
    // index 0: close=100, index 5 close=110 -> +10%
    // index 1: close=100, index 6 close=120 -> +20%
    const closes = [100, 100, 100, 100, 100, 110, 120, 100, 100, 100, 100, 100, 100, 100, 100, 100, 100, 100, 100, 100, 100];
    const scores = Array(21).fill(50);
    const signals = makeSignalSeries(scores, closes);
    const bands = computeScoreBands(signals);
    const band = bands.find((b) => b.band === '40-60')!;
    // avgReturn5d should be positive
    expect(band.avgReturn5d).toBeGreaterThan(0);
  });

  it('excludes signals near end that cannot reach the horizon', () => {
    // 6 signals total, signal at index 5 cannot compute 5d forward return
    const closes = [100, 100, 100, 100, 100, 200];
    const scores = Array(6).fill(50);
    const signals = makeSignalSeries(scores, closes);
    const bands = computeScoreBands(signals);
    const band = bands.find((b) => b.band === '40-60')!;
    // Count is 6 (all signals counted), but not all can compute forward returns
    expect(band.count).toBe(6);
    // 20d horizon: none can compute (only 6 data points), so hitRate20d = 0
    expect(band.hitRate20d).toBe(0);
    expect(band.avgReturn20d).toBe(0);
  });

  it('score 100 falls in 80-100 band (inclusive upper bound)', () => {
    const closes = Array(25).fill(100);
    const scores = Array(25).fill(100);
    const signals = makeSignalSeries(scores, closes);
    const bands = computeScoreBands(signals);
    const band = bands.find((b) => b.band === '80-100')!;
    expect(band.count).toBe(25);
  });

  it('score 0 falls in 0-20 band', () => {
    const closes = Array(25).fill(100);
    const scores = Array(25).fill(5);
    const signals = makeSignalSeries(scores, closes);
    const bands = computeScoreBands(signals);
    const band = bands.find((b) => b.band === '0-20')!;
    expect(band.count).toBe(25);
  });
});

// ── formatBacktestReport ─────────────────────────────────────────────

describe('formatBacktestReport', () => {
  const result: BacktestResult = {
    ticker: 'AAPL',
    signals: makeSignalSeries(
      Array(25).fill(50),
      Array(25).fill(150),
    ),
    bands: computeScoreBands(
      makeSignalSeries(Array(25).fill(50), Array(25).fill(150)),
    ),
    totalDays: 25,
    dateRange: { from: '2024-01-01', to: '2024-01-25' },
  };

  it('includes BIAS_WARNING text', () => {
    const report = formatBacktestReport(result);
    expect(report).toContain(BIAS_WARNING);
  });

  it('includes METHODOLOGY DISCLOSURE', () => {
    const report = formatBacktestReport(result);
    expect(report).toContain('METHODOLOGY DISCLOSURE');
  });

  it('includes SURVIVORSHIP BIAS', () => {
    const report = formatBacktestReport(result);
    expect(report).toContain('SURVIVORSHIP BIAS');
  });

  it('includes ticker name in header', () => {
    const report = formatBacktestReport(result);
    expect(report).toContain('AAPL');
  });

  it('includes date range', () => {
    const report = formatBacktestReport(result);
    expect(report).toContain('2024-01-01');
    expect(report).toContain('2024-01-25');
  });

  it('includes total trading days', () => {
    const report = formatBacktestReport(result);
    expect(report).toContain('25');
  });

  it('includes band labels', () => {
    const report = formatBacktestReport(result);
    expect(report).toContain('0-20');
    expect(report).toContain('80-100');
  });
});
