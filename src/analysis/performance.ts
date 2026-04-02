/**
 * Performance analytics - pure functions for portfolio metrics.
 * All functions are side-effect-free, operating on arrays of NAV snapshots or trade PnL values.
 */

import type { NAVSnapshot } from '../portfolio/types.js';

export const TRADING_DAYS_PER_YEAR = 252;
const MIN_DATA_POINTS = 30;

export interface BenchmarkResult {
  readonly ticker: string;
  readonly portfolioReturnPct: number;
  readonly benchmarkReturnPct: number;
  readonly alphaPct: number;
  readonly periodDays: number;
  readonly currency: string;
}

export interface MetricResult {
  readonly value: number | null;
  readonly warning: string | null;
}

export interface MaxDrawdownResult {
  readonly maxDrawdownPct: number;
  readonly peakDate: string | null;
  readonly troughDate: string | null;
  readonly peakNav: number;
  readonly troughNav: number;
  readonly recovered: boolean;
  readonly recoveryDate: string | null;
}

/**
 * Compute daily simple returns from NAV snapshots.
 * Sorts by date, returns (curr - prev) / prev for consecutive pairs.
 * Returns [] if fewer than 2 snapshots.
 */
export function computeDailyReturns(snapshots: readonly NAVSnapshot[]): number[] {
  if (snapshots.length < 2) return [];

  const sorted = [...snapshots].sort((a, b) => a.date.localeCompare(b.date));

  const returns: number[] = [];
  for (let i = 1; i < sorted.length; i++) {
    const prev = sorted[i - 1].nav;
    const curr = sorted[i].nav;
    returns.push((curr - prev) / prev);
  }
  return returns;
}

/**
 * Annualized Sharpe Ratio.
 * Data gate: requires >= 30 daily returns.
 * Division guard: returns null if stdDev is zero.
 */
export function sharpeRatio(
  dailyReturns: readonly number[],
  annualRiskFreeRate: number
): MetricResult {
  if (dailyReturns.length < MIN_DATA_POINTS) {
    return { value: null, warning: `Insufficient data: ${dailyReturns.length} returns, need at least ${MIN_DATA_POINTS}` };
  }

  const dailyRf = annualRiskFreeRate / TRADING_DAYS_PER_YEAR;
  const excessReturns = dailyReturns.map(r => r - dailyRf);

  const mean = excessReturns.reduce((s, r) => s + r, 0) / excessReturns.length;

  // Sample standard deviation (n-1)
  const variance = excessReturns.reduce((s, r) => s + (r - mean) ** 2, 0) / (excessReturns.length - 1);
  const stdDev = Math.sqrt(variance);

  if (stdDev < 1e-14) {
    return { value: null, warning: 'Standard deviation is zero — all returns are identical' };
  }

  const annualized = (mean / stdDev) * Math.sqrt(TRADING_DAYS_PER_YEAR);
  return { value: annualized, warning: null };
}

/**
 * Annualized Sortino Ratio.
 * Uses only negative excess returns for downside deviation.
 * Data gate: requires >= 30 daily returns.
 */
export function sortinoRatio(
  dailyReturns: readonly number[],
  annualRiskFreeRate: number
): MetricResult {
  if (dailyReturns.length < MIN_DATA_POINTS) {
    return { value: null, warning: `Insufficient data: ${dailyReturns.length} returns, need at least ${MIN_DATA_POINTS}` };
  }

  const dailyRf = annualRiskFreeRate / TRADING_DAYS_PER_YEAR;
  const excessReturns = dailyReturns.map(r => r - dailyRf);

  const mean = excessReturns.reduce((s, r) => s + r, 0) / excessReturns.length;

  const downsideReturns = dailyReturns.filter(r => r < 0);

  if (downsideReturns.length === 0) {
    return { value: null, warning: 'Cannot compute Sortino — no downside returns found' };
  }

  const downsideDev = Math.sqrt(
    downsideReturns.reduce((s, r) => s + r * r, 0) / downsideReturns.length
  );

  if (downsideDev === 0) {
    return { value: null, warning: 'Downside deviation is zero' };
  }

  const annualized = (mean / downsideDev) * Math.sqrt(TRADING_DAYS_PER_YEAR);
  return { value: annualized, warning: null };
}

