import { describe, it, expect } from 'vitest';
import type { BacktestConfig, DailySignal, ScoreBand, BacktestResult } from '../../src/backtest/types.js';
import { BIAS_WARNING } from '../../src/backtest/types.js';

describe('Backtest Types', () => {
  it('BacktestConfig has required fields', () => {
    const config: BacktestConfig = { ticker: 'AAPL' };
    expect(config.ticker).toBe('AAPL');
    expect(config.from).toBeUndefined();
    expect(config.to).toBeUndefined();
  });

  it('BacktestConfig accepts optional date strings', () => {
    const config: BacktestConfig = { ticker: 'MSFT', from: '2021-01-01', to: '2026-01-01' };
    expect(config.from).toBe('2021-01-01');
    expect(config.to).toBe('2026-01-01');
  });

  it('DailySignal has all score fields and close', () => {
    const signal: DailySignal = {
      date: '2025-01-15',
      technicalScore: 72,
      regimeScore: 90,
      compositeScore: 72 * 0.58 + 90 * 0.42,
      close: 185.50,
      pattern: null,
    };
    expect(signal.date).toBe('2025-01-15');
    expect(signal.technicalScore).toBe(72);
    expect(signal.regimeScore).toBe(90);
    expect(signal.compositeScore).toBeCloseTo(79.56, 2);
    expect(signal.close).toBe(185.50);
  });

  it('ScoreBand has band label, count, hit rates, avg returns, maxDrawdown', () => {
    const band: ScoreBand = {
      band: '70-80',
      count: 42,
      hitRate5d: 0.65,
      hitRate10d: 0.70,
      hitRate20d: 0.72,
      avgReturn5d: 0.012,
      avgReturn10d: 0.025,
      avgReturn20d: 0.045,
      maxDrawdown: -0.08,
    };
    expect(band.band).toBe('70-80');
    expect(band.count).toBe(42);
    expect(band.hitRate5d).toBe(0.65);
    expect(band.maxDrawdown).toBe(-0.08);
  });

  it('BacktestResult has ticker, signals, bands, totalDays, dateRange', () => {
    const result: BacktestResult = {
      ticker: 'AAPL',
      signals: [],
      bands: [],
      totalDays: 1260,
      dateRange: { from: '2021-01-01', to: '2026-01-01' },
    };
    expect(result.ticker).toBe('AAPL');
    expect(result.signals).toEqual([]);
    expect(result.bands).toEqual([]);
    expect(result.totalDays).toBe(1260);
    expect(result.dateRange.from).toBe('2021-01-01');
  });

  it('BIAS_WARNING contains METHODOLOGY DISCLOSURE section', () => {
    expect(BIAS_WARNING).toContain('METHODOLOGY DISCLOSURE');
    expect(BIAS_WARNING).toContain('Technical 58% + Regime 42%');
    expect(BIAS_WARNING).toContain('NOT directly comparable to live composite scores');
  });

  it('BIAS_WARNING contains SURVIVORSHIP BIAS WARNING section', () => {
    expect(BIAS_WARNING).toContain('SURVIVORSHIP BIAS WARNING');
  });

  it('BIAS_WARNING contains NOT INVESTMENT ADVICE section', () => {
    expect(BIAS_WARNING).toContain('NOT INVESTMENT ADVICE');
  });
});
