/**
 * Portfolio-level simulation engine.
 *
 * Pure function: replays historical signals with position sizing, slippage,
 * and risk limits to produce an equity curve and performance metrics.
 *
 * No I/O, no side effects. All data is passed as arguments.
 */

import type { NAVSnapshot } from '../portfolio/types.js';
import { computePositionSize } from '../decision/scoring.js';
import { sharpeRatio, sortinoRatio, maxDrawdown, computeDailyReturns } from '../analysis/performance.js';
import type {
  DailySignal,
  PatternName,
  PatternMetrics,
  PortfolioSimConfig,
  SimulatedTrade,
  SimulationMetrics,
  SimulationResult,
} from './types.js';

// ── Internal Types ──────────────────────────────────────────────────

interface OpenPosition {
  readonly ticker: string;
  readonly shares: number;
  readonly entryPrice: number;
  readonly rawEntryPrice: number;
  readonly entryDate: string;
  readonly stopLoss: number;
  readonly entryScore: number;
  /** Pattern is null until Phase 11 extends DailySignal with pattern data. */
  readonly pattern: PatternName | null;
}

// ── Constants ───────────────────────────────────────────────────────

/** Default stop-loss distance: 7% below close. Simplified mechanical rule for simulation. */
const STOP_LOSS_PCT = 0.07;

/** Risk-free rate for Sharpe/Sortino (ECB 3-month, approximate). */
const ANNUAL_RISK_FREE_RATE = 0.03;

// ── Public API ──────────────────────────────────────────────────────

/**
 * Run a portfolio-level simulation on historical signals.
 *
 * @param config - Simulation configuration (cash, slippage, risk limits, thresholds)
 * @param tickerSignals - Map of ticker -> sorted daily signals (date ascending)
 * @returns SimulationResult with equity curve, trades, and metrics
 */
export function simulatePortfolio(
  config: PortfolioSimConfig,
  tickerSignals: ReadonlyMap<string, readonly DailySignal[]>,
): SimulationResult {
  // Handle empty input
  if (tickerSignals.size === 0) {
    return buildEmptyResult(config);
  }

  // 1. Build sorted list of unique trading dates across all tickers
  const allDates = collectUniqueDates(tickerSignals);
  if (allDates.length === 0) {
    return buildEmptyResult(config);
  }

  // 2. Build lookup: ticker -> date -> signal for O(1) access
  const signalLookup = buildSignalLookup(tickerSignals);

  // 3. Simulate day by day
  let cash = config.startingCash;
  const positions = new Map<string, OpenPosition>();
  const trades: SimulatedTrade[] = [];
  const equityCurve: NAVSnapshot[] = [];

  for (const date of allDates) {
    // Compute current NAV before any actions
    const positionValue = computePositionValue(positions, signalLookup, date);
    const nav = cash + positionValue;

    // --- CHECK EXITS first (to free cash before entries) ---
    const exitResult = processExits(config, positions, signalLookup, date, cash);
    cash = exitResult.cash;
    trades.push(...exitResult.trades);

    // --- CHECK ENTRIES (only if room for more positions) ---
    const entryResult = processEntries(config, positions, signalLookup, date, cash, nav);
    cash = entryResult.cash;
    trades.push(...entryResult.trades);

    // --- Record NAVSnapshot ---
    const invested = computePositionValue(positions, signalLookup, date);
    equityCurve.push({
      date,
      nav: cash + invested,
      cash,
      invested,
    });
  }

  // 4. Force-close remaining positions at last available prices
  const lastDate = allDates[allDates.length - 1];
  const forceCloseResult = forceClosePositions(config, positions, signalLookup, lastDate, cash);
  cash = forceCloseResult.cash;
  trades.push(...forceCloseResult.trades);

  // Update last equity curve entry if force-closes happened
  if (forceCloseResult.trades.length > 0 && equityCurve.length > 0) {
    const lastSnap = equityCurve[equityCurve.length - 1];
    equityCurve[equityCurve.length - 1] = {
      ...lastSnap,
      nav: cash,
      cash,
      invested: 0,
    };
  }

  // 5. Compute metrics
  const metrics = computeMetrics(equityCurve, trades, config.startingCash);

  return {
    equityCurve,
    trades,
    metrics,
    config,
    dateRange: { from: allDates[0], to: allDates[allDates.length - 1] },
  };
}

// ── Helpers ─────────────────────────────────────────────────────────

function buildEmptyResult(config: PortfolioSimConfig): SimulationResult {
  return {
    equityCurve: [],
    trades: [],
    metrics: {
      sharpe: null,
      sortino: null,
      maxDrawdownPct: 0,
      winRate: 0,
      avgRR: 0,
      totalReturn: 0,
      totalTrades: 0,
      patternStats: [],
    },
    config,
    dateRange: { from: '', to: '' },
  };
}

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

type SignalLookup = Map<string, Map<string, DailySignal>>;

function buildSignalLookup(
  tickerSignals: ReadonlyMap<string, readonly DailySignal[]>,
): SignalLookup {
  const lookup: SignalLookup = new Map();
  for (const [ticker, signals] of tickerSignals) {
    const dateMap = new Map<string, DailySignal>();
    for (const s of signals) {
      dateMap.set(s.date, s);
    }
    lookup.set(ticker, dateMap);
  }
  return lookup;
}

