/**
 * Backtest report statistics and formatting.
 *
 * Pure functions: no side effects, no state writes.
 * Computes score band statistics from daily signals and formats
 * human-readable reports with mandatory bias warnings.
 */

import type { DailySignal, PatternName, ScoreBand, BacktestResult, SimulationResult, WFAResult } from './types.js';
import { BIAS_WARNING } from './types.js';

// ── Pattern Calibration Types ────────────────────────────────────────

/** Result of per-pattern WFA calibration run. */
export interface PatternCalibrationResult {
  readonly pattern: PatternName;
  readonly signalCount: number;
  readonly insufficientData: boolean;
  readonly wfaResult: WFAResult;
}

// ── Band Definitions ─────────────────────────────────────────────────

interface BandDef {
  readonly label: string;
  readonly min: number;
  readonly max: number;
}

const BAND_DEFS: readonly BandDef[] = [
  { label: '0-20', min: 0, max: 20 },
  { label: '20-40', min: 20, max: 40 },
  { label: '40-60', min: 40, max: 60 },
  { label: '60-80', min: 60, max: 80 },
  { label: '80-100', min: 80, max: 100 },
];

const HORIZONS = [5, 10, 20] as const;

// ── Helpers ──────────────────────────────────────────────────────────

function signalInBand(score: number, band: BandDef): boolean {
  if (band.max === 100) {
    return score >= band.min && score <= band.max;
  }
  return score >= band.min && score < band.max;
}

function computeForwardReturn(
  signals: readonly DailySignal[],
  index: number,
  horizon: number,
): number | null {
  const futureIndex = index + horizon;
  if (futureIndex >= signals.length) return null;
  const entry = signals[index].close;
  const exit = signals[futureIndex].close;
  if (entry === 0) return null;
  return (exit - entry) / entry;
}

function computeMaxDrawdown20d(
  signals: readonly DailySignal[],
  bandIndices: readonly number[],
): number {
  let worstDrawdown = 0;

  for (const idx of bandIndices) {
    let peak = signals[idx].close;
    const windowEnd = Math.min(idx + 20, signals.length - 1);

    for (let j = idx; j <= windowEnd; j++) {
      const price = signals[j].close;
      if (price > peak) {
        peak = price;
      }
      const drawdown = peak > 0 ? (peak - price) / peak : 0;
      if (drawdown > worstDrawdown) {
        worstDrawdown = drawdown;
      }
    }
  }

  return worstDrawdown;
}

// ── Public API ───────────────────────────────────────────────────────

/**
 * Group signals into 5 score bands and compute statistics per band.
 *
 * Bands: 0-20, 20-40, 40-60, 60-80, 80-100 (80-100 uses <= for upper bound).
 * Forward returns computed at 5d, 10d, 20d horizons.
 * Signals near the end without enough forward data are excluded from that horizon.
 * Always returns exactly 5 bands, even if empty.
 */
export function computeScoreBands(
  signals: readonly DailySignal[],
): readonly ScoreBand[] {
  return BAND_DEFS.map((bandDef) => {
    // Collect indices of signals in this band
    const indices: number[] = [];
    for (let i = 0; i < signals.length; i++) {
      if (signalInBand(signals[i].compositeScore, bandDef)) {
        indices.push(i);
      }
    }

    const count = indices.length;

    // Compute forward returns per horizon
    const horizonStats = HORIZONS.map((horizon) => {
      const returns: number[] = [];
      for (const idx of indices) {
        const ret = computeForwardReturn(signals, idx, horizon);
        if (ret !== null) {
          returns.push(ret);
        }
      }

      if (returns.length === 0) {
        return { hitRate: 0, avgReturn: 0 };
      }

      const hits = returns.filter((r) => r > 0).length;
      const hitRate = hits / returns.length;
      const avgReturn = returns.reduce((sum, r) => sum + r, 0) / returns.length;

      return { hitRate, avgReturn };
    });

    const maxDrawdown = computeMaxDrawdown20d(signals, indices);

    return {
      band: bandDef.label,
      count,
      hitRate5d: horizonStats[0].hitRate,
      hitRate10d: horizonStats[1].hitRate,
      hitRate20d: horizonStats[2].hitRate,
      avgReturn5d: horizonStats[0].avgReturn,
      avgReturn10d: horizonStats[1].avgReturn,
      avgReturn20d: horizonStats[2].avgReturn,
      maxDrawdown,
    };
  });
}

