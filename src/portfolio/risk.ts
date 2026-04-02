/**
 * Risk management engine — capital preservation layer.
 *
 * All 8 risk rules as pure functions returning typed RiskCheckResult.
 * Advisory only: reports violations but does not block trades
 * (trades already executed at Scalable Capital).
 *
 * Rules enforced:
 * 1. Max single position: 10% NAV
 * 2. Max sector exposure: 30% NAV
 * 3. Min cash reserve: 20% NAV
 * 4. Max gross exposure: regime-dependent (40-90%)
 * 5. Drawdown circuit breaker: >10% from peak
 * 6. Monthly loss limit: >5% triggers halt
 * 7. Daily loss pause: >3% triggers 48h entry pause
 * 8. Max correlated positions: 3 pairs with r>0.7
 */

import type { PortfolioState, NAVSnapshot, ConsecutiveLossResult } from './types.js';
import type { RegimeState } from '../analysis/regime.js';
import type { Config } from '../config/schema.js';
import type { PriceMap } from './nav.js';
import { checkTrailingStop } from './trailing-stops.js';
import { checkConsecutiveLossRisk } from './risk-v2.js';

// ── Types ─────────────────────────────────────────────────────────────

export type RiskSeverity = 'warning' | 'critical' | 'circuit-breaker';

export interface RiskCheckResult {
  readonly rule: string;
  readonly passed: boolean;
  readonly currentValue: number;
  readonly limit: number;
  readonly description: string;
  readonly severity: RiskSeverity;
}

// ── Constants (not in config per requirements) ────────────────────────

const DAILY_LOSS_PAUSE_PCT = 3;
const MAX_CORRELATED_PAIRS = 3;
const CORRELATION_THRESHOLD = 0.7;
const MIN_CORRELATION_POINTS = 30;

// ── Pearson Correlation ───────────────────────────────────────────────

/**
 * Standard Pearson correlation coefficient.
 * Returns 0 for n < 30 or zero denominator (constant series).
 * Uses last min(x.length, y.length) data points.
 */
export function pearsonCorrelation(
  x: readonly number[],
  y: readonly number[],
): number {
  const n = Math.min(x.length, y.length);
  if (n < MIN_CORRELATION_POINTS) return 0;

  // Use last n points from each array
  const xSlice = x.slice(x.length - n);
  const ySlice = y.slice(y.length - n);

  let sumX = 0;
  let sumY = 0;
  let sumXY = 0;
  let sumX2 = 0;
  let sumY2 = 0;

  for (let i = 0; i < n; i++) {
    sumX += xSlice[i];
    sumY += ySlice[i];
    sumXY += xSlice[i] * ySlice[i];
    sumX2 += xSlice[i] * xSlice[i];
    sumY2 += ySlice[i] * ySlice[i];
  }

  const denominator = Math.sqrt(
    (n * sumX2 - sumX * sumX) * (n * sumY2 - sumY * sumY),
  );

  if (denominator === 0) return 0;

  return (n * sumXY - sumX * sumY) / denominator;
}

// ── Individual Risk Checks ────────────────────────────────────────────

/**
 * Check each position against maxPositionPct (default 10% NAV).
 * Returns one result per position exceeding the limit.
 */
export function checkMaxPosition(
  portfolio: Readonly<PortfolioState>,
  prices: Readonly<PriceMap>,
  nav: number,
  config: Readonly<Config>,
): readonly RiskCheckResult[] {
  const limit = config.riskLimits.maxPositionPct;
  const results: RiskCheckResult[] = [];

  for (const pos of portfolio.positions) {
    const price = prices[pos.ticker];
    if (price === undefined) continue;

    const value = pos.shares * price;
    const pct = (value / nav) * 100;

    if (pct > limit) {
      results.push({
        rule: 'maxPosition',
        passed: false,
        currentValue: pct,
        limit,
        description: `${pos.ticker} is ${pct.toFixed(1)}% of NAV (limit: ${limit}%)`,
        severity: 'critical',
      });
    }
  }

  return results;
}

/**
 * Check sector exposure against maxSectorPct (default 30% NAV).
 * Returns one result per sector exceeding the limit.
 */
export function checkSectorExposure(
  portfolio: Readonly<PortfolioState>,
  prices: Readonly<PriceMap>,
  nav: number,
  config: Readonly<Config>,
): readonly RiskCheckResult[] {
  const limit = config.riskLimits.maxSectorPct;
  const sectorValues: Record<string, number> = {};

  for (const pos of portfolio.positions) {
    const price = prices[pos.ticker];
    if (price === undefined) continue;

    const value = pos.shares * price;
    sectorValues[pos.sector] = (sectorValues[pos.sector] ?? 0) + value;
  }

  const results: RiskCheckResult[] = [];

  for (const [sector, value] of Object.entries(sectorValues)) {
    const pct = (value / nav) * 100;
    if (pct > limit) {
      results.push({
        rule: 'sectorExposure',
        passed: false,
        currentValue: pct,
        limit,
        description: `${sector} sector is ${pct.toFixed(1)}% of NAV (limit: ${limit}%)`,
        severity: 'critical',
      });
    }
  }

  return results;
}