function getSignalClose(
  lookup: SignalLookup,
  ticker: string,
  date: string,
): number | null {
  const dateMap = lookup.get(ticker);
  if (!dateMap) return null;
  const signal = dateMap.get(date);
  return signal ? signal.close : null;
}

function getSignal(
  lookup: SignalLookup,
  ticker: string,
  date: string,
): DailySignal | null {
  const dateMap = lookup.get(ticker);
  if (!dateMap) return null;
  return dateMap.get(date) ?? null;
}

function computePositionValue(
  positions: Map<string, OpenPosition>,
  lookup: SignalLookup,
  date: string,
): number {
  let total = 0;
  for (const [ticker, pos] of positions) {
    const close = getSignalClose(lookup, ticker, date);
    if (close !== null) {
      total += pos.shares * close;
    } else {
      // Use entry price if no signal for this date
      total += pos.shares * pos.rawEntryPrice;
    }
  }
  return total;
}

function computeHoldingDays(entryDate: string, currentDate: string): number {
  const entry = new Date(entryDate);
  const current = new Date(currentDate);
  const diffMs = current.getTime() - entry.getTime();
  return Math.round(diffMs / (1000 * 60 * 60 * 24));
}

// ── Exit Processing ─────────────────────────────────────────────────

function processExits(
  config: PortfolioSimConfig,
  positions: Map<string, OpenPosition>,
  lookup: SignalLookup,
  date: string,
  cash: number,
): { cash: number; trades: SimulatedTrade[] } {
  const exitTrades: SimulatedTrade[] = [];
  const toRemove: string[] = [];

  for (const [ticker, pos] of positions) {
    const close = getSignalClose(lookup, ticker, date);
    if (close === null) continue;

    const signal = getSignal(lookup, ticker, date);
    const compositeScore = signal?.compositeScore ?? 0;
    const holdingDays = computeHoldingDays(pos.entryDate, date);

    let exitReason: SimulatedTrade['exitReason'] | null = null;

    // Priority 1: Stop-loss
    if (close <= pos.stopLoss) {
      exitReason = 'stop-loss';
    }
    // Priority 2: Score exit
    else if (compositeScore < config.exitThreshold) {
      exitReason = 'score-exit';
    }
    // Priority 3: Time exit
    else if (holdingDays >= config.maxHoldingDays) {
      exitReason = 'time-exit';
    }

    if (exitReason !== null) {
      const sellPrice = close * (1 - config.slippagePct);
      const pnlPerShare = sellPrice - pos.entryPrice;
      const totalPnl = pnlPerShare * pos.shares;
      const riskPerShare = pos.entryPrice - pos.stopLoss;
      const rMultiple = riskPerShare > 0 ? pnlPerShare / riskPerShare : 0;

      exitTrades.push({
        date,
        ticker,
        side: 'SELL',
        shares: pos.shares,
        price: sellPrice,
        rawPrice: close,
        pattern: pos.pattern,
        compositeScore,
        pnl: totalPnl,
        rMultiple,
        holdingDays,
        exitReason,
      });

      cash += pos.shares * sellPrice;
      toRemove.push(ticker);
    }
  }

  for (const ticker of toRemove) {
    positions.delete(ticker);
  }

  return { cash, trades: exitTrades };
}

// ── Entry Processing ────────────────────────────────────────────────

function processEntries(
  config: PortfolioSimConfig,
  positions: Map<string, OpenPosition>,
  lookup: SignalLookup,
  date: string,
  cash: number,
  nav: number,
): { cash: number; trades: SimulatedTrade[] } {
  const entryTrades: SimulatedTrade[] = [];

  if (positions.size >= config.maxPositions) {
    return { cash, trades: entryTrades };
  }

  // Check all tickers for entry signals
  for (const [ticker, dateMap] of lookup) {
    if (positions.size >= config.maxPositions) break;
    if (positions.has(ticker)) continue;

    const signal = dateMap.get(date);
    if (!signal) continue;
    if (signal.compositeScore < config.goThreshold) continue;

    const buyPrice = signal.close * (1 + config.slippagePct);
    const stopLoss = signal.close * (1 - STOP_LOSS_PCT);

    const shares = computePositionSize(
      nav,
      config.maxRiskPerTradePct,
      buyPrice,
      stopLoss,
      config.maxPositionPct,
    );

    if (shares <= 0) continue;
    if (buyPrice * shares > cash) continue;

    // Record BUY trade
    entryTrades.push({
      date,
      ticker,
      side: 'BUY',
      shares,
      price: buyPrice,
      rawPrice: signal.close,
      pattern: signal.pattern ?? null,
      compositeScore: signal.compositeScore,
    });

    // Update state
    cash -= shares * buyPrice;
    positions.set(ticker, {
      ticker,
      shares,
      entryPrice: buyPrice,
      rawEntryPrice: signal.close,
      entryDate: date,
      stopLoss,
      entryScore: signal.compositeScore,
      pattern: signal.pattern ?? null,
    });
  }

  return { cash, trades: entryTrades };
}

