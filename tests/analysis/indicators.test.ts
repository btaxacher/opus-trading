import { describe, it, expect } from 'vitest';
import {
  computeSMA,
  computeEMA,
  computeRSI,
  computeMACD,
  computeATR,
} from '../../src/analysis/indicators.js';

describe('computeSMA', () => {
  it('computes SMA correctly for simple case', () => {
    const closes = [1, 2, 3, 4, 5];
    const result = computeSMA(closes, 3);
    expect(result).toEqual([2, 3, 4]);
  });

  it('returns empty array if insufficient data', () => {
    expect(computeSMA([1, 2], 3)).toEqual([]);
  });

  it('returns single value when length equals period', () => {
    expect(computeSMA([10, 20, 30], 3)).toEqual([20]);
  });

  it('handles single-element array with period 1', () => {
    expect(computeSMA([42], 1)).toEqual([42]);
  });

  it('uses sliding window for O(n) performance', () => {
    // 10 values, period 5
    const closes = [2, 4, 6, 8, 10, 12, 14, 16, 18, 20];
    const result = computeSMA(closes, 5);
    // Expected: avg of [2..10]=6, [4..12]=8, [6..14]=10, [8..16]=12, [10..18]=14, [12..20]=16
    expect(result).toEqual([6, 8, 10, 12, 14, 16]);
  });
});

describe('computeEMA', () => {
  it('seeds with SMA of first period values', () => {
    const values = [10, 20, 30, 40, 50];
    const result = computeEMA(values, 3);
    // SMA seed = (10+20+30)/3 = 20
    // multiplier = 2/(3+1) = 0.5
    // EMA[0] = 20
    // EMA[1] = (40 - 20) * 0.5 + 20 = 30
    // EMA[2] = (50 - 30) * 0.5 + 30 = 40
    expect(result[0]).toBeCloseTo(20, 10);
    expect(result[1]).toBeCloseTo(30, 10);
    expect(result[2]).toBeCloseTo(40, 10);
    expect(result).toHaveLength(3);
  });

  it('returns empty array if insufficient data', () => {
    expect(computeEMA([1, 2], 3)).toEqual([]);
  });

  it('returns single value when length equals period', () => {
    const result = computeEMA([10, 20, 30], 3);
    expect(result).toEqual([20]); // Just the SMA seed
  });

  it('computes known EMA(5) values', () => {
    const values = [22, 24, 23, 25, 26, 28, 27, 29, 30, 28];
    const result = computeEMA(values, 5);
    // SMA seed = (22+24+23+25+26)/5 = 24
    // multiplier = 2/6 = 1/3
    const m = 2 / 6;
    let ema = 24;
    expect(result[0]).toBeCloseTo(24, 5);
    ema = (28 - ema) * m + ema; // 25.333...
    expect(result[1]).toBeCloseTo(ema, 5);
    ema = (27 - ema) * m + ema; // 25.888...
    expect(result[2]).toBeCloseTo(ema, 5);
    ema = (29 - ema) * m + ema; // 26.925...
    expect(result[3]).toBeCloseTo(ema, 5);
    ema = (30 - ema) * m + ema; // 27.950...
    expect(result[4]).toBeCloseTo(ema, 5);
    expect(result).toHaveLength(6);
  });
});

describe('computeRSI', () => {
  it('returns empty array if insufficient data', () => {
    expect(computeRSI([1, 2, 3], 14)).toEqual([]);
  });

  it('returns RSI = 100 when all gains (no losses)', () => {
    // 15 values, all increasing -> period 14 needs 15 data points
    const closes = Array.from({ length: 16 }, (_, i) => 100 + i);
    const result = computeRSI(closes, 14);
    expect(result[0]).toBe(100);
    expect(result[1]).toBe(100);
  });

  it('returns RSI = 0 when all losses', () => {
    const closes = Array.from({ length: 16 }, (_, i) => 100 - i);
    const result = computeRSI(closes, 14);
    expect(result[0]).toBe(0);
    expect(result[1]).toBe(0);
  });

  it('handles constant prices (no change)', () => {
    const closes = Array.from({ length: 20 }, () => 50);
    const result = computeRSI(closes, 14);
    // avgGain=0, avgLoss=0 -> special case
    // When both are 0, RSI should be 50 (no directional bias)
    for (const val of result) {
      expect(val).toBe(50);
    }
  });

  it('uses Wilder smoothing, not simple average', () => {
    // Hand-computed example with period=3 for easy verification
    // closes: [44, 44.34, 44.09, 43.61, 44.33, 44.83, 45.10]
    // changes:    +0.34, -0.25, -0.48, +0.72, +0.50, +0.27
    // period=3:
    // First 3 changes: +0.34, -0.25, -0.48
    // avgGain = 0.34/3 = 0.1133..., avgLoss = 0.73/3 = 0.2433...
    // RS = 0.1133/0.2433 = 0.4657..., RSI = 100 - 100/(1+0.4657) = 31.78...
    // Next change: +0.72
    // avgGain = (0.1133*2 + 0.72)/3 = 0.3155..., avgLoss = (0.2433*2 + 0)/3 = 0.1622...
    // RS = 0.3155/0.1622 = 1.9449..., RSI = 100 - 100/(1+1.9449) = 66.04...
    const closes = [44, 44.34, 44.09, 43.61, 44.33, 44.83, 45.10];
    const result = computeRSI(closes, 3);
    // 7 closes -> 6 changes -> first RSI after 3 changes -> 4 RSI values
    expect(result).toHaveLength(4);
    expect(result[0]).toBeCloseTo(31.78, 0);
    expect(result[1]).toBeCloseTo(66.04, 0);
  });

  it('produces values in range 0-100', () => {
    const closes = [100, 102, 98, 103, 97, 105, 96, 108, 95, 110, 94, 112, 93, 114, 92, 115];
    const result = computeRSI(closes, 14);
    for (const val of result) {
      expect(val).toBeGreaterThanOrEqual(0);
      expect(val).toBeLessThanOrEqual(100);
    }
  });
});