/**
 * Check cash reserve against minCashReservePct (default 20% NAV).
 */
export function checkCashReserve(
  portfolio: Readonly<PortfolioState>,
  nav: number,
  config: Readonly<Config>,
): RiskCheckResult {
  const limit = config.riskLimits.minCashReservePct;
  const pct = (portfolio.cash / nav) * 100;

  return {
    rule: 'cashReserve',
    passed: pct >= limit,
    currentValue: pct,
    limit,
    description: pct >= limit
      ? `Cash reserve ${pct.toFixed(1)}% is above minimum ${limit}%`
      : `Cash reserve ${pct.toFixed(1)}% is below minimum ${limit}%`,
    severity: 'warning',
  };
}

/**
 * Check gross exposure against regime-dependent exposure cap.
 * Uses regimeState.exposureCap (not config.maxGrossExposurePct).
 */
export function checkGrossExposure(
  portfolio: Readonly<PortfolioState>,
  prices: Readonly<PriceMap>,
  nav: number,
  regimeState: Readonly<RegimeState>,
): RiskCheckResult {
  const limit = regimeState.exposureCap;
  let invested = 0;

  for (const pos of portfolio.positions) {
    const price = prices[pos.ticker];
    if (price === undefined) continue;
    invested += pos.shares * price;
  }

  const pct = (invested / nav) * 100;

  return {
    rule: 'grossExposure',
    passed: pct <= limit,
    currentValue: pct,
    limit,
    description: pct <= limit
      ? `Gross exposure ${pct.toFixed(1)}% within ${regimeState.currentRegime} cap of ${limit}%`
      : `Gross exposure ${pct.toFixed(1)}% exceeds ${regimeState.currentRegime} cap of ${limit}%`,
    severity: 'critical',
  };
}

/**
 * Check drawdown from peak NAV against circuit breaker (default 10%).
 * If no history, passes (no peak to compare).
 */
export function checkDrawdownBreaker(
  currentNAV: number,
  navHistory: readonly NAVSnapshot[],
  config: Readonly<Config>,
): RiskCheckResult {
  const limit = config.riskLimits.drawdownCircuitBreakerPct;

  if (navHistory.length === 0) {
    return {
      rule: 'drawdownBreaker',
      passed: true,
      currentValue: 0,
      limit,
      description: 'No NAV history available for drawdown check',
      severity: 'circuit-breaker',
    };
  }

  const peakNAV = Math.max(...navHistory.map((s) => s.nav));
  const drawdownPct = ((peakNAV - currentNAV) / peakNAV) * 100;

  return {
    rule: 'drawdownBreaker',
    passed: drawdownPct <= limit,
    currentValue: drawdownPct,
    limit,
    description: drawdownPct <= limit
      ? `Drawdown ${drawdownPct.toFixed(1)}% from peak ${peakNAV.toFixed(0)} within limit`
      : `CIRCUIT BREAKER: Drawdown ${drawdownPct.toFixed(1)}% from peak ${peakNAV.toFixed(0)} exceeds ${limit}% limit. Reduce positions by 50%.`,
    severity: 'circuit-breaker',
  };
}

/**
 * Check monthly loss against limit (default 5%).
 * Finds first snapshot of current month. If none, passes.
 */
export function checkMonthlyLoss(
  currentNAV: number,
  navHistory: readonly NAVSnapshot[],
  config: Readonly<Config>,
): RiskCheckResult {
  const limit = config.riskLimits.monthlyLossLimitPct;
  const now = new Date();
  const currentMonth = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;

  // Find first snapshot of current month
  const monthSnapshots = navHistory.filter((s) => s.date.startsWith(currentMonth));

  if (monthSnapshots.length === 0) {
    return {
      rule: 'monthlyLoss',
      passed: true,
      currentValue: 0,
      limit,
      description: 'No NAV data for current month',
      severity: 'circuit-breaker',
    };
  }

  // Sort by date and use first as month-start reference
  const sorted = [...monthSnapshots].sort((a, b) => a.date.localeCompare(b.date));
  const monthStartNAV = sorted[0].nav;
  const lossPct = ((monthStartNAV - currentNAV) / monthStartNAV) * 100;

  return {
    rule: 'monthlyLoss',
    passed: lossPct <= limit,
    currentValue: lossPct,
    limit,
    description: lossPct <= limit
      ? `Monthly P&L: ${lossPct > 0 ? '-' : '+'}${Math.abs(lossPct).toFixed(1)}% (limit: -${limit}%)`
      : `TRADING HALT: Monthly loss ${lossPct.toFixed(1)}% exceeds ${limit}% limit. No new entries until next month.`,
    severity: 'circuit-breaker',
  };
}

/**
 * Check daily loss against 3% threshold (hardcoded per RISK-09).
 * Finds most recent previous-day snapshot. If none, passes.
 * >3% triggers 48h entry pause.
 */