// ── Force-Close ─────────────────────────────────────────────────────

function forceClosePositions(
  config: PortfolioSimConfig,
  positions: Map<string, OpenPosition>,
  lookup: SignalLookup,
  lastDate: string,
  cash: number,
): { cash: number; trades: SimulatedTrade[] } {
  const closeTrades: SimulatedTrade[] = [];

  for (const [ticker, pos] of positions) {
    const close = getSignalClose(lookup, ticker, lastDate);
    if (close === null) continue;

    const sellPrice = close * (1 - config.slippagePct);
    const pnlPerShare = sellPrice - pos.entryPrice;
    const totalPnl = pnlPerShare * pos.shares;
    const riskPerShare = pos.entryPrice - pos.stopLoss;
    const rMultiple = riskPerShare > 0 ? pnlPerShare / riskPerShare : 0;
    const holdingDays = computeHoldingDays(pos.entryDate, lastDate);

    closeTrades.push({
      date: lastDate,
      ticker,
      side: 'SELL',
      shares: pos.shares,
      price: sellPrice,
      rawPrice: close,
      pattern: pos.pattern,
      compositeScore: 0,
      pnl: totalPnl,
      rMultiple,
      holdingDays,
      exitReason: 'signal', // end-of-data force close
    });

    cash += pos.shares * sellPrice;
  }

  positions.clear();
  return { cash, trades: closeTrades };
}

// ── Metrics Computation ─────────────────────────────────────────────

function computeMetrics(
  equityCurve: readonly NAVSnapshot[],
  trades: readonly SimulatedTrade[],
  startingCash: number,
): SimulationMetrics {
  // Filter to SELL trades only (completed round trips)
  const sellTrades = trades.filter((t) => t.side === 'SELL');
  const totalTrades = sellTrades.length;

  if (totalTrades === 0 && equityCurve.length === 0) {
    return {
      sharpe: null,
      sortino: null,
      maxDrawdownPct: 0,
      winRate: 0,
      avgRR: 0,
      totalReturn: 0,
      totalTrades: 0,
      patternStats: [],
    };
  }

  // Sharpe and Sortino from daily NAV returns
  const dailyReturns = computeDailyReturns(equityCurve);
  const sharpeResult = sharpeRatio(dailyReturns, ANNUAL_RISK_FREE_RATE);
  const sortinoResult = sortinoRatio(dailyReturns, ANNUAL_RISK_FREE_RATE);

  // Max drawdown
  const ddResult = maxDrawdown(equityCurve);

  // Win rate and avg R-multiple
  const wins = sellTrades.filter((t) => (t.pnl ?? 0) >= 0);
  const winRate = totalTrades > 0 ? wins.length / totalTrades : 0;

  const rMultiples = sellTrades
    .map((t) => t.rMultiple)
    .filter((r): r is number => r !== undefined);
  const avgRR = rMultiples.length > 0
    ? rMultiples.reduce((sum, r) => sum + r, 0) / rMultiples.length
    : 0;

  // Total return
  const finalNAV = equityCurve.length > 0
    ? equityCurve[equityCurve.length - 1].nav
    : startingCash;
  const totalReturn = (finalNAV - startingCash) / startingCash;

  // Per-pattern stats (all trades have pattern=null until Phase 11)
  const patternStats = computePatternStats(sellTrades);

  return {
    sharpe: sharpeResult.value,
    sortino: sortinoResult.value,
    maxDrawdownPct: ddResult.maxDrawdownPct,
    winRate,
    avgRR,
    totalReturn,
    totalTrades,
    patternStats,
  };
}

/**
 * Aggregate metrics by pattern name.
 * Currently returns empty array since all patterns are null (Phase 11 will extend).
 */
function computePatternStats(
  sellTrades: readonly SimulatedTrade[],
): readonly PatternMetrics[] {
  const byPattern = new Map<PatternName, SimulatedTrade[]>();

  for (const trade of sellTrades) {
    if (trade.pattern === null) continue;
    const existing = byPattern.get(trade.pattern) ?? [];
    byPattern.set(trade.pattern, [...existing, trade]);
  }

  const stats: PatternMetrics[] = [];
  for (const [pattern, patternTrades] of byPattern) {
    const wins = patternTrades.filter((t) => (t.pnl ?? 0) >= 0);
    const rMultiples = patternTrades
      .map((t) => t.rMultiple)
      .filter((r): r is number => r !== undefined);
    const holdingDaysList = patternTrades
      .map((t) => t.holdingDays)
      .filter((d): d is number => d !== undefined);

    stats.push({
      pattern,
      trades: patternTrades.length,
      winRate: patternTrades.length > 0 ? wins.length / patternTrades.length : 0,
      avgRR: rMultiples.length > 0
        ? rMultiples.reduce((s, r) => s + r, 0) / rMultiples.length
        : 0,
      avgHoldingDays: holdingDaysList.length > 0
        ? holdingDaysList.reduce((s, d) => s + d, 0) / holdingDaysList.length
        : 0,
    });
  }

  return stats;
}