/**
 * Format a BacktestResult into a human-readable multi-line report.
 *
 * Includes header, date range, total days, score band table,
 * and MANDATORY bias warning (non-negotiable, appended always).
 */
export function formatBacktestReport(result: BacktestResult): string {
  const lines: string[] = [];

  // Header
  lines.push(`=== BACKTEST REPORT: ${result.ticker} ===`);
  lines.push('');
  lines.push(`Date Range: ${result.dateRange.from} to ${result.dateRange.to}`);
  lines.push(`Total Trading Days: ${result.totalDays}`);
  lines.push(`Total Signals: ${result.signals.length}`);
  lines.push('');

  // Table header
  const header = [
    'Band'.padEnd(8),
    'Count'.padStart(6),
    'Hit5d'.padStart(7),
    'Hit10d'.padStart(7),
    'Hit20d'.padStart(7),
    'Avg5d'.padStart(8),
    'Avg10d'.padStart(8),
    'Avg20d'.padStart(8),
    'MaxDD'.padStart(8),
  ].join(' ');

  lines.push(header);
  lines.push('-'.repeat(header.length));

  for (const band of result.bands) {
    const row = [
      band.band.padEnd(8),
      String(band.count).padStart(6),
      formatPct(band.hitRate5d).padStart(7),
      formatPct(band.hitRate10d).padStart(7),
      formatPct(band.hitRate20d).padStart(7),
      formatReturn(band.avgReturn5d).padStart(8),
      formatReturn(band.avgReturn10d).padStart(8),
      formatReturn(band.avgReturn20d).padStart(8),
      formatReturn(-band.maxDrawdown).padStart(8),
    ].join(' ');
    lines.push(row);
  }

  lines.push('');

  // Mandatory bias warning (BACK-06) -- ALWAYS appended
  lines.push(BIAS_WARNING);

  return lines.join('\n');
}

// ── Format Helpers ───────────────────────────────────────────────────

function formatPct(value: number): string {
  if (value === 0) return '0.0%';
  return `${(value * 100).toFixed(1)}%`;
}

function formatReturn(value: number): string {
  if (value === 0) return '0.00%';
  return `${(value * 100).toFixed(2)}%`;
}

function formatMetricValue(value: number | null, decimals = 2): string {
  if (value === null) return 'N/A';
  return value.toFixed(decimals);
}

// ── Portfolio Simulation Report ──────────────────────────────────────

/**
 * Format a SimulationResult into a human-readable report.
 *
 * Includes equity curve summary, metrics table, top trades,
 * and MANDATORY bias warning.
 */
