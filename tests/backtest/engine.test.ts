import { describe, it, expect } from 'vitest';
import * as fs from 'node:fs';
import {
  computeHistoricalRegimeScores,
  replayTechnical,
  runBacktest,
} from '../../src/backtest/engine.js';
import type { OHLCV } from '../../src/data/types.js';

/** Helper: create OHLCV bar with a given close price and date offset. */
function makeBar(close: number, dayOffset: number): OHLCV {
  const d = new Date(2020, 0, 1);
  d.setDate(d.getDate() + dayOffset);
  return {
    date: d,
    open: close,
    high: close + 1,
    low: close - 1,
    close,
    volume: 1_000_000,
  };
}

/** Generate N bars with a constant close price. */
function makeBars(close: number, count: number, startDay = 0): readonly OHLCV[] {
  return Array.from({ length: count }, (_, i) => makeBar(close, startDay + i));
}

describe('computeHistoricalRegimeScores', () => {
  it('returns empty array for fewer than 200 bars', () => {
    const bars = makeBars(100, 199);
    const result = computeHistoricalRegimeScores(bars);
    expect(result).toEqual([]);
  });

  it('classifies RISK_ON when price >2% above SMA200', () => {
    // 200 bars at 100, then bar 201 jumps to 110 (10% above SMA ~100)
    const baseBars = makeBars(100, 200);
    const jumpBar = makeBar(110, 200);
    const bars = [...baseBars, jumpBar];
    const result = computeHistoricalRegimeScores(bars);
    // Last entry should be RISK_ON = 90
    const last = result[result.length - 1];
    expect(last.score).toBe(90);
  });

  it('classifies RISK_OFF when price >2% below SMA200', () => {
    // 200 bars at 100, then bar 201 drops to 90 (10% below SMA ~100)
    const baseBars = makeBars(100, 200);
    const dropBar = makeBar(90, 200);
    const bars = [...baseBars, dropBar];
    const result = computeHistoricalRegimeScores(bars);
    const last = result[result.length - 1];
    expect(last.score).toBe(15);
  });

  it('classifies VOLATILE when price within +/-2% of SMA200', () => {
    // All bars at 100, SMA200 = 100, pctFromSMA = 0 -> VOLATILE
    const bars = makeBars(100, 210);
    const result = computeHistoricalRegimeScores(bars);
    // All results should be VOLATILE = 50
    for (const entry of result) {
      expect(entry.score).toBe(50);
    }
  });

  it('returns dates as ISO format YYYY-MM-DD strings', () => {
    const bars = makeBars(100, 210);
    const result = computeHistoricalRegimeScores(bars);
    expect(result.length).toBeGreaterThan(0);
    for (const entry of result) {
      expect(entry.date).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    }
  });

  it('results start at bar index 199 (first SMA200 point)', () => {
    const bars = makeBars(100, 250);
    const result = computeHistoricalRegimeScores(bars);
    // SMA200 produces values starting at index 199, so we should have 250-199 = 51 entries
    expect(result.length).toBe(51);
  });
});

describe('replayTechnical', () => {
  it('produces correct number of signals (ohlcv.length - 200)', () => {
    // Need 201+ bars for at least 1 signal (index 200 is the first replay point)
    const bars = makeBars(100, 250);
    const regimeScores = [{ date: '2020-01-01', score: 50 }]; // minimal regime data
    const result = replayTechnical('TEST', bars, regimeScores);
    // From index 200 to 249 = 50 signals
    expect(result.length).toBe(50);
  });

  it('computes compositeScore = tech * 0.58 + regime * 0.42', () => {
    const bars = makeBars(100, 210);
    // Use constant regime score of 80, keyed to actual bar dates
    const regimeScores = bars.slice(200).map((bar) => ({
      date: formatTestDate(bar.date),
      score: 80,
    }));
    const result = replayTechnical('TEST', bars, regimeScores);
    expect(result.length).toBeGreaterThan(0);
    for (const signal of result) {
      const expected = signal.technicalScore * 0.58 + signal.regimeScore * 0.42;
      expect(signal.compositeScore).toBeCloseTo(expected, 5);
      expect(signal.regimeScore).toBe(80);
    }
  });

  it('uses last known regime score for missing dates', () => {
    const bars = makeBars(100, 210);
    // Get the actual date of bar at index 200 (first signal)
    const firstSignalDate = formatTestDate(bars[200].date);
    // Only provide regime for that first signal date
    const regimeScores = [{ date: firstSignalDate, score: 90 }];
    const result = replayTechnical('TEST', bars, regimeScores);
    // First signal should pick up regime=90, subsequent should use lastKnown=90
    expect(result[0].regimeScore).toBe(90);
    if (result.length > 1) {
      expect(result[1].regimeScore).toBe(90); // last known
    }
  });

  it('defaults regime to 50 (VOLATILE) when no regime data', () => {
    const bars = makeBars(100, 210);
    const result = replayTechnical('TEST', bars, []);
    expect(result.length).toBeGreaterThan(0);
    for (const signal of result) {
      expect(signal.regimeScore).toBe(50);
    }
  });
});

describe('runBacktest', () => {
  it('filters signals by from/to dates', () => {
    const tickerBars = makeBars(100, 250);
    const spyBars = makeBars(100, 250);
    // Filter to a narrow range: day 220 to day 230
    const fromDate = formatTestDate(new Date(2020, 0, 221)); // day 220 (0-indexed)
    const toDate = formatTestDate(new Date(2020, 0, 231));
    const result = runBacktest(
      { ticker: 'TEST', from: fromDate, to: toDate },
      tickerBars,
      spyBars,
    );
    for (const signal of result.signals) {
      expect(signal.date >= fromDate).toBe(true);
      expect(signal.date <= toDate).toBe(true);
    }
    expect(result.ticker).toBe('TEST');
    expect(result.bands).toEqual([]);
  });

  it('returns empty signals for insufficient data', () => {
    const tickerBars = makeBars(100, 100); // too few bars
    const spyBars = makeBars(100, 100);
    const result = runBacktest({ ticker: 'TEST' }, tickerBars, spyBars);
    expect(result.signals).toEqual([]);
    expect(result.totalDays).toBe(0);
  });

  it('returns all signals when no from/to specified', () => {
    const tickerBars = makeBars(100, 250);
    const spyBars = makeBars(100, 250);
    const result = runBacktest({ ticker: 'TEST' }, tickerBars, spyBars);
    expect(result.signals.length).toBe(50); // 250 - 200
    expect(result.totalDays).toBe(50);
    expect(result.dateRange.from).toBeTruthy();
    expect(result.dateRange.to).toBeTruthy();
  });
});

describe('engine purity', () => {
  it('engine.ts does NOT import any state-writing modules', () => {
    const source = fs.readFileSync('src/backtest/engine.ts', 'utf-8');
    expect(source).not.toMatch(/writePortfolio/);
    expect(source).not.toMatch(/writeRegimeState/);
    expect(source).not.toMatch(/import.*from.*portfolio\/state/);
    expect(source).not.toMatch(/import.*from.*regime\/state/);
  });
});

/** Helper to format Date to YYYY-MM-DD for test assertions. */
function formatTestDate(d: Date): string {
  const year = d.getFullYear();
  const month = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}
