import { describe, it, expect } from 'vitest';
import {
  detectPatterns,
  computeTechnicalScore,
  analyzeTechnical,
  PATTERN_THRESHOLDS,
} from '../../src/analysis/technical.js';
import type {
  IndicatorValues,
  DetectedPattern,
  MACDValues,
  PatternThresholdOverrides,
} from '../../src/analysis/types.js';
import type { OHLCV } from '../../src/data/types.js';

// ── Helpers ──────────────────────────────────────────────────────────

function makeIndicators(overrides: Partial<IndicatorValues> = {}): IndicatorValues {
  return {
    sma20: 100,
    sma50: 98,
    sma200: 90,
    rsi: 50,
    macd: { macdLine: 0.5, signalLine: 0.3, histogram: 0.2 },
    atr: 2.0,
    ...overrides,
  };
}

function generateOHLCV(count: number, basePrice = 100): readonly OHLCV[] {
  const bars: OHLCV[] = [];
  let price = basePrice;
  for (let i = 0; i < count; i++) {
    const change = (Math.sin(i * 0.1) * 2);
    price = price + change;
    const high = price + 1;
    const low = price - 1;
    const volume = 1_000_000 + Math.floor(Math.sin(i * 0.2) * 200_000);
    bars.push({
      date: new Date(2025, 0, i + 1),
      open: price - 0.5,
      high,
      low,
      close: price,
      volume,
    });
  }
  return bars;
}

// ── PATTERN_THRESHOLDS ───────────────────────────────────────────────

describe('PATTERN_THRESHOLDS', () => {
  it('exports thresholds for all five patterns', () => {
    expect(PATTERN_THRESHOLDS).toBeDefined();
    expect(PATTERN_THRESHOLDS['pullback-to-sma']).toBeDefined();
    expect(PATTERN_THRESHOLDS['breakout']).toBeDefined();
    expect(PATTERN_THRESHOLDS['mean-reversion']).toBeDefined();
    expect(PATTERN_THRESHOLDS['gap-and-go']).toBeDefined();
    expect(PATTERN_THRESHOLDS['trending-momentum']).toBeDefined();
  });
});

// ── detectPatterns ───────────────────────────────────────────────────