export function checkDailyLoss(
  currentNAV: number,
  navHistory: readonly NAVSnapshot[],
): RiskCheckResult {
  const limit = DAILY_LOSS_PAUSE_PCT;

  if (navHistory.length === 0) {
    return {
      rule: 'dailyLoss',
      passed: true,
      currentValue: 0,
      limit,
      description: 'No NAV history for daily loss check',
      severity: 'circuit-breaker',
    };
  }

  // Find most recent snapshot (last entry by date)
  const sorted = [...navHistory].sort((a, b) => a.date.localeCompare(b.date));
  const previousDaySnapshot = sorted[sorted.length - 1];
  const lossPct =
    ((previousDaySnapshot.nav - currentNAV) / previousDaySnapshot.nav) * 100;

  return {
    rule: 'dailyLoss',
    passed: lossPct <= limit,
    currentValue: lossPct,
    limit,
    description: lossPct <= limit
      ? `Daily change: ${lossPct > 0 ? '-' : '+'}${Math.abs(lossPct).toFixed(1)}% (limit: -${limit}%)`
      : `48h ENTRY PAUSE: Daily loss ${lossPct.toFixed(1)}% exceeds ${limit}% threshold. No new entries for 48 hours.`,
    severity: 'circuit-breaker',
  };
}

/**
 * Check for correlated positions (r > 0.7).
 * If more than maxCorrelated pairs have r > threshold, fail.
 * Returns one result per correlated pair found.
 */
export function checkCorrelatedPositions(
  closePrices: Readonly<Record<string, readonly number[]>>,
  maxCorrelated: number = MAX_CORRELATED_PAIRS,
): readonly RiskCheckResult[] {
  const tickers = Object.keys(closePrices);
  const correlatedPairs: Array<{ pair: string; correlation: number }> = [];

  for (let i = 0; i < tickers.length; i++) {
    for (let j = i + 1; j < tickers.length; j++) {
      const tickerA = tickers[i];
      const tickerB = tickers[j];
      const r = pearsonCorrelation(closePrices[tickerA], closePrices[tickerB]);

      if (Math.abs(r) > CORRELATION_THRESHOLD) {
        correlatedPairs.push({
          pair: `${tickerA}/${tickerB}`,
          correlation: r,
        });
      }
    }
  }

  if (correlatedPairs.length <= maxCorrelated) {
    return correlatedPairs.map((cp) => ({
      rule: 'correlatedPositions',
      passed: true,
      currentValue: cp.correlation,
      limit: CORRELATION_THRESHOLD,
      description: `${cp.pair} correlation ${cp.correlation.toFixed(2)} (within limit of ${maxCorrelated} correlated pairs)`,
      severity: 'warning' as RiskSeverity,
    }));
  }

  return correlatedPairs.map((cp) => ({
    rule: 'correlatedPositions',
    passed: false,
    currentValue: cp.correlation,
    limit: CORRELATION_THRESHOLD,
    description: `${cp.pair} correlation ${cp.correlation.toFixed(2)} — ${correlatedPairs.length} correlated pairs exceed max of ${maxCorrelated}`,
    severity: 'critical' as RiskSeverity,
  }));
}

// ── Aggregate Check ───────────────────────────────────────────────────

/**
 * Run all risk checks and return flat array of results.
 * Pure function — no I/O. The CLI orchestrator provides all inputs.
 */
export function checkAllRiskLimits(
  portfolio: Readonly<PortfolioState>,
  prices: Readonly<PriceMap>,
  nav: number,
  navHistory: readonly NAVSnapshot[],
  regimeState: Readonly<RegimeState>,
  config: Readonly<Config>,
  closePrices: Readonly<Record<string, readonly number[]>>,
  v2Options?: {
    readonly trailingStops?: readonly { ticker: string; stopLevel: number }[];
    readonly consecutiveLossResult?: ConsecutiveLossResult;
  },
): readonly RiskCheckResult[] {
  const results: RiskCheckResult[] = [
    ...checkMaxPosition(portfolio, prices, nav, config),
    ...checkSectorExposure(portfolio, prices, nav, config),
    checkCashReserve(portfolio, nav, config),
    checkGrossExposure(portfolio, prices, nav, regimeState),
    checkDrawdownBreaker(nav, navHistory, config),
    checkMonthlyLoss(nav, navHistory, config),
    checkDailyLoss(nav, navHistory),
    ...checkCorrelatedPositions(closePrices),
  ];

  // v2 risk rules (only when data provided — CLI gates via feature flag)
  if (v2Options?.trailingStops) {
    for (const ts of v2Options.trailingStops) {
      const price = prices[ts.ticker];
      if (price !== undefined) {
        results.push(checkTrailingStop(ts.ticker, price, ts.stopLevel));
      }
    }
  }
  if (v2Options?.consecutiveLossResult) {
    results.push(checkConsecutiveLossRisk(v2Options.consecutiveLossResult));
  }

  return results;
}
