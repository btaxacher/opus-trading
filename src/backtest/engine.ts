/**
 * Backtest replay engine.
 *
 * Pure in-memory functions: no state writes, no side effects.
 * Replays technical scoring on historical OHLCV with sliding windows
 * and simplified regime overlay (SMA200-based).
 */

import { computeSMA } from '../analysis/indicators.js';
import { analyzeTechnical } from '../analysis/technical.js';
import type { OHLCV } from '../data/types.js';
import type { BacktestConfig, BacktestResult, DailySignal, PatternName } from './types.js';

// ── Regime Classification Constants ──────────────────────────────────

const REGIME_RISK_ON = 90;
const REGIME_VOLATILE = 50;
const REGIME_RISK_OFF = 15;
const REGIME_THRESHOLD = 0.02; // 2% above/below SMA200
const SMA_PERIOD = 200;
// 200 bars minimum for SMA200 computation. Full SMA200 slope check in
// detectMeanReversion requires 220+ bars (21 SMA200 values). Windows of
// 200-219 bars gracefully degrade: the slope check is skipped and the
// pattern is detected based on RSI/price conditions alone.
const MIN_LOOKBACK = 200;

// Backtest composite weights: Tech 58% + Regime 42%
// Derived from live weights: tech/(tech+regime) = 0.35/(0.35+0.25) = 0.583
const WEIGHT_TECHNICAL = 0.58;
const WEIGHT_REGIME = 0.42;

// ── Helpers ──────────────────────────────────────────────────────────

function formatDate(d: Date): string {
  const year = d.getFullYear();
  const month = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

// ── Public API ───────────────────────────────────────────────────────

/**
 * Compute historical regime scores from S&P 500 OHLCV data.
 *
 * Uses SMA200 of closes to classify each day:
 * - Price >2% above SMA200 = 90 (RISK_ON)
 * - Price within +/-2% of SMA200 = 50 (VOLATILE)
 * - Price >2% below SMA200 = 15 (RISK_OFF)
 *
 * Returns empty array if fewer than 200 bars.
 * Results start at bar index 199 (first available SMA200 point).
 */
export function computeHistoricalRegimeScores(
  spyOhlcv: readonly OHLCV[],
): readonly { readonly date: string; readonly score: number }[] {
  if (spyOhlcv.length < SMA_PERIOD) return [];

  const closes = spyOhlcv.map((bar) => bar.close);
  const sma200 = computeSMA(closes, SMA_PERIOD);

  // sma200[0] corresponds to bar index 199 (SMA_PERIOD - 1)
  const results: { readonly date: string; readonly score: number }[] = [];

  for (let i = 0; i < sma200.length; i++) {
    const barIndex = SMA_PERIOD - 1 + i;
    const close = closes[barIndex];
    const smaValue = sma200[i];
    const pctFromSMA = (close - smaValue) / smaValue;

    let score: number;
    if (pctFromSMA > REGIME_THRESHOLD) {
      score = REGIME_RISK_ON;
    } else if (pctFromSMA > -REGIME_THRESHOLD) {
      score = REGIME_VOLATILE;
    } else {
      score = REGIME_RISK_OFF;
    }

    results.push({
      date: formatDate(spyOhlcv[barIndex].date),
      score,
    });
  }

  return results;
}

/**
 * Replay technical scoring over historical OHLCV using a 200-bar sliding window.
 *
 * At each bar t (starting at index 200), extracts window [t-200..t] (201 bars),
 * calls analyzeTechnical, and computes composite = tech * 0.58 + regime * 0.42.
 *
 * Uses "last known" regime score for dates without S&P 500 data.
 * Default regime score is 50 (VOLATILE) if no regime data available.
 */
export function replayTechnical(
  ticker: string,
  ohlcv: readonly OHLCV[],
  regimeScores: readonly { readonly date: string; readonly score: number }[],
): readonly DailySignal[] {
  if (ohlcv.length <= MIN_LOOKBACK) return [];

  // Build date->score map for O(1) lookup
  const regimeMap = new Map<string, number>();
  for (const rs of regimeScores) {
    regimeMap.set(rs.date, rs.score);
  }

  let lastKnownRegime = REGIME_VOLATILE; // default fallback
  const signals: DailySignal[] = [];

  for (let i = MIN_LOOKBACK; i < ohlcv.length; i++) {
    // 201 bars: [i-200..i] inclusive, analyzeTechnical needs >= 200
    const window = ohlcv.slice(i - MIN_LOOKBACK, i + 1);
    const techResult = analyzeTechnical(ticker, window);
    const technicalScore = techResult.score.total;

    const dateStr = formatDate(ohlcv[i].date);
    const mappedRegime = regimeMap.get(dateStr);
    if (mappedRegime !== undefined) {
      lastKnownRegime = mappedRegime;
    }
    const regimeScore = lastKnownRegime;

    const compositeScore = technicalScore * WEIGHT_TECHNICAL + regimeScore * WEIGHT_REGIME;

    // Extract best pattern by confidence (highest first)
    const bestPattern: PatternName | null = techResult.patterns.length > 0
      ? [...techResult.patterns].sort((a, b) => b.confidence - a.confidence)[0].name
      : null;

    signals.push({
      date: dateStr,
      technicalScore,
      regimeScore,
      compositeScore,
      close: ohlcv[i].close,
      pattern: bestPattern,
    });
  }

  return signals;
}

/**
 * Orchestrate a full backtest run for a single ticker.
 *
 * 1. Compute regime scores from S&P 500 data
 * 2. Replay technical scoring with sliding windows
 * 3. Filter by from/to dates if specified
 * 4. Return BacktestResult (bands=[] -- filled by report module)
 */
export function runBacktest(
  config: BacktestConfig,
  tickerOhlcv: readonly OHLCV[],
  spyOhlcv: readonly OHLCV[],
): BacktestResult {
  const regimeScores = computeHistoricalRegimeScores(spyOhlcv);
  const allSignals = replayTechnical(config.ticker, tickerOhlcv, regimeScores);

  // Filter by date range
  const filtered = allSignals.filter((signal) => {
    if (config.from && signal.date < config.from) return false;
    if (config.to && signal.date > config.to) return false;
    return true;
  });

  const dateRange = filtered.length > 0
    ? { from: filtered[0].date, to: filtered[filtered.length - 1].date }
    : { from: '', to: '' };

  return {
    ticker: config.ticker,
    signals: filtered,
    bands: [],
    totalDays: filtered.length,
    dateRange,
  };
}