/**
 * Max Drawdown analysis.
 * Tracks running peak, computes worst peak-to-trough decline, checks recovery.
 */
export function maxDrawdown(snapshots: readonly NAVSnapshot[]): MaxDrawdownResult {
  const empty: MaxDrawdownResult = {
    maxDrawdownPct: 0,
    peakDate: null,
    troughDate: null,
    peakNav: 0,
    troughNav: 0,
    recovered: false,
    recoveryDate: null,
  };

  if (snapshots.length < 2) return empty;

  const sorted = [...snapshots].sort((a, b) => a.date.localeCompare(b.date));

  let runningPeakNav = sorted[0].nav;
  let runningPeakDate = sorted[0].date;

  let worstDrawdownPct = 0;
  let worstPeakDate = sorted[0].date;
  let worstPeakNav = sorted[0].nav;
  let worstTroughDate = sorted[0].date;
  let worstTroughNav = sorted[0].nav;

  for (let i = 1; i < sorted.length; i++) {
    const snap = sorted[i];

    if (snap.nav >= runningPeakNav) {
      runningPeakNav = snap.nav;
      runningPeakDate = snap.date;
    }

    const drawdown = (runningPeakNav - snap.nav) / runningPeakNav;

    if (drawdown > worstDrawdownPct) {
      worstDrawdownPct = drawdown;
      worstPeakDate = runningPeakDate;
      worstPeakNav = runningPeakNav;
      worstTroughDate = snap.date;
      worstTroughNav = snap.nav;
    }
  }

  if (worstDrawdownPct === 0) return empty;

  // Check recovery: did NAV reach or exceed the peak after the trough?
  let recovered = false;
  let recoveryDate: string | null = null;

  for (const snap of sorted) {
    if (snap.date > worstTroughDate && snap.nav >= worstPeakNav) {
      recovered = true;
      recoveryDate = snap.date;
      break;
    }
  }

  return {
    maxDrawdownPct: worstDrawdownPct,
    peakDate: worstPeakDate,
    troughDate: worstTroughDate,
    peakNav: worstPeakNav,
    troughNav: worstTroughNav,
    recovered,
    recoveryDate,
  };
}

/**
 * Calmar Ratio: annualized return divided by max drawdown.
 * Returns null when max drawdown is zero or insufficient data.
 */
export function calmarRatio(
  snapshots: readonly NAVSnapshot[],
  annualRiskFreeRate: number
): MetricResult {
  if (snapshots.length < 2) {
    return { value: null, warning: 'Insufficient data: need at least 2 snapshots' };
  }

  const sorted = [...snapshots].sort((a, b) => a.date.localeCompare(b.date));
  const firstNav = sorted[0].nav;
  const lastNav = sorted[sorted.length - 1].nav;
  const firstDate = new Date(sorted[0].date);
  const lastDate = new Date(sorted[sorted.length - 1].date);

  const daysDiff = (lastDate.getTime() - firstDate.getTime()) / (1000 * 60 * 60 * 24);
  if (daysDiff <= 0) {
    return { value: null, warning: 'Date range is zero or negative' };
  }

  const years = daysDiff / 365.25;
  const totalReturn = (lastNav - firstNav) / firstNav;
  const annualizedReturn = (1 + totalReturn) ** (1 / years) - 1;

  const dd = maxDrawdown(snapshots);
  if (dd.maxDrawdownPct === 0) {
    return { value: null, warning: 'Max drawdown is zero — cannot compute Calmar Ratio' };
  }

  const excessReturn = annualizedReturn - annualRiskFreeRate;
  const calmar = excessReturn / dd.maxDrawdownPct;

  return { value: calmar, warning: null };
}

