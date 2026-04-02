/**
 * Pattern detection, technical scoring, and entry/stop/target computation.
 *
 * Pure functions consuming indicator values from indicators.ts
 * and types from types.ts.
 */

import { computeSMA, computeRSI, computeMACD, computeATR } from './indicators.js';
import type {
  IndicatorValues,
  DetectedPattern,
  TechnicalScore,
  TechnicalResult,
  PatternName,
  PatternThresholdOverrides,
  PullbackToSMAThresholds,
  BreakoutThresholds,
  MeanReversionThresholds,
  GapAndGoThresholds,
  TrendingMomentumThresholds,
} from './types.js';
import type { OHLCV } from '../data/types.js';

// ── Pattern Thresholds (tunable) ─────────────────────────────────────

export const PATTERN_THRESHOLDS = {
  'pullback-to-sma': {
    proximityPct: 0.025,    // within 2.5% of SMA (was 1.5%)
    rsiMin: 35,
    rsiMax: 60,
    atrMultiplier: 2.5,     // stop = entry - ATR * multiplier (was 1.5)
  },
  'breakout': {
    lookbackDays: 20,
    volumeMultiplier: 1.25, // volume > 1.25x average (was 1.5x)
    rsiMin: 55,             // momentum confirmation (tightened from 50)
    atrMultiplier: 2.0,     // (was 1.0)
  },
  'mean-reversion': {
    rsiMax: 35,             // slightly less extreme (was 30)
    belowSMA200Pct: 0.05,  // price > 5% below SMA200 (was 10%)
    atrMultiplier: 3.0,     // (was 2.0) — counter-trend needs most room
  },
  'gap-and-go': {
    gapPct: 0.02,           // gap > 2% from previous close (tightened from 1.5%)
    volumeMultiplier: 1.5,  // volume > 1.5x average (was 2.0x)
    atrMultiplier: 2.0,     // (was 1.5)
  },
  'trending-momentum': {
    rsiMin: 50,
    rsiMax: 70,
    maxDistAboveSMA50Pct: 0.05, // not overextended: within 5% above SMA50
    atrMultiplier: 2.5,     // (was 1.5)
  },
} as const;

// ── VIX-Adaptive Stop Widening ───────────────────────────────────────

/**
 * Adjust ATR multiplier based on current VIX level.
 * Higher VIX → wider stops to avoid being stopped out by noise.
 */
export function adjustMultiplierForVIX(baseMultiplier: number, vixLevel: number): number {
  if (vixLevel <= 15) return baseMultiplier * 0.8;   // calm market → tighter stops OK
  if (vixLevel <= 20) return baseMultiplier;          // normal
  if (vixLevel <= 30) return baseMultiplier * 1.3;    // elevated vol → 30% wider
  return baseMultiplier * 1.6;                        // extreme vol → 60% wider
}

// ── Pattern Detection Helpers ────────────────────────────────────────

function computeAverageVolume(volumes: readonly number[]): number {
  if (volumes.length === 0) return 0;
  const sum = volumes.reduce((a, b) => a + b, 0);
  return sum / volumes.length;
}

/**
 * Check if the last N bars of volume are strictly monotonically increasing.
 * Returns false if fewer than `bars` values are available.
 */
export function hasRisingVolume(volumes: readonly number[], bars: number): boolean {
  if (volumes.length < bars) return false;
  const slice = volumes.slice(-bars);
  for (let i = 1; i < slice.length; i++) {
    if (slice[i] <= slice[i - 1]) return false;
  }
  return true;
}

function buildPattern(
  name: PatternName,
  confidence: number,
  entry: number,
  atr: number,
  atrMultiplier: number,
): DetectedPattern | null {
  const risk = atr * atrMultiplier;
  const stopLoss = entry - risk;

  // Guard: entry === stopLoss (zero ATR)
  if (entry === stopLoss || risk === 0) return null;

  // Minimum 2:1 R:R
  const minRR = 2;
  const target = entry + minRR * risk;
  const riskRewardRatio = (target - entry) / (entry - stopLoss);

  return {
    name,
    confidence,
    entry,
    stopLoss,
    target,
    riskRewardRatio,
  };
}

