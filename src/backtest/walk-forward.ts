/**
 * Walk-forward analysis engine.
 *
 * Rolling-window validation: trains on N days, tests on M days, steps forward
 * by S days. Computes Walk-Forward Efficiency (WFE) per window to detect
 * overfitting.
 *
 * Pure orchestrator -- all simulation logic lives in portfolio-simulator.ts.
 */

import { simulatePortfolio } from './portfolio-simulator.js';
import type {
  DailySignal,
  PortfolioSimConfig,
  WFAConfig,
  WFAResult,
  WFAWindowResult,
} from './types.js';

// ── Public API ──────────────────────────────────────────────────────

/**
 * Compute Walk-Forward Efficiency: OOS Sharpe / IS Sharpe.
 *
 * Returns null when:
 * - Either input is null
 * - IS Sharpe <= 0 (negative or zero IS makes ratio meaningless)
 */
export function computeWFE(
  isSharpe: number | null,
  oosSharpe: number | null,
): number | null {
  if (isSharpe === null || oosSharpe === null) return null;
  if (isSharpe <= 0) return null;
  return oosSharpe / isSharpe;
}

/**
 * Filter each ticker's signals to a [fromDate, toDate] inclusive date range.
 *
 * Returns a new Map with the same keys but filtered signal arrays.
 */
export function sliceSignalsByDateRange(
  signals: ReadonlyMap<string, readonly DailySignal[]>,
  fromDate: string,
  toDate: string,
): ReadonlyMap<string, readonly DailySignal[]> {
  const result = new Map<string, readonly DailySignal[]>();
  for (const [ticker, tickerSignals] of signals) {
    const filtered = tickerSignals.filter(
      (s) => s.date >= fromDate && s.date <= toDate,
    );
    result.set(ticker, filtered);
  }
  return result;
}

/**
 * Run walk-forward analysis with rolling train/test windows.
 *
 * Algorithm:
 * 1. Collect all unique dates across tickers, sorted ascending
 * 2. If total days < trainDays + testDays, return empty result
 * 3. Roll windows: step by stepDays until data exhausted
 * 4. For each window: simulate IS and OOS separately, compute WFE
 * 5. Aggregate: avgWFE (mean of non-null), totalOOSTrades, last window OOS metrics
 *
 * Design choice: aggregateOOSMetrics uses the LAST window's OOS metrics as
 * approximation. Concatenating all OOS windows would require stitching equity
 * curves which adds complexity for marginal benefit at this stage.
 */
export function runWalkForward(
  wfaConfig: WFAConfig,
  simConfig: PortfolioSimConfig,
  tickerSignals: ReadonlyMap<string, readonly DailySignal[]>,
  _regimeScores: readonly { readonly date: string; readonly score: number }[],
): WFAResult {
  // 1. Collect unique sorted dates
  const allDates = collectUniqueDates(tickerSignals);
  const totalDays = allDates.length;

  // 2. Check minimum data requirement
  if (totalDays < wfaConfig.trainDays + wfaConfig.testDays) {
    return buildEmptyWFAResult();
  }

  // 3. Rolling window loop
  const windows: WFAWindowResult[] = [];
  let windowStart = 0;
  let windowIndex = 0;

  while (windowStart + wfaConfig.trainDays + wfaConfig.testDays <= totalDays) {
    const trainStartIdx = windowStart;
    const trainEndIdx = windowStart + wfaConfig.trainDays - 1;
    const testStartIdx = windowStart + wfaConfig.trainDays;
    const testEndIdx = windowStart + wfaConfig.trainDays + wfaConfig.testDays - 1;

    const trainFrom = allDates[trainStartIdx];
    const trainTo = allDates[trainEndIdx];
    const testFrom = allDates[testStartIdx];
    const testTo = allDates[testEndIdx];

    // Slice signals for each window
    const trainSignals = sliceSignalsByDateRange(tickerSignals, trainFrom, trainTo);
    const testSignals = sliceSignalsByDateRange(tickerSignals, testFrom, testTo);

    // Run simulations
    const isResult = simulatePortfolio(simConfig, trainSignals);
    const oosResult = simulatePortfolio(simConfig, testSignals);

    // Compute WFE for this window
    const wfe = computeWFE(isResult.metrics.sharpe, oosResult.metrics.sharpe);

    windows.push({
      windowIndex,
      trainRange: { from: trainFrom, to: trainTo },
      testRange: { from: testFrom, to: testTo },
      inSampleSharpe: isResult.metrics.sharpe,
      outOfSampleSharpe: oosResult.metrics.sharpe,
      wfe,
      outOfSampleTrades: oosResult.metrics.totalTrades,
    });

    windowStart += wfaConfig.stepDays;
    windowIndex++;
  }

  // 4. Aggregate results
  const nonNullWFEs = windows
    .map((w) => w.wfe)
    .filter((wfe): wfe is number => wfe !== null);

  const avgWFE = nonNullWFEs.length > 0
    ? nonNullWFEs.reduce((sum, w) => sum + w, 0) / nonNullWFEs.length
    : null;

  const totalOOSTrades = windows.reduce((sum, w) => sum + w.outOfSampleTrades, 0);

  // Use last window's OOS metrics as aggregate approximation
  const lastWindow = windows[windows.length - 1];
  const lastOOSSignals = sliceSignalsByDateRange(
    tickerSignals,
    lastWindow.testRange.from,
    lastWindow.testRange.to,
  );
  const lastOOSResult = simulatePortfolio(simConfig, lastOOSSignals);

  return {
    windows,
    avgWFE,
    totalOOSTrades,
    aggregateOOSMetrics: lastOOSResult.metrics,
  };
}

// ── Helpers ──────────────────────────────────────────────────────────

function collectUniqueDates(
  tickerSignals: ReadonlyMap<string, readonly DailySignal[]>,
): string[] {
  const dateSet = new Set<string>();
  for (const signals of tickerSignals.values()) {
    for (const s of signals) {
      dateSet.add(s.date);
    }
  }
  return [...dateSet].sort();
}

function buildEmptyWFAResult(): WFAResult {
  return {
    windows: [],
    avgWFE: null,
    totalOOSTrades: 0,
    aggregateOOSMetrics: {
      sharpe: null,
      sortino: null,
      maxDrawdownPct: 0,
      winRate: 0,
      avgRR: 0,
      totalReturn: 0,
      totalTrades: 0,
      patternStats: [],
    },
  };
}