export function formatPortfolioSimReport(result: SimulationResult): string {
  const lines: string[] = [];

  lines.push('=== PORTFOLIO SIMULATION REPORT ===');
  lines.push('');
  lines.push(`Date Range: ${result.dateRange.from} to ${result.dateRange.to}`);
  lines.push(`Starting Cash: ${result.config.startingCash.toLocaleString()}`);
  lines.push('');

  // Equity curve summary
  if (result.equityCurve.length > 0) {
    const first = result.equityCurve[0];
    const last = result.equityCurve[result.equityCurve.length - 1];
    lines.push('--- Equity Curve ---');
    lines.push(`Initial NAV:  ${first.nav.toFixed(2)}`);
    lines.push(`Final NAV:    ${last.nav.toFixed(2)}`);
    lines.push(`Trading Days: ${result.equityCurve.length}`);
    lines.push('');
  }

  // Metrics table
  const m = result.metrics;
  lines.push('--- Performance Metrics ---');
  lines.push(`Total Return:   ${formatReturn(m.totalReturn)}`);
  lines.push(`Sharpe Ratio:   ${formatMetricValue(m.sharpe)}`);
  lines.push(`Sortino Ratio:  ${formatMetricValue(m.sortino)}`);
  lines.push(`Max Drawdown:   ${formatReturn(-m.maxDrawdownPct)}`);
  lines.push(`Win Rate:       ${formatPct(m.winRate)}`);
  lines.push(`Avg R-Multiple: ${m.avgRR.toFixed(2)}`);
  lines.push(`Total Trades:   ${m.totalTrades}`);
  lines.push('');

  // Top trades (best and worst 3)
  const sellTrades = result.trades
    .filter((t) => t.side === 'SELL' && t.pnl !== undefined)
    .sort((a, b) => (b.pnl ?? 0) - (a.pnl ?? 0));

  if (sellTrades.length > 0) {
    lines.push('--- Top Trades ---');
    const best = sellTrades.slice(0, 3);
    const worst = sellTrades.slice(-3).reverse();

    lines.push('Best:');
    for (const t of best) {
      lines.push(`  ${t.ticker} ${t.date}: ${(t.pnl ?? 0) >= 0 ? '+' : ''}${(t.pnl ?? 0).toFixed(2)} (R: ${(t.rMultiple ?? 0).toFixed(2)}, ${t.exitReason})`);
    }
    lines.push('Worst:');
    for (const t of worst) {
      lines.push(`  ${t.ticker} ${t.date}: ${(t.pnl ?? 0) >= 0 ? '+' : ''}${(t.pnl ?? 0).toFixed(2)} (R: ${(t.rMultiple ?? 0).toFixed(2)}, ${t.exitReason})`);
    }
    lines.push('');
  }

  // Pattern stats (currently empty until Phase 11)
  if (m.patternStats.length > 0) {
    lines.push('--- Pattern Stats ---');
    for (const p of m.patternStats) {
      lines.push(`  ${p.pattern}: ${p.trades} trades, WR ${formatPct(p.winRate)}, Avg RR ${p.avgRR.toFixed(2)}, Avg Hold ${p.avgHoldingDays.toFixed(0)}d`);
    }
    lines.push('');
  }

  // Mandatory bias warning
  lines.push(BIAS_WARNING);

  return lines.join('\n');
}

// ── Walk-Forward Analysis Report ─────────────────────────────────────

/**
 * Format a WFAResult into a human-readable report.
 *
 * Shows per-window table, summary stats, and WFE interpretation.
 */
export function formatWFAReport(result: WFAResult): string {
  const lines: string[] = [];

  lines.push('=== WALK-FORWARD ANALYSIS REPORT ===');
  lines.push('');

  if (result.windows.length === 0) {
    lines.push('No windows could be computed (insufficient data for train+test window).');
    lines.push('');
    lines.push(BIAS_WARNING);
    return lines.join('\n');
  }

  // Per-window table
  const header = [
    'Win#'.padEnd(5),
    'Train Range'.padEnd(25),
    'Test Range'.padEnd(25),
    'IS Sharpe'.padStart(10),
    'OOS Sharpe'.padStart(11),
    'WFE'.padStart(7),
    'OOS Trades'.padStart(11),
  ].join(' ');

  lines.push(header);
  lines.push('-'.repeat(header.length));

  for (const w of result.windows) {
    const row = [
      String(w.windowIndex).padEnd(5),
      `${w.trainRange.from} - ${w.trainRange.to}`.padEnd(25),
      `${w.testRange.from} - ${w.testRange.to}`.padEnd(25),
      formatMetricValue(w.inSampleSharpe).padStart(10),
      formatMetricValue(w.outOfSampleSharpe).padStart(11),
      formatMetricValue(w.wfe).padStart(7),
      String(w.outOfSampleTrades).padStart(11),
    ].join(' ');
    lines.push(row);
  }

  lines.push('');

  // Summary
  lines.push('--- Summary ---');
  lines.push(`Windows:         ${result.windows.length}`);
  lines.push(`Avg WFE:         ${formatMetricValue(result.avgWFE)}`);
  lines.push(`Total OOS Trades: ${result.totalOOSTrades}`);
  lines.push('');

  // WFE interpretation
  if (result.avgWFE !== null) {
    lines.push('--- WFE Interpretation ---');
    if (result.avgWFE >= 0.5) {
      lines.push(`WFE ${result.avgWFE.toFixed(2)} >= 0.50: ROBUST -- OOS performance retains 50%+ of IS performance.`);
    } else if (result.avgWFE >= 0.3) {
      lines.push(`WFE ${result.avgWFE.toFixed(2)} in [0.30, 0.50): MODERATE -- Some degradation in OOS. Review strategy parameters.`);
    } else {
      lines.push(`WFE ${result.avgWFE.toFixed(2)} < 0.30: POTENTIAL OVERFIT -- Significant OOS degradation. Strategy may be curve-fitted.`);
    }
    lines.push('');
  }

  // Aggregate OOS metrics
  const m = result.aggregateOOSMetrics;
  lines.push('--- Aggregate OOS Metrics (last window) ---');
  lines.push(`Sharpe:       ${formatMetricValue(m.sharpe)}`);
  lines.push(`Sortino:      ${formatMetricValue(m.sortino)}`);
  lines.push(`Max Drawdown: ${formatReturn(-m.maxDrawdownPct)}`);
  lines.push(`Win Rate:     ${formatPct(m.winRate)}`);
  lines.push(`Total Return: ${formatReturn(m.totalReturn)}`);
  lines.push('');

  // Mandatory bias warning
  lines.push(BIAS_WARNING);

  return lines.join('\n');
}