function detectPullbackToSMA(
  closes: readonly number[],
  indicators: IndicatorValues,
  overrides?: Partial<PullbackToSMAThresholds>,
): DetectedPattern | null {
  const t = { ...PATTERN_THRESHOLDS['pullback-to-sma'], ...overrides };
  const price = closes[closes.length - 1];

  // Uptrend: SMA20 > SMA50
  if (indicators.sma20 <= indicators.sma50) return null;

  // RSI in range
  if (indicators.rsi < t.rsiMin || indicators.rsi > t.rsiMax) return null;

  // Price within 1.5% of SMA20 or SMA50
  const distSMA20 = Math.abs(price - indicators.sma20) / indicators.sma20;
  const distSMA50 = Math.abs(price - indicators.sma50) / indicators.sma50;
  const nearSMA = distSMA20 <= t.proximityPct || distSMA50 <= t.proximityPct;
  if (!nearSMA) return null;

  // Confidence: closer to SMA = higher confidence, RSI center (47.5) = higher
  const bestDist = Math.min(distSMA20, distSMA50);
  const distConfidence = 1 - (bestDist / t.proximityPct);
  const rsiCenter = (t.rsiMin + t.rsiMax) / 2;
  const rsiRange = (t.rsiMax - t.rsiMin) / 2;
  const rsiConfidence = 1 - Math.abs(indicators.rsi - rsiCenter) / rsiRange;
  const confidence = Math.min(1, Math.max(0, (distConfidence + rsiConfidence) / 2));

  return buildPattern('pullback-to-sma', confidence, price, indicators.atr, t.atrMultiplier);
}

function detectBreakout(
  closes: readonly number[],
  highs: readonly number[],
  volumes: readonly number[],
  indicators: IndicatorValues,
  overrides?: Partial<BreakoutThresholds>,
): DetectedPattern | null {
  const t = { ...PATTERN_THRESHOLDS['breakout'], ...overrides };
  const price = closes[closes.length - 1];

  // RSI > 55
  if (indicators.rsi <= t.rsiMin) return null;

  // Price breaks 20-day high (excluding current bar)
  const lookback = Math.min(t.lookbackDays, highs.length - 1);
  if (lookback < 1) return null;

  const recentHighs = highs.slice(-lookback - 1, -1);
  const maxHigh = Math.max(...recentHighs);
  if (price <= maxHigh) return null;

  // Volume > 1.25x average
  const avgVol = computeAverageVolume(volumes.slice(0, -1));
  const currentVol = volumes[volumes.length - 1];
  if (avgVol === 0 || currentVol <= avgVol * t.volumeMultiplier) return null;

  // 3-bar strictly rising volume confirmation
  if (!hasRisingVolume(volumes, 3)) return null;

  // Confidence: how much price exceeds high, volume excess
  const priceExcess = Math.min(1, (price - maxHigh) / maxHigh * 10);
  const volExcess = Math.min(1, (currentVol / avgVol - t.volumeMultiplier) / t.volumeMultiplier);
  const confidence = Math.min(1, Math.max(0, (priceExcess + volExcess + 0.5) / 2));

  return buildPattern('breakout', confidence, price, indicators.atr, t.atrMultiplier);
}

function detectMeanReversion(
  closes: readonly number[],
  indicators: IndicatorValues,
  sma200History?: readonly number[],
  overrides?: Partial<MeanReversionThresholds>,
): DetectedPattern | null {
  const t = { ...PATTERN_THRESHOLDS['mean-reversion'], ...overrides };
  const price = closes[closes.length - 1];

  // RSI < 35
  if (indicators.rsi >= t.rsiMax) return null;

  // Price > 5% below SMA200
  if (indicators.sma200 === 0) return null;
  const belowPct = (indicators.sma200 - price) / indicators.sma200;
  if (belowPct < t.belowSMA200Pct) return null;

  // SMA200 slope check: reject if SMA200 is falling over last 20 bars
  if (sma200History && sma200History.length >= 21) {
    const slope = sma200History[sma200History.length - 1] - sma200History[sma200History.length - 21];
    if (slope <= 0) return null;
  }

  // Confidence: deeper oversold = higher
  const rsiConfidence = Math.min(1, (t.rsiMax - indicators.rsi) / t.rsiMax);
  const depthConfidence = Math.min(1, belowPct / 0.25); // 25% below = max
  const confidence = Math.min(1, Math.max(0, (rsiConfidence + depthConfidence) / 2));

  return buildPattern('mean-reversion', confidence, price, indicators.atr, t.atrMultiplier);
}

