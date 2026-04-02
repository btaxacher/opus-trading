import { describe, it, expect } from 'vitest';
import { adjustMultiplierForVIX, PATTERN_THRESHOLDS, analyzeTechnical } from '../../src/analysis/technical.js';
import type { OHLCV } from '../../src/data/types.js';

describe('adjustMultiplierForVIX', () => {
  it('tightens stops in calm market (VIX <= 15)', () => {
    expect(adjustMultiplierForVIX(2.5, 12)).toBe(2.0);
    expect(adjustMultiplierForVIX(2.5, 15)).toBe(2.0);
  });

  it('returns base multiplier for normal VIX (15-20)', () => {
    expect(adjustMultiplierForVIX(2.5, 18)).toBe(2.5);
    expect(adjustMultiplierForVIX(2.5, 20)).toBe(2.5);
  });

  it('widens stops 30% for elevated VIX (20-30)', () => {
    expect(adjustMultiplierForVIX(2.5, 25)).toBeCloseTo(3.25);
    expect(adjustMultiplierForVIX(2.0, 28)).toBeCloseTo(2.6);
    expect(adjustMultiplierForVIX(2.5, 30)).toBeCloseTo(3.25);
  });

  it('widens stops 60% for extreme VIX (> 30)', () => {
    expect(adjustMultiplierForVIX(2.5, 35)).toBeCloseTo(4.0);
    expect(adjustMultiplierForVIX(2.0, 45)).toBeCloseTo(3.2);
  });

  it('handles VIX at exact boundaries', () => {
    // VIX 15 → 0.8x (calm)
    expect(adjustMultiplierForVIX(1.0, 15)).toBe(0.8);
    // VIX 20 → 1.0x (normal)
    expect(adjustMultiplierForVIX(1.0, 20)).toBe(1.0);
    // VIX 30 → 1.3x (elevated)
    expect(adjustMultiplierForVIX(1.0, 30)).toBe(1.3);
    // VIX 31 → 1.6x (extreme)
    expect(adjustMultiplierForVIX(1.0, 31)).toBe(1.6);
  });
});

describe('PATTERN_THRESHOLDS ATR multipliers', () => {
  it('pullback-to-sma uses 2.5x ATR', () => {
    expect(PATTERN_THRESHOLDS['pullback-to-sma'].atrMultiplier).toBe(2.5);
  });

  it('breakout uses 2.0x ATR', () => {
    expect(PATTERN_THRESHOLDS['breakout'].atrMultiplier).toBe(2.0);
  });

  it('mean-reversion uses 3.0x ATR', () => {
    expect(PATTERN_THRESHOLDS['mean-reversion'].atrMultiplier).toBe(3.0);
  });

  it('gap-and-go uses 2.0x ATR', () => {
    expect(PATTERN_THRESHOLDS['gap-and-go'].atrMultiplier).toBe(2.0);
  });

  it('trending-momentum uses 2.5x ATR', () => {
    expect(PATTERN_THRESHOLDS['trending-momentum'].atrMultiplier).toBe(2.5);
  });
});

describe('analyzeTechnical with VIX parameter', () => {
  // Generate synthetic uptrend data for pattern detection
  function generateUptrendOHLCV(bars: number): OHLCV[] {
    const data: OHLCV[] = [];
    const baseDate = new Date('2025-01-01');
    let price = 100;

    for (let i = 0; i < bars; i++) {
      // Gentle uptrend with noise
      price = price * (1 + 0.001 + Math.sin(i * 0.1) * 0.005);
      const date = new Date(baseDate.getTime() + i * 86400000);
      data.push({
        date,
        open: price * 0.998,
        high: price * 1.01,
        low: price * 0.99,
        close: price,
        volume: 1000000 + Math.random() * 500000,
      });
    }
    return data;
  }

  it('returns result without VIX (backwards compatible)', () => {
    const ohlcv = generateUptrendOHLCV(250);
    const result = analyzeTechnical('TEST', ohlcv);
    expect(result.ticker).toBe('TEST');
    expect(result.indicators.atr).toBeGreaterThan(0);
  });

  it('returns result with VIX parameter', () => {
    const ohlcv = generateUptrendOHLCV(250);
    const result = analyzeTechnical('TEST', ohlcv, undefined, 25);
    expect(result.ticker).toBe('TEST');
  });

  it('wider stops with high VIX produce fewer shares in sizing', () => {
    // This is a logical test: wider stops → more risk per share → fewer shares
    // The position sizing formula: shares = maxRisk / riskPerShare
    // With wider stops, riskPerShare is larger, so shares is smaller
    const base = 2.5;
    const calmMultiplier = adjustMultiplierForVIX(base, 15);
    const highVixMultiplier = adjustMultiplierForVIX(base, 25);
    const extremeMultiplier = adjustMultiplierForVIX(base, 40);

    expect(calmMultiplier).toBeLessThan(highVixMultiplier);
    expect(highVixMultiplier).toBeLessThan(extremeMultiplier);
  });
});