describe('detectPatterns', () => {
  it('returns empty array when no patterns match', () => {
    const closes = Array(50).fill(100);
    const highs = Array(50).fill(101);
    const lows = Array(50).fill(99);
    const volumes = Array(50).fill(1_000_000);
    // RSI 80 => no pullback, no mean-reversion; no gap; no breakout (price not at 20d high)
    const indicators = makeIndicators({ rsi: 80, sma20: 110, sma50: 115, sma200: 120 });

    const result = detectPatterns(closes, highs, lows, volumes, indicators);
    expect(result).toEqual([]);
  });

  it('detects pullback-to-sma when price near SMA20, uptrend, RSI 40-55', () => {
    const closes = Array(50).fill(100);
    const highs = Array(50).fill(101);
    const lows = Array(50).fill(99);
    const volumes = Array(50).fill(1_000_000);
    // Price 100, SMA20 101 => within 1.5%, SMA20 > SMA50, RSI in range
    const indicators = makeIndicators({
      sma20: 101,
      sma50: 98,
      sma200: 90,
      rsi: 48,
      atr: 2.0,
    });

    const result = detectPatterns(closes, highs, lows, volumes, indicators);
    const pullback = result.find((p) => p.name === 'pullback-to-sma');
    expect(pullback).toBeDefined();
    expect(pullback!.confidence).toBeGreaterThan(0);
    expect(pullback!.confidence).toBeLessThanOrEqual(1);
    expect(pullback!.entry).toBe(100);
    expect(pullback!.stopLoss).toBeLessThan(100);
    expect(pullback!.target).toBeGreaterThan(100);
    expect(pullback!.riskRewardRatio).toBeGreaterThanOrEqual(2);
  });

  it('detects breakout when price breaks 20-day high with rising volume', () => {
    // Build 50 bars where last bar has highest high in last 20 and high volume
    const closes: number[] = Array(50).fill(100);
    const highs: number[] = Array(50).fill(101);
    const lows: number[] = Array(50).fill(99);
    const volumes: number[] = Array(50).fill(1_000_000);

    // Last bar breaks out
    closes[49] = 105;
    highs[49] = 106;
    // 3-bar strictly rising volume
    volumes[47] = 500_000;
    volumes[48] = 1_200_000;
    volumes[49] = 2_000_000; // > 1.25x average

    const indicators = makeIndicators({
      rsi: 60,
      atr: 2.0,
    });

    const result = detectPatterns(closes, highs, lows, volumes, indicators);
    const breakout = result.find((p) => p.name === 'breakout');
    expect(breakout).toBeDefined();
    expect(breakout!.confidence).toBeGreaterThan(0);
    expect(breakout!.entry).toBe(105);
    expect(breakout!.riskRewardRatio).toBeGreaterThanOrEqual(2);
  });

  it('detects mean-reversion when RSI < 30 and price below SMA200', () => {
    const closes = Array(50).fill(80);
    const highs = Array(50).fill(81);
    const lows = Array(50).fill(79);
    const volumes = Array(50).fill(1_000_000);

    // RSI < 30, price (80) > 10% below SMA200 (100): (100 - 80) / 100 = 20%
    const indicators = makeIndicators({
      rsi: 25,
      sma200: 100,
      atr: 2.0,
    });

    const result = detectPatterns(closes, highs, lows, volumes, indicators);
    const mr = result.find((p) => p.name === 'mean-reversion');
    expect(mr).toBeDefined();
    expect(mr!.confidence).toBeGreaterThan(0);
    expect(mr!.entry).toBe(80);
    expect(mr!.riskRewardRatio).toBeGreaterThanOrEqual(2);
  });

  it('detects gap-and-go when gap > 2% with high volume', () => {
    const closes: number[] = Array(50).fill(100);
    const highs: number[] = Array(50).fill(101);
    const lows: number[] = Array(50).fill(99);
    const volumes: number[] = Array(50).fill(1_000_000);

    // Gap: close[49] = 104, open implied from previous close[48] = 100 => gap = 4%
    closes[49] = 104;
    volumes[49] = 2_500_000; // > 2x average

    const indicators = makeIndicators({ atr: 2.0 });

    const result = detectPatterns(closes, highs, lows, volumes, indicators);
    const gap = result.find((p) => p.name === 'gap-and-go');
    expect(gap).toBeDefined();
    expect(gap!.confidence).toBeGreaterThan(0);
    expect(gap!.entry).toBe(104);
    expect(gap!.riskRewardRatio).toBeGreaterThanOrEqual(2);
  });

  it('detects trending-momentum when full uptrend with healthy RSI and MACD', () => {
    const closes = Array(50).fill(103);
    const highs = Array(50).fill(104);
    const lows = Array(50).fill(102);
    const volumes = Array(50).fill(1_000_000);

    // Full uptrend: SMA20 > SMA50 > SMA200, RSI 50-70, MACD positive, within 5% of SMA50
    const indicators = makeIndicators({
      sma20: 102,
      sma50: 100,
      sma200: 90,
      rsi: 60,
      macd: { macdLine: 1.0, signalLine: 0.5, histogram: 0.5 },
      atr: 2.0,
    });

    const result = detectPatterns(closes, highs, lows, volumes, indicators);
    const trending = result.find((p) => p.name === 'trending-momentum');
    expect(trending).toBeDefined();
    expect(trending!.confidence).toBeGreaterThan(0);
    expect(trending!.confidence).toBeLessThanOrEqual(1);
    expect(trending!.entry).toBe(103);
    expect(trending!.stopLoss).toBeLessThan(103);
    expect(trending!.target).toBeGreaterThan(103);
    expect(trending!.riskRewardRatio).toBeGreaterThanOrEqual(2);
  });

  it('rejects trending-momentum when price is overextended above SMA50', () => {
    const closes = Array(50).fill(120);
    const highs = Array(50).fill(121);
    const lows = Array(50).fill(119);
    const volumes = Array(50).fill(1_000_000);

    // Price 120 is 20% above SMA50 100 — overextended
    const indicators = makeIndicators({
      sma20: 115,
      sma50: 100,
      sma200: 90,
      rsi: 60,
      macd: { macdLine: 1.0, signalLine: 0.5, histogram: 0.5 },
      atr: 2.0,
    });

    const result = detectPatterns(closes, highs, lows, volumes, indicators);
    const trending = result.find((p) => p.name === 'trending-momentum');
    expect(trending).toBeUndefined();
  });

  it('rejects trending-momentum when MACD is negative', () => {
    const closes = Array(50).fill(101);
    const highs = Array(50).fill(102);
    const lows = Array(50).fill(100);
    const volumes = Array(50).fill(1_000_000);

    const indicators = makeIndicators({
      sma20: 102,
      sma50: 100,
      sma200: 90,
      rsi: 60,
      macd: { macdLine: -0.5, signalLine: 0.3, histogram: -0.8 },
      atr: 2.0,
    });

    const result = detectPatterns(closes, highs, lows, volumes, indicators);
    const trending = result.find((p) => p.name === 'trending-momentum');
    expect(trending).toBeUndefined();
  });

  it('returns identical results with no overrides (backward compat)', () => {
    const closes = Array(50).fill(100);
    const highs = Array(50).fill(101);
    const lows = Array(50).fill(99);
    const volumes = Array(50).fill(1_000_000);
    closes[49] = 104;
    volumes[49] = 2_500_000;
    const indicators = makeIndicators({ atr: 2.0 });

    const withoutOverrides = detectPatterns(closes, highs, lows, volumes, indicators);
    const withEmptyOverrides = detectPatterns(closes, highs, lows, volumes, indicators, {});
    const withUndefined = detectPatterns(closes, highs, lows, volumes, indicators, undefined);

    expect(withEmptyOverrides).toEqual(withoutOverrides);
    expect(withUndefined).toEqual(withoutOverrides);
  });

  it('breakout with rsiMin override=70 rejects signals that pass with default rsiMin=55', () => {
    const closes: number[] = Array(50).fill(100);
    const highs: number[] = Array(50).fill(101);
    const lows: number[] = Array(50).fill(99);
    const volumes: number[] = Array(50).fill(1_000_000);
    closes[49] = 105;
    highs[49] = 106;
    // 3-bar strictly rising volume
    volumes[47] = 500_000;
    volumes[48] = 1_200_000;
    volumes[49] = 2_000_000;
    const indicators = makeIndicators({ rsi: 60, atr: 2.0 });

    // Default: rsiMin=50, RSI=60 passes
    const defaultResult = detectPatterns(closes, highs, lows, volumes, indicators);
    const breakoutDefault = defaultResult.find((p) => p.name === 'breakout');
    expect(breakoutDefault).toBeDefined();

    // Override: rsiMin=70, RSI=60 fails
    const overrides: PatternThresholdOverrides = { breakout: { rsiMin: 70 } };
    const overrideResult = detectPatterns(closes, highs, lows, volumes, indicators, overrides);
    const breakoutOverride = overrideResult.find((p) => p.name === 'breakout');
    expect(breakoutOverride).toBeUndefined();
  });

  it('gap-and-go with gapPct override=0.05 rejects signals that pass with default gapPct=0.02', () => {
    const closes: number[] = Array(50).fill(100);
    const highs: number[] = Array(50).fill(101);
    const lows: number[] = Array(50).fill(99);
    const volumes: number[] = Array(50).fill(1_000_000);
    closes[49] = 104; // 4% gap passes default 2%
    volumes[49] = 2_500_000;
    const indicators = makeIndicators({ atr: 2.0 });

    // Default: gapPct=0.02, 4% gap passes
    const defaultResult = detectPatterns(closes, highs, lows, volumes, indicators);
    const gapDefault = defaultResult.find((p) => p.name === 'gap-and-go');
    expect(gapDefault).toBeDefined();

    // Override: gapPct=0.05, 4% gap fails
    const overrides: PatternThresholdOverrides = { 'gap-and-go': { gapPct: 0.05 } };
    const overrideResult = detectPatterns(closes, highs, lows, volumes, indicators, overrides);
    const gapOverride = overrideResult.find((p) => p.name === 'gap-and-go');
    expect(gapOverride).toBeUndefined();
  });

  // ── PC-02: Breakout RSI >= 55 and 3-bar rising volume ──────────────

  it('breakout rejects RSI=54 even with valid price/volume breakout', () => {
    const closes: number[] = Array(50).fill(100);
    const highs: number[] = Array(50).fill(101);
    const lows: number[] = Array(50).fill(99);
    const volumes: number[] = Array(50).fill(1_000_000);
    closes[49] = 105;
    highs[49] = 106;
    volumes[49] = 2_000_000;
    // RSI 54 < new threshold 55
    const indicators = makeIndicators({ rsi: 54, atr: 2.0 });

    const result = detectPatterns(closes, highs, lows, volumes, indicators);
    const breakout = result.find((p) => p.name === 'breakout');
    expect(breakout).toBeUndefined();
  });

  it('breakout rejects flat volume [100,100,200] (not strictly rising last 3 bars)', () => {
    const closes: number[] = Array(50).fill(100);
    const highs: number[] = Array(50).fill(101);
    const lows: number[] = Array(50).fill(99);
    const volumes: number[] = Array(50).fill(1_000_000);
    closes[49] = 105;
    highs[49] = 106;
    // Last 3 volumes: [100, 100, 200] — not strictly rising (equal in first two)
    volumes[47] = 100;
    volumes[48] = 100;
    volumes[49] = 2_000_000;
    const indicators = makeIndicators({ rsi: 60, atr: 2.0 });

    const result = detectPatterns(closes, highs, lows, volumes, indicators);
    const breakout = result.find((p) => p.name === 'breakout');
    expect(breakout).toBeUndefined();
  });

  it('breakout rejects declining volume [300,200,100]', () => {
    const closes: number[] = Array(50).fill(100);
    const highs: number[] = Array(50).fill(101);
    const lows: number[] = Array(50).fill(99);
    const volumes: number[] = Array(50).fill(1_000_000);
    closes[49] = 105;
    highs[49] = 106;
    volumes[47] = 3_000_000;
    volumes[48] = 2_000_000;
    volumes[49] = 2_000_000; // > 1.25x avg but declining
    const indicators = makeIndicators({ rsi: 60, atr: 2.0 });

    const result = detectPatterns(closes, highs, lows, volumes, indicators);
    const breakout = result.find((p) => p.name === 'breakout');
    expect(breakout).toBeUndefined();
  });

  it('breakout accepts RSI=56 with 3-bar strictly rising volume', () => {
    const closes: number[] = Array(50).fill(100);
    const highs: number[] = Array(50).fill(101);
    const lows: number[] = Array(50).fill(99);
    const volumes: number[] = Array(50).fill(1_000_000);
    closes[49] = 105;
    highs[49] = 106;
    // Last 3 volumes strictly rising: 500k < 1.5M < 2M
    volumes[47] = 500_000;
    volumes[48] = 1_500_000;
    volumes[49] = 2_000_000;
    const indicators = makeIndicators({ rsi: 56, atr: 2.0 });

    const result = detectPatterns(closes, highs, lows, volumes, indicators);
    const breakout = result.find((p) => p.name === 'breakout');
    expect(breakout).toBeDefined();
    expect(breakout!.entry).toBe(105);
  });

  // ── PC-03: Mean-reversion SMA200 slope check ──────────────────────

  it('mean-reversion rejects when SMA200 is falling (slope <= 0)', () => {
    const closes = Array(50).fill(80);
    const highs = Array(50).fill(81);
    const lows = Array(50).fill(79);
    const volumes = Array(50).fill(1_000_000);
    // RSI < 35, price 20% below SMA200=100
    const indicators = makeIndicators({ rsi: 25, sma200: 100, atr: 2.0 });

    // SMA200 falling: current (index 20) < 20 bars ago (index 0)
    const sma200History = Array.from({ length: 21 }, (_, i) => 102 - i * 0.2);
    // sma200History[0]=102, sma200History[20]=98 → falling

    const result = detectPatterns(closes, highs, lows, volumes, indicators, undefined, sma200History);
    const mr = result.find((p) => p.name === 'mean-reversion');
    expect(mr).toBeUndefined();
  });

  it('mean-reversion accepts when SMA200 is rising (slope > 0)', () => {
    const closes = Array(50).fill(80);
    const highs = Array(50).fill(81);
    const lows = Array(50).fill(79);
    const volumes = Array(50).fill(1_000_000);
    const indicators = makeIndicators({ rsi: 25, sma200: 100, atr: 2.0 });

    // SMA200 rising: current > 20 bars ago
    const sma200History = Array.from({ length: 21 }, (_, i) => 98 + i * 0.2);
    // sma200History[0]=98, sma200History[20]=102 → rising

    const result = detectPatterns(closes, highs, lows, volumes, indicators, undefined, sma200History);
    const mr = result.find((p) => p.name === 'mean-reversion');
    expect(mr).toBeDefined();
    expect(mr!.entry).toBe(80);
  });

  it('mean-reversion skips slope check when sma200History has < 21 values', () => {
    const closes = Array(50).fill(80);
    const highs = Array(50).fill(81);
    const lows = Array(50).fill(79);
    const volumes = Array(50).fill(1_000_000);
    const indicators = makeIndicators({ rsi: 25, sma200: 100, atr: 2.0 });

    // Only 10 values — slope check should be skipped, pattern detected if other conditions met
    const sma200History = Array.from({ length: 10 }, (_, i) => 102 - i * 0.5);

    const result = detectPatterns(closes, highs, lows, volumes, indicators, undefined, sma200History);
    const mr = result.find((p) => p.name === 'mean-reversion');
    expect(mr).toBeDefined();
  });

  // ── PC-04: Gap-and-go 2% minimum gap ──────────────────────────────

  it('gap-and-go rejects 1.8% gap (below 2% threshold)', () => {
    const closes: number[] = Array(50).fill(100);
    const highs: number[] = Array(50).fill(101);
    const lows: number[] = Array(50).fill(99);
    const volumes: number[] = Array(50).fill(1_000_000);
    closes[49] = 101.8; // 1.8% gap
    volumes[49] = 2_500_000;
    const indicators = makeIndicators({ atr: 2.0 });

    const result = detectPatterns(closes, highs, lows, volumes, indicators);
    const gap = result.find((p) => p.name === 'gap-and-go');
    expect(gap).toBeUndefined();
  });

  it('gap-and-go rejects exactly 2.0% gap (must exceed, not equal)', () => {
    const closes: number[] = Array(50).fill(100);
    const highs: number[] = Array(50).fill(101);
    const lows: number[] = Array(50).fill(99);
    const volumes: number[] = Array(50).fill(1_000_000);
    closes[49] = 102.0; // exactly 2.0%
    volumes[49] = 2_500_000;
    const indicators = makeIndicators({ atr: 2.0 });

    const result = detectPatterns(closes, highs, lows, volumes, indicators);
    const gap = result.find((p) => p.name === 'gap-and-go');
    expect(gap).toBeUndefined();
  });

  it('gap-and-go accepts 2.1% gap with high volume', () => {
    const closes: number[] = Array(50).fill(100);
    const highs: number[] = Array(50).fill(101);
    const lows: number[] = Array(50).fill(99);
    const volumes: number[] = Array(50).fill(1_000_000);
    closes[49] = 102.1; // 2.1% gap
    volumes[49] = 2_500_000;
    const indicators = makeIndicators({ atr: 2.0 });

    const result = detectPatterns(closes, highs, lows, volumes, indicators);
    const gap = result.find((p) => p.name === 'gap-and-go');
    expect(gap).toBeDefined();
    expect(gap!.entry).toBe(102.1);
  });

  // ── PC-02: Threshold default values ────────────────────────────────

  it('PATTERN_THRESHOLDS.breakout.rsiMin is 55', () => {
    expect(PATTERN_THRESHOLDS['breakout'].rsiMin).toBe(55);
  });

  it('PATTERN_THRESHOLDS.gap-and-go.gapPct is 0.02', () => {
    expect(PATTERN_THRESHOLDS['gap-and-go'].gapPct).toBe(0.02);
  });

  it('guards against division by zero when entry === stopLoss', () => {
    const closes = Array(50).fill(100);
    const highs = Array(50).fill(100);
    const lows = Array(50).fill(100);
    const volumes = Array(50).fill(1_000_000);
    // ATR = 0 means stop = entry
    const indicators = makeIndicators({ atr: 0, rsi: 48, sma20: 100.5, sma50: 98 });

    const result = detectPatterns(closes, highs, lows, volumes, indicators);
    // Should not crash; patterns with zero ATR are skipped
    for (const p of result) {
      expect(Number.isFinite(p.riskRewardRatio)).toBe(true);
    }
  });
});