function detectGapAndGo(
  closes: readonly number[],
  volumes: readonly number[],
  indicators: IndicatorValues,
  overrides?: Partial<GapAndGoThresholds>,
): DetectedPattern | null {
  const t = { ...PATTERN_THRESHOLDS['gap-and-go'], ...overrides };

  if (closes.length < 2) return null;

  const price = closes[closes.length - 1];
  const prevClose = closes[closes.length - 2];

  // Gap > 2% from previous close
  if (prevClose === 0) return null;
  const gapPct = (price - prevClose) / prevClose;
  if (gapPct <= t.gapPct) return null;

  // Volume > 2x average
  const avgVol = computeAverageVolume(volumes.slice(0, -1));
  const currentVol = volumes[volumes.length - 1];
  if (avgVol === 0 || currentVol <= avgVol * t.volumeMultiplier) return null;

  // Confidence: bigger gap and higher volume = more confident
  const gapConfidence = Math.min(1, gapPct / 0.05); // 5% gap = max
  const volConfidence = Math.min(1, (currentVol / avgVol - t.volumeMultiplier) / t.volumeMultiplier);
  const confidence = Math.min(1, Math.max(0, (gapConfidence + volConfidence + 0.3) / 2));

  return buildPattern('gap-and-go', confidence, price, indicators.atr, t.atrMultiplier);
}

function detectTrendingMomentum(
  closes: readonly number[],
  indicators: IndicatorValues,
  overrides?: Partial<TrendingMomentumThresholds>,
): DetectedPattern | null {
  const t = { ...PATTERN_THRESHOLDS['trending-momentum'], ...overrides };
  const price = closes[closes.length - 1];

  // Full uptrend: SMA20 > SMA50 > SMA200
  if (indicators.sma20 <= indicators.sma50 || indicators.sma50 <= indicators.sma200) return null;

  // RSI in healthy momentum range
  if (indicators.rsi < t.rsiMin || indicators.rsi > t.rsiMax) return null;

  // MACD positive (bullish momentum)
  if (indicators.macd.macdLine <= indicators.macd.signalLine) return null;

  // Not overextended: price within 5% above SMA50
  if (indicators.sma50 === 0) return null;
  const distAboveSMA50 = (price - indicators.sma50) / indicators.sma50;
  if (distAboveSMA50 < 0 || distAboveSMA50 > t.maxDistAboveSMA50Pct) return null;

  // Confidence: centered RSI + tight trend alignment + MACD strength
  const rsiCenter = (t.rsiMin + t.rsiMax) / 2; // 60
  const rsiRange = (t.rsiMax - t.rsiMin) / 2;  // 10
  const rsiConfidence = 1 - Math.abs(indicators.rsi - rsiCenter) / rsiRange;
  const distConfidence = 1 - (distAboveSMA50 / t.maxDistAboveSMA50Pct);
  const confidence = Math.min(1, Math.max(0, (rsiConfidence + distConfidence) / 2));

  // Stop at SMA50 or ATR-based, whichever gives more room
  const atrStop = price - indicators.atr * t.atrMultiplier;
  const smaStop = indicators.sma50;
  const stopLoss = Math.min(atrStop, smaStop);

  if (price <= stopLoss) return null;

  const risk = price - stopLoss;
  if (risk === 0) return null;

  const minRR = 2;
  const target = price + minRR * risk;
  const riskRewardRatio = (target - price) / risk;

  return {
    name: 'trending-momentum',
    confidence,
    entry: price,
    stopLoss,
    target,
    riskRewardRatio,
  };
}

// ── Public API ───────────────────────────────────────────────────────

/**
 * Detect matching setup patterns from price/volume data and indicator values.
 * Returns array of DetectedPattern (may be empty if nothing matches).
 */
export function detectPatterns(
  closes: readonly number[],
  highs: readonly number[],
  _lows: readonly number[],
  volumes: readonly number[],
  indicators: IndicatorValues,
  overrides?: PatternThresholdOverrides,
  sma200History?: readonly number[],
): readonly DetectedPattern[] {
  const patterns: DetectedPattern[] = [];

  const pullback = detectPullbackToSMA(closes, indicators, overrides?.['pullback-to-sma']);
  if (pullback) patterns.push(pullback);

  const breakout = detectBreakout(closes, highs, volumes, indicators, overrides?.['breakout']);
  if (breakout) patterns.push(breakout);

  const meanRev = detectMeanReversion(closes, indicators, sma200History, overrides?.['mean-reversion']);
  if (meanRev) patterns.push(meanRev);

  const gap = detectGapAndGo(closes, volumes, indicators, overrides?.['gap-and-go']);
  if (gap) patterns.push(gap);

  const trending = detectTrendingMomentum(closes, indicators, overrides?.['trending-momentum']);
  if (trending) patterns.push(trending);

  return patterns;
}