// ── Per-Pattern Calibration ──────────────────────────────────────────

/** Minimum signal count threshold for sufficient data. */
const MIN_SIGNAL_COUNT = 100;

/**
 * Filter signals by pattern: zeroes compositeScore on non-matching days.
 *
 * Does NOT remove any signals (research pitfall #4: removing days breaks
 * date alignment needed by the portfolio simulator for equity curve stitching).
 * Instead, non-matching days get compositeScore=0, which means they will
 * never cross the goThreshold and thus never generate entries.
 */
export function filterSignalsByPattern(
  tickerSignals: ReadonlyMap<string, readonly DailySignal[]>,
  pattern: PatternName,
): ReadonlyMap<string, readonly DailySignal[]> {
  const result = new Map<string, readonly DailySignal[]>();

  for (const [ticker, signals] of tickerSignals) {
    const filtered = signals.map((s): DailySignal =>
      s.pattern === pattern
        ? s
        : { ...s, compositeScore: 0 },
    );
    result.set(ticker, filtered);
  }

  return result;
}

/**
 * Format per-pattern calibration results into a human-readable table.
 *
 * Columns: Pattern | Signals | Win Rate | Avg R:R | Avg WFE | Status
 * Status is "OK" or "INSUFFICIENT DATA (<100 signals)".
 */
export function formatCalibrationReport(
  results: readonly PatternCalibrationResult[],
): string {
  const lines: string[] = [];

  lines.push('=== PATTERN CALIBRATION REPORT ===');
  lines.push('');

  // Table header
  const header = [
    'Pattern'.padEnd(22),
    'Signals'.padStart(8),
    'Win Rate'.padStart(9),
    'Avg R:R'.padStart(8),
    'Avg WFE'.padStart(8),
    'Status'.padStart(28),
  ].join(' ');

  lines.push(header);
  lines.push('-'.repeat(header.length));

  for (const r of results) {
    const m = r.wfaResult.aggregateOOSMetrics;
    const status = r.insufficientData
      ? `INSUFFICIENT DATA (<${MIN_SIGNAL_COUNT} signals)`
      : 'OK';

    const row = [
      r.pattern.padEnd(22),
      String(r.signalCount).padStart(8),
      formatPct(m.winRate).padStart(9),
      m.avgRR.toFixed(2).padStart(8),
      formatMetricValue(r.wfaResult.avgWFE).padStart(8),
      status.padStart(28),
    ].join(' ');

    lines.push(row);
  }

  lines.push('');
  return lines.join('\n');
}