describe('computeMACD', () => {
  it('returns empty arrays if insufficient data', () => {
    const closes = Array.from({ length: 25 }, (_, i) => 100 + i);
    const result = computeMACD(closes);
    expect(result.macdLine).toEqual([]);
    expect(result.signalLine).toEqual([]);
    expect(result.histogram).toEqual([]);
  });

  it('returns MACDResult with correct structure', () => {
    // Need at least 26 + 9 - 1 = 34 data points for full MACD
    const closes = Array.from({ length: 50 }, (_, i) => 100 + Math.sin(i / 5) * 10);
    const result = computeMACD(closes);
    expect(result).toHaveProperty('macdLine');
    expect(result).toHaveProperty('signalLine');
    expect(result).toHaveProperty('histogram');
    expect(result.macdLine.length).toBeGreaterThan(0);
    expect(result.signalLine.length).toBeGreaterThan(0);
    expect(result.histogram.length).toBeGreaterThan(0);
  });

  it('histogram equals macdLine minus signalLine (aligned)', () => {
    const closes = Array.from({ length: 60 }, (_, i) => 100 + i * 0.5 + Math.sin(i / 3) * 5);
    const result = computeMACD(closes);
    // histogram[i] should equal macdLine[i + sigOffset] - signalLine[i]
    // But since MACD trims everything, histogram = aligned macd - signal
    for (let i = 0; i < result.histogram.length; i++) {
      const sigOffset = 9 - 1; // signalPeriod - 1
      expect(result.histogram[i]).toBeCloseTo(
        result.macdLine[i + sigOffset] - result.signalLine[i],
        10,
      );
    }
  });

  it('accepts custom periods', () => {
    const closes = Array.from({ length: 30 }, (_, i) => 50 + i);
    const result = computeMACD(closes, 5, 10, 3);
    expect(result.macdLine.length).toBeGreaterThan(0);
    expect(result.signalLine.length).toBeGreaterThan(0);
  });
});

describe('computeATR', () => {
  it('returns empty array if insufficient data', () => {
    const highs = [12, 13];
    const lows = [10, 11];
    const closes = [11, 12];
    expect(computeATR(highs, lows, closes, 14)).toEqual([]);
  });

  it('computes true range correctly with all 3 components', () => {
    // Hand-computed with period=2
    // Day 0: H=12, L=10, C=11 (no TR for day 0)
    // Day 1: H=14, L=11, C=13, prevC=11
    //   TR = max(14-11, |14-11|, |11-11|) = max(3, 3, 0) = 3
    // Day 2: H=13, L=10, C=12, prevC=13
    //   TR = max(13-10, |13-13|, |10-13|) = max(3, 0, 3) = 3
    // Day 3: H=15, L=12, C=14, prevC=12
    //   TR = max(15-12, |15-12|, |12-12|) = max(3, 3, 0) = 3
    // First ATR (period=2) = avg(3, 3) = 3
    // Next ATR: Wilder = (3 * 1 + 3) / 2 = 3
    const highs = [12, 14, 13, 15];
    const lows = [10, 11, 10, 12];
    const closes = [11, 13, 12, 14];
    const result = computeATR(highs, lows, closes, 2);
    expect(result[0]).toBeCloseTo(3, 10);
    expect(result[1]).toBeCloseTo(3, 10);
  });

  it('uses Wilder smoothing for subsequent ATR values', () => {
    // period=2
    // Day 0: H=10, L=8, C=9
    // Day 1: H=12, L=9, C=11, prevC=9 -> TR=max(3,3,0)=3
    // Day 2: H=11, L=10, C=10, prevC=11 -> TR=max(1,0,1)=1
    // Day 3: H=14, L=10, C=13, prevC=10 -> TR=max(4,4,0)=4
    // First ATR(2) = avg(3,1) = 2
    // Next: Wilder = (2*1 + 4)/2 = 3
    const highs = [10, 12, 11, 14];
    const lows = [8, 9, 10, 10];
    const closes = [9, 11, 10, 13];
    const result = computeATR(highs, lows, closes, 2);
    expect(result[0]).toBeCloseTo(2, 10);
    expect(result[1]).toBeCloseTo(3, 10);
  });

  it('handles zero true range (constant prices)', () => {
    const highs = Array.from({ length: 20 }, () => 50);
    const lows = Array.from({ length: 20 }, () => 50);
    const closes = Array.from({ length: 20 }, () => 50);
    const result = computeATR(highs, lows, closes, 14);
    for (const val of result) {
      expect(val).toBe(0);
    }
  });
});