// ── computeTechnicalScore ────────────────────────────────────────────

describe('computeTechnicalScore', () => {
  it('returns max score for perfect conditions', () => {
    // SMA20 > SMA50 > SMA200 => trend 30
    // RSI 50-70 => 15, MACD > signal => +10 => momentum 25
    // Best pattern confidence 1.0 => setup 30
    // R:R 3.5 => riskReward 15
    const indicators = makeIndicators({
      sma20: 110,
      sma50: 105,
      sma200: 95,
      rsi: 60,
      macd: { macdLine: 1.0, signalLine: 0.5, histogram: 0.5 },
    });
    const patterns: readonly DetectedPattern[] = [{
      name: 'breakout',
      confidence: 1.0,
      entry: 100,
      stopLoss: 97,
      target: 110.5,
      riskRewardRatio: 3.5,
    }];

    const score = computeTechnicalScore(indicators, patterns, 3.5);
    expect(score.trendAlignment).toBe(30);
    expect(score.momentum).toBe(25);
    expect(score.setupQuality).toBe(30);
    expect(score.riskReward).toBe(15);
    expect(score.total).toBe(100);
  });

  it('applies trend-fallback bonus when no patterns but strong trend', () => {
    // Strong trend (trendAlignment=30, momentum=25) but no patterns
    // → setupQuality should be 10 (fallback bonus)
    const indicators = makeIndicators({
      sma20: 110,
      sma50: 105,
      sma200: 95,
      rsi: 60,
      macd: { macdLine: 1.0, signalLine: 0.5, histogram: 0.5 },
    });

    const score = computeTechnicalScore(indicators, [], 0);
    expect(score.trendAlignment).toBe(30);
    expect(score.momentum).toBe(25);
    expect(score.setupQuality).toBe(10); // trend-fallback bonus
    expect(score.riskReward).toBe(0);
    expect(score.total).toBe(65);
  });

  it('does not apply trend-fallback when patterns exist', () => {
    const indicators = makeIndicators({
      sma20: 110,
      sma50: 105,
      sma200: 95,
      rsi: 60,
      macd: { macdLine: 1.0, signalLine: 0.5, histogram: 0.5 },
    });
    const patterns: readonly DetectedPattern[] = [{
      name: 'breakout',
      confidence: 0.8,
      entry: 100,
      stopLoss: 97,
      target: 106,
      riskRewardRatio: 2.0,
    }];

    const score = computeTechnicalScore(indicators, patterns, 2.0);
    expect(score.setupQuality).toBe(24); // 0.8 * 30 = 24, not 10 fallback
  });

  it('returns minimum score for worst conditions', () => {
    // SMA20 < SMA50 < SMA200 and price below all => trend 0
    // RSI < 30 or > 70 => 3; MACD < signal => momentum 3
    // No patterns => setup 0
    // R:R < 1.5 => riskReward 0
    const indicators = makeIndicators({
      sma20: 80,
      sma50: 85,
      sma200: 90,
      rsi: 75,
      macd: { macdLine: -1.0, signalLine: 0.5, histogram: -1.5 },
    });

    const score = computeTechnicalScore(indicators, [], 0);
    expect(score.trendAlignment).toBe(0);
    expect(score.momentum).toBe(3);
    expect(score.setupQuality).toBe(0);
    expect(score.riskReward).toBe(0);
    expect(score.total).toBe(3);
  });

  it('computes partial scores correctly', () => {
    // SMA20 > SMA50 but SMA50 < SMA200 => trend 20 (not full alignment)
    // RSI 30-50 => 8, MACD > signal => +10 => momentum 18
    // confidence 0.5 => setup 15
    // R:R 2.0 => riskReward 10
    const indicators = makeIndicators({
      sma20: 105,
      sma50: 100,
      sma200: 102,
      rsi: 45,
      macd: { macdLine: 0.5, signalLine: 0.3, histogram: 0.2 },
    });
    const patterns: readonly DetectedPattern[] = [{
      name: 'pullback-to-sma',
      confidence: 0.5,
      entry: 100,
      stopLoss: 97,
      target: 106,
      riskRewardRatio: 2.0,
    }];

    const score = computeTechnicalScore(indicators, patterns, 2.0);
    expect(score.trendAlignment).toBe(20);
    expect(score.momentum).toBe(18);
    expect(score.setupQuality).toBe(15);
    expect(score.riskReward).toBe(10);
    expect(score.total).toBe(63);
  });
});