/**
 * Compute technical score from indicator values, detected patterns, and best R:R ratio.
 *
 * Weights: trendAlignment (0-30), momentum (0-25), setupQuality (0-30), riskReward (0-15)
 */
export function computeTechnicalScore(
  indicators: IndicatorValues,
  patterns: readonly DetectedPattern[],
  bestRR: number,
): TechnicalScore {
  // Trend Alignment (0-30)
  let trendAlignment = 0;
  if (indicators.sma20 > indicators.sma50 && indicators.sma50 > indicators.sma200) {
    trendAlignment = 30;
  } else if (indicators.sma20 > indicators.sma50 && indicators.sma20 > indicators.sma200) {
    // SMA20 > SMA50 and price implied above SMA200 (SMA20 serves as price proxy)
    trendAlignment = 20;
  } else if (indicators.sma20 > indicators.sma200) {
    trendAlignment = 10;
  }

  // Momentum (0-25)
  let momentumRSI = 3;
  if (indicators.rsi >= 50 && indicators.rsi <= 70) {
    momentumRSI = 15;
  } else if (indicators.rsi >= 30 && indicators.rsi < 50) {
    momentumRSI = 8;
  }

  const momentumMACD = indicators.macd.macdLine > indicators.macd.signalLine ? 10 : 0;
  const momentum = momentumRSI + momentumMACD;

  // Setup Quality (0-30)
  let setupQuality = 0;
  if (patterns.length > 0) {
    const bestConfidence = Math.max(...patterns.map((p) => p.confidence));
    setupQuality = Math.round(bestConfidence * 30);
  } else if (trendAlignment >= 20 && momentum >= 15) {
    // Trend-fallback: strong trend without specific pattern still gets partial credit
    setupQuality = 10;
  }

  // Risk/Reward (0-15)
  let riskReward = 0;
  if (bestRR >= 3) {
    riskReward = 15;
  } else if (bestRR >= 2) {
    riskReward = 10;
  } else if (bestRR >= 1.5) {
    riskReward = 5;
  }

  const total = trendAlignment + momentum + setupQuality + riskReward;

  return { total, trendAlignment, momentum, setupQuality, riskReward };
}

/**
 * Orchestration function: extract arrays from OHLCV, compute indicators,
 * detect patterns, compute score, return frozen TechnicalResult.
 */
