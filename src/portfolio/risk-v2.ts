/**
 * Risk engine v2 — VIX-adjusted sizing and consecutive loss detection.
 *
 * Pure functions that Plan 03 will wire into the main risk engine.
 */

import { computePositionSize } from '../decision/scoring.js';
import type { RiskCheckResult, RiskSeverity } from './risk.js';

// ── VIX-Adjusted Position Sizing (RISK-02) ──────────────────────────

/** VIX floor/ceiling for multiplier clamping */
const VIX_FLOOR = 12;
const VIX_CEILING = 40;
const VIX_NEUTRAL = 20;

/**
 * Compute position size adjusted for VIX volatility.
 *
 * Formula:
 *   1. baseShares = computePositionSize(nav, maxRiskPct, entry, stop, maxPosPct)
 *   2. vixMultiplier = 20 / clamp(vixLevel, 12, 40)
 *   3. vixShares = floor(baseShares * vixMultiplier)
 *   4. return Math.min(baseShares, vixShares) -- RISK-04: never increase above base
 *
 * When VIX < 20 (low vol), multiplier > 1 but Math.min caps at baseShares.
 * When VIX > 20 (high vol), multiplier < 1 reducing position size.
 * VIX is clamped to [12, 40] to prevent extreme multipliers.
 */
export function computeVixAdjustedSize(
  nav: number,
  maxRiskPct: number,
  entryPrice: number,
  stopLossPrice: number,
  maxPositionPct: number | undefined,
  vixLevel: number,
  maxSpend?: number,
): number {
  const baseShares = computePositionSize(
    nav,
    maxRiskPct,
    entryPrice,
    stopLossPrice,
    maxPositionPct,
    maxSpend,
  );

  if (baseShares === 0) return 0;

  const clampedVix = Math.max(VIX_FLOOR, Math.min(VIX_CEILING, vixLevel));
  const vixMultiplier = VIX_NEUTRAL / clampedVix;
  const vixShares = Math.floor(baseShares * vixMultiplier);

  // RISK-04: never increase position size above base
  return Math.min(baseShares, vixShares);
}

// ── Types ────────────────────────────────────────────────────────────

export interface TradeRecord {
  readonly id: string;
  readonly ticker: string;
  readonly side: 'BUY' | 'SELL';
  readonly shares: number;
  readonly price: number;
  readonly sector: string;
  readonly timestamp: string; // ISO 8601
}

export interface ConsecutiveLossResult {
  readonly consecutiveLosses: number;
  readonly riskPctOverride: number;
  readonly entryPaused: boolean;
  readonly pauseExpiresAt: string | null;
}

// ── Consecutive Loss Streak Detection (RISK-03) ─────────────────────

const LOSS_RISK_THRESHOLD = 3;
const LOSS_PAUSE_THRESHOLD = 5;
const PAUSE_DURATION_MS = 48 * 60 * 60 * 1000; // 48 hours

/**
 * Analyze trade history for consecutive closed-trade losses.
 *
 * Algorithm:
 *   1. Sort trades by timestamp ascending
 *   2. Build map of ticker -> most recent BUY price before each SELL
 *   3. Walk SELL trades from most recent backwards
 *   4. Count consecutive losses until first win (or no more SELLs)
 *
 * Only closed SELL trades count. Open BUY positions are ignored.
 * A win (SELL price >= BUY price) resets the counter.
 *
 * Risk adjustments:
 *   - 3+ consecutive losses: riskPctOverride = min(baseRiskPct, 1.0)
 *   - 5+ consecutive losses: 48h entry pause if still within window
 */