/**
 * Trade Expectancy: (winRate * avgWin) - (lossRate * avgLoss).
 * PnL >= 0 counts as a win. Returns null for empty trade list.
 */
export function tradeExpectancy(
  trades: readonly { readonly pnl: number }[]
): MetricResult {
  if (trades.length === 0) {
    return { value: null, warning: 'No trades to compute expectancy' };
  }

  const wins = trades.filter(t => t.pnl >= 0);
  const losses = trades.filter(t => t.pnl < 0);

  const winRate = wins.length / trades.length;
  const lossRate = losses.length / trades.length;

  const avgWin = wins.length > 0
    ? wins.reduce((s, t) => s + t.pnl, 0) / wins.length
    : 0;

  const avgLoss = losses.length > 0
    ? Math.abs(losses.reduce((s, t) => s + t.pnl, 0) / losses.length)
    : 0;

  const expectancy = (winRate * avgWin) - (lossRate * avgLoss);

  return { value: expectancy, warning: null };
}

/**
 * Compare portfolio returns against a benchmark over the same date range.
 * If benchmarkCurrency is 'USD', converts benchmark close prices to EUR via fxRates.
 * Returns null if insufficient data or no overlapping dates.
 */
export function computeBenchmarkComparison(
  navHistory: readonly NAVSnapshot[],
  benchmarkQuotes: readonly { date: Date; close: number }[],
  benchmarkTicker: string,
  benchmarkCurrency: string,
  fxRates?: readonly { date: Date; close: number }[],
): BenchmarkResult | null {
  if (navHistory.length < 2) return null;

  const sorted = [...navHistory].sort((a, b) => a.date.localeCompare(b.date));
  const firstDate = sorted[0].date;
  const lastDate = sorted[sorted.length - 1].date;

  // Helper to format Date to YYYY-MM-DD for comparison
  const toDateStr = (d: Date): string => d.toISOString().slice(0, 10);

  // Filter benchmark quotes to portfolio date range
  const inRange = benchmarkQuotes.filter((q) => {
    const ds = toDateStr(q.date);
    return ds >= firstDate && ds <= lastDate;
  });

  if (inRange.length < 2) return null;

  const sortedBenchmark = [...inRange].sort((a, b) => a.date.getTime() - b.date.getTime());
  const firstBenchmark = sortedBenchmark[0];
  const lastBenchmark = sortedBenchmark[sortedBenchmark.length - 1];

  // Portfolio return
  const firstNav = sorted[0].nav;
  const lastNav = sorted[sorted.length - 1].nav;
  const portfolioReturnPct = ((lastNav - firstNav) / firstNav) * 100;

  // Benchmark return (with optional FX conversion for USD)
  let firstClose = firstBenchmark.close;
  let lastClose = lastBenchmark.close;

  if (benchmarkCurrency === 'USD' && fxRates && fxRates.length > 0) {
    // Build a date->rate map from fxRates
    const rateMap = new Map<string, number>();
    for (const r of fxRates) {
      rateMap.set(toDateStr(r.date), r.close);
    }

    const firstFx = rateMap.get(toDateStr(firstBenchmark.date));
    const lastFx = rateMap.get(toDateStr(lastBenchmark.date));

    if (firstFx && lastFx && firstFx > 0 && lastFx > 0) {
      firstClose = firstBenchmark.close / firstFx;
      lastClose = lastBenchmark.close / lastFx;
    }
  }

  const benchmarkReturnPct = ((lastClose - firstClose) / firstClose) * 100;
  const alphaPct = portfolioReturnPct - benchmarkReturnPct;

  const periodMs = lastBenchmark.date.getTime() - firstBenchmark.date.getTime();
  const periodDays = Math.round(periodMs / (1000 * 60 * 60 * 24));

  return {
    ticker: benchmarkTicker,
    portfolioReturnPct,
    benchmarkReturnPct,
    alphaPct,
    periodDays,
    currency: benchmarkCurrency,
  };
}