// ── analyzeTechnical ─────────────────────────────────────────────────

describe('analyzeTechnical', () => {
  it('returns complete TechnicalResult from OHLCV data', () => {
    const ohlcv = generateOHLCV(250);
    const result = analyzeTechnical('TEST', ohlcv);

    expect(result.ticker).toBe('TEST');
    expect(result.indicators.sma20).toBeGreaterThan(0);
    expect(result.indicators.sma50).toBeGreaterThan(0);
    expect(result.indicators.sma200).toBeGreaterThan(0);
    expect(result.indicators.rsi).toBeGreaterThanOrEqual(0);
    expect(result.indicators.rsi).toBeLessThanOrEqual(100);
    expect(result.indicators.atr).toBeGreaterThanOrEqual(0);
    expect(result.score.total).toBeGreaterThanOrEqual(0);
    expect(result.score.total).toBeLessThanOrEqual(100);
    expect(Array.isArray(result.patterns)).toBe(true);
  });

  it('handles insufficient data gracefully (< 200 bars)', () => {
    const ohlcv = generateOHLCV(50);
    const result = analyzeTechnical('SHORT', ohlcv);

    expect(result.ticker).toBe('SHORT');
    expect(result.score.total).toBe(0);
    expect(result.patterns).toEqual([]);
    expect(result.bestEntry).toBe(0);
    expect(result.bestStopLoss).toBe(0);
    expect(result.bestTarget).toBe(0);
    expect(result.bestRiskRewardRatio).toBe(0);
  });

  it('returns frozen (immutable) result', () => {
    const ohlcv = generateOHLCV(250);
    const result = analyzeTechnical('FROZEN', ohlcv);

    expect(Object.isFrozen(result)).toBe(true);
  });

  it('selects best pattern by confidence then R:R', () => {
    // We'll test with real data - the function should pick highest confidence
    const ohlcv = generateOHLCV(250);
    const result = analyzeTechnical('BEST', ohlcv);

    if (result.patterns.length > 1) {
      // Best entry should match the highest-confidence pattern
      const sorted = [...result.patterns].sort((a, b) => {
        if (b.confidence !== a.confidence) return b.confidence - a.confidence;
        return b.riskRewardRatio - a.riskRewardRatio;
      });
      expect(result.bestEntry).toBe(sorted[0].entry);
    }
  });
});