export function analyzeTechnical(
  ticker: string,
  ohlcvData: readonly OHLCV[],
  overrides?: PatternThresholdOverrides,
  vixLevel?: number,
): TechnicalResult {
  const MIN_BARS = 200;

  // Insufficient data guard
  if (ohlcvData.length < MIN_BARS) {
    const emptyResult: TechnicalResult = {
      ticker,
      indicators: {
        sma20: 0,
        sma50: 0,
        sma200: 0,
        rsi: 0,
        macd: { macdLine: 0, signalLine: 0, histogram: 0 },
        atr: 0,
      },
      patterns: [],
      score: { total: 0, trendAlignment: 0, momentum: 0, setupQuality: 0, riskReward: 0 },
      bestEntry: 0,
      bestStopLoss: 0,
      bestTarget: 0,
      bestRiskRewardRatio: 0,
    };
    return Object.freeze(emptyResult);
  }

  // Extract arrays
  const closes = ohlcvData.map((q) => q.close);
  const highs = ohlcvData.map((q) => q.high);
  const lows = ohlcvData.map((q) => q.low);  // Used for ATR computation
  const volumes = ohlcvData.map((q) => q.volume);

  // Compute indicators
  const sma20Arr = computeSMA(closes, 20);
  const sma50Arr = computeSMA(closes, 50);
  const sma200Arr = computeSMA(closes, 200);
  const rsiArr = computeRSI(closes, 14);
  const macdResult = computeMACD(closes);
  const atrArr = computeATR(highs, lows, closes, 14);

  // Get latest values
  const sma20 = sma20Arr.length > 0 ? sma20Arr[sma20Arr.length - 1] : 0;
  const sma50 = sma50Arr.length > 0 ? sma50Arr[sma50Arr.length - 1] : 0;
  const sma200 = sma200Arr.length > 0 ? sma200Arr[sma200Arr.length - 1] : 0;
  const rsi = rsiArr.length > 0 ? rsiArr[rsiArr.length - 1] : 50;
  const atr = atrArr.length > 0 ? atrArr[atrArr.length - 1] : 0;

  const macdLine = macdResult.macdLine.length > 0
    ? macdResult.macdLine[macdResult.macdLine.length - 1]
    : 0;
  const signalLine = macdResult.signalLine.length > 0
    ? macdResult.signalLine[macdResult.signalLine.length - 1]
    : 0;
  const histogram = macdResult.histogram.length > 0
    ? macdResult.histogram[macdResult.histogram.length - 1]
    : 0;

  const indicators: IndicatorValues = {
    sma20,
    sma50,
    sma200,
    rsi,
    macd: { macdLine, signalLine, histogram },
    atr,
  };

  // Compute SMA200 history for mean-reversion slope check.
  // sma200Arr contains all SMA200 values; pass last 21 for slope computation.
  // Requires 220+ closes for 21 SMA200 values; shorter windows gracefully degrade
  // (slope check skipped inside detectMeanReversion when < 21 values).
  const sma200History = sma200Arr.length >= 21
    ? sma200Arr.slice(-21)
    : sma200Arr;

  // Apply VIX-adaptive stop widening if vixLevel provided
  const effectiveOverrides: PatternThresholdOverrides | undefined =
    vixLevel !== undefined
      ? {
          'pullback-to-sma': {
            ...overrides?.['pullback-to-sma'],
            atrMultiplier: adjustMultiplierForVIX(
              overrides?.['pullback-to-sma']?.atrMultiplier ?? PATTERN_THRESHOLDS['pullback-to-sma'].atrMultiplier,
              vixLevel,
            ),
          },
          'breakout': {
            ...overrides?.['breakout'],
            atrMultiplier: adjustMultiplierForVIX(
              overrides?.['breakout']?.atrMultiplier ?? PATTERN_THRESHOLDS['breakout'].atrMultiplier,
              vixLevel,
            ),
          },
          'mean-reversion': {
            ...overrides?.['mean-reversion'],
            atrMultiplier: adjustMultiplierForVIX(
              overrides?.['mean-reversion']?.atrMultiplier ?? PATTERN_THRESHOLDS['mean-reversion'].atrMultiplier,
              vixLevel,
            ),
          },
          'gap-and-go': {
            ...overrides?.['gap-and-go'],
            atrMultiplier: adjustMultiplierForVIX(
              overrides?.['gap-and-go']?.atrMultiplier ?? PATTERN_THRESHOLDS['gap-and-go'].atrMultiplier,
              vixLevel,
            ),
          },
          'trending-momentum': {
            ...overrides?.['trending-momentum'],
            atrMultiplier: adjustMultiplierForVIX(
              overrides?.['trending-momentum']?.atrMultiplier ?? PATTERN_THRESHOLDS['trending-momentum'].atrMultiplier,
              vixLevel,
            ),
          },
        }
      : overrides;

  // Detect patterns
  const patterns = detectPatterns(closes, highs, lows, volumes, indicators, effectiveOverrides, sma200History);

  // Select best pattern (highest confidence, then highest R:R as tiebreaker)
  let bestEntry = 0;
  let bestStopLoss = 0;
  let bestTarget = 0;
  let bestRiskRewardRatio = 0;

  if (patterns.length > 0) {
    const sorted = [...patterns].sort((a, b) => {
      if (b.confidence !== a.confidence) return b.confidence - a.confidence;
      return b.riskRewardRatio - a.riskRewardRatio;
    });
    const best = sorted[0];
    bestEntry = best.entry;
    bestStopLoss = best.stopLoss;
    bestTarget = best.target;
    bestRiskRewardRatio = best.riskRewardRatio;
  }

  // Compute score
  const score = computeTechnicalScore(indicators, patterns, bestRiskRewardRatio);

  const result: TechnicalResult = {
    ticker,
    indicators,
    patterns,
    score,
    bestEntry,
    bestStopLoss,
    bestTarget,
    bestRiskRewardRatio,
  };

  return Object.freeze(result);
}