export function analyzeConsecutiveLosses(
  trades: readonly TradeRecord[],
  baseRiskPct: number,
  now: Date,
): ConsecutiveLossResult {
  if (trades.length === 0) {
    return {
      consecutiveLosses: 0,
      riskPctOverride: baseRiskPct,
      entryPaused: false,
      pauseExpiresAt: null,
    };
  }

  // Sort ascending by timestamp
  const sorted = [...trades].sort((a, b) => a.timestamp.localeCompare(b.timestamp));

  // Build ticker -> list of BUY prices (in chronological order)
  const buyPrices: Record<string, number[]> = {};
  const sellTrades: Array<{ ticker: string; price: number; timestamp: string }> = [];

  for (const trade of sorted) {
    if (trade.side === 'BUY') {
      if (!buyPrices[trade.ticker]) {
        buyPrices[trade.ticker] = [];
      }
      buyPrices[trade.ticker].push(trade.price);
    } else {
      sellTrades.push({
        ticker: trade.ticker,
        price: trade.price,
        timestamp: trade.timestamp,
      });
    }
  }

  if (sellTrades.length === 0) {
    return {
      consecutiveLosses: 0,
      riskPctOverride: baseRiskPct,
      entryPaused: false,
      pauseExpiresAt: null,
    };
  }

  // Walk SELL trades from most recent backwards, match each with its BUY
  // Pop from the buyPrices stack in reverse (most recent BUY first) for each sell
  // We need to pair sells with buys in order: process sells forward to consume buys correctly
  const buyIndexes: Record<string, number> = {};
  const sellResults: Array<{ isLoss: boolean; timestamp: string }> = [];

  for (const sell of sellTrades) {
    const buys = buyPrices[sell.ticker];
    if (!buys || buys.length === 0) continue;

    const idx = buyIndexes[sell.ticker] ?? 0;
    if (idx >= buys.length) continue;

    const buyPrice = buys[idx];
    buyIndexes[sell.ticker] = idx + 1;

    sellResults.push({
      isLoss: sell.price < buyPrice,
      timestamp: sell.timestamp,
    });
  }

  // Count consecutive losses from most recent SELL backwards
  let consecutiveLosses = 0;
  let mostRecentLossTimestamp: string | null = null;

  for (let i = sellResults.length - 1; i >= 0; i--) {
    if (sellResults[i].isLoss) {
      consecutiveLosses++;
      // Track the most recent loss (first one we encounter going backwards)
      if (consecutiveLosses === 1) {
        mostRecentLossTimestamp = sellResults[i].timestamp;
      }
    } else {
      break; // Win resets the streak
    }
  }

  // Risk override: >= 3 losses -> cap at 1%
  const riskPctOverride =
    consecutiveLosses >= LOSS_RISK_THRESHOLD
      ? Math.min(baseRiskPct, 1.0)
      : baseRiskPct;

  // Pause: >= 5 losses -> 48h from the 5th loss timestamp
  let entryPaused = false;
  let pauseExpiresAt: string | null = null;

  if (consecutiveLosses >= LOSS_PAUSE_THRESHOLD && mostRecentLossTimestamp) {
    const expiresAt = new Date(
      new Date(mostRecentLossTimestamp).getTime() + PAUSE_DURATION_MS,
    );
    pauseExpiresAt = expiresAt.toISOString();
    entryPaused = now.getTime() < expiresAt.getTime();
  }

  return {
    consecutiveLosses,
    riskPctOverride,
    entryPaused,
    pauseExpiresAt,
  };
}

// ── Risk Check Wrapper ───────────────────────────────────────────────

/**
 * Convert ConsecutiveLossResult to standard RiskCheckResult.
 *
 * passed = !entryPaused (false only during active 48h pause)
 * severity: circuit-breaker when paused, warning otherwise
 */
export function checkConsecutiveLossRisk(
  result: ConsecutiveLossResult,
): RiskCheckResult {
  const paused = result.entryPaused;
  const severity: RiskSeverity = paused ? 'circuit-breaker' : 'warning';

  let description: string;
  if (paused) {
    description = `ENTRY PAUSE: ${result.consecutiveLosses} consecutive losses. Risk reduced to ${result.riskPctOverride}%. Pause expires at ${result.pauseExpiresAt}.`;
  } else if (result.consecutiveLosses >= LOSS_RISK_THRESHOLD) {
    description = `${result.consecutiveLosses} consecutive losses. Risk reduced to ${result.riskPctOverride}%.`;
  } else {
    description = `${result.consecutiveLosses} consecutive losses. No risk adjustment needed.`;
  }

  return {
    rule: 'consecutiveLoss',
    passed: !paused,
    currentValue: result.consecutiveLosses,
    limit: LOSS_PAUSE_THRESHOLD,
    description,
    severity,
  };
}
