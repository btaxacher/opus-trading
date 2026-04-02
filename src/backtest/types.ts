/**
 * Backtest type contracts.
 *
 * These types define the shared interfaces for the backtesting engine.
 * Plans 02 (signal replay) and 03 (CLI/reporting) build against these contracts.
 */

/** Configuration for a single-ticker backtest run. */
export interface BacktestConfig {
  readonly ticker: string;
  readonly from?: string;
  readonly to?: string;
}

/** A single day's signal produced by replaying technical + regime scoring. */
export interface DailySignal {
  readonly date: string;
  readonly technicalScore: number;
  readonly regimeScore: number;
  /** Composite = technicalScore * 0.58 + regimeScore * 0.42 */
  readonly compositeScore: number;
  readonly close: number;
  /** Best-confidence pattern detected on this day, or null if none matched. */
  readonly pattern: PatternName | null;
}

/** Aggregated statistics for a score band (e.g. 70-80). */
export interface ScoreBand {
  readonly band: string;
  readonly count: number;
  readonly hitRate5d: number;
  readonly hitRate10d: number;
  readonly hitRate20d: number;
  readonly avgReturn5d: number;
  readonly avgReturn10d: number;
  readonly avgReturn20d: number;
  readonly maxDrawdown: number;
}

/** Complete backtest result for a single ticker. */
export interface BacktestResult {
  readonly ticker: string;
  readonly signals: readonly DailySignal[];
  readonly bands: readonly ScoreBand[];
  readonly totalDays: number;
  readonly dateRange: { readonly from: string; readonly to: string };
}

/**
 * Mandatory disclosure appended to every backtest output.
 *
 * The backtest replays only Technical (58%) + Regime (42%) factors.
 * Live composite scoring uses 4 factors: Tech 35% + Fundamental 30% + Regime 25% + Sentiment 10%.
 * Results are therefore NOT directly comparable.
 */
export const BIAS_WARNING = `
=== METHODOLOGY DISCLOSURE ===
This backtest replays a simplified 2-factor model: Technical 58% + Regime 42%.
Live composite scoring uses 4 factors (Tech 35% + Fundamental 30% + Regime 25% + Sentiment 10%).
Backtest scores are NOT directly comparable to live composite scores.

=== SURVIVORSHIP BIAS WARNING ===
Only tickers in the current universe are tested. Companies that were delisted,
merged, or went bankrupt are excluded. This systematically overstates historical returns.

=== NOT INVESTMENT ADVICE ===
Past performance is not indicative of future results. These backtest results are
for research and model validation purposes only and do not constitute investment advice.
`.trim();

// ── Portfolio Simulation Types (v2.0) ──────────────────────────────

import type { ScoringWeights } from '../decision/types.js';
import type { NAVSnapshot } from '../portfolio/types.js';

/** Pattern names matching existing 5 patterns. */
export type PatternName =
  | 'pullback-to-sma'
  | 'breakout'
  | 'mean-reversion'
  | 'gap-and-go'
  | 'trending-momentum';

/** Configuration for a portfolio-level simulation run. */
export interface PortfolioSimConfig {
  readonly startingCash: number;
  readonly slippagePct: number;
  readonly maxRiskPerTradePct: number;
  readonly maxPositionPct: number;
  readonly goThreshold: number;
  readonly exitThreshold: number;
  readonly maxHoldingDays: number;
  readonly maxPositions: number;
  readonly scoringWeights: ScoringWeights;
}

/** A single simulated trade entry or exit. */
export interface SimulatedTrade {
  readonly date: string;
  readonly ticker: string;
  readonly side: 'BUY' | 'SELL';
  readonly shares: number;
  readonly price: number;
  readonly rawPrice: number;
  readonly pattern: PatternName | null;
  readonly compositeScore: number;
  readonly pnl?: number;
  readonly rMultiple?: number;
  readonly holdingDays?: number;
  readonly exitReason?: 'stop-loss' | 'score-exit' | 'time-exit' | 'signal';
}

/** Per-pattern performance statistics. */
export interface PatternMetrics {
  readonly pattern: PatternName;
  readonly trades: number;
  readonly winRate: number;
  readonly avgRR: number;
  readonly avgHoldingDays: number;
}

/** Aggregate metrics for a simulation run. */
export interface SimulationMetrics {
  readonly sharpe: number | null;
  readonly sortino: number | null;
  readonly maxDrawdownPct: number;
  readonly winRate: number;
  readonly avgRR: number;
  readonly totalReturn: number;
  readonly totalTrades: number;
  readonly patternStats: readonly PatternMetrics[];
}

/** Complete result of a portfolio simulation. */
export interface SimulationResult {
  readonly equityCurve: readonly NAVSnapshot[];
  readonly trades: readonly SimulatedTrade[];
  readonly metrics: SimulationMetrics;
  readonly config: PortfolioSimConfig;
  readonly dateRange: { readonly from: string; readonly to: string };
}

/** Configuration for walk-forward analysis windows. */
export interface WFAConfig {
  readonly trainDays: number;
  readonly testDays: number;
  readonly stepDays: number;
}

/** Result of a single walk-forward analysis window. */
export interface WFAWindowResult {
  readonly windowIndex: number;
  readonly trainRange: { readonly from: string; readonly to: string };
  readonly testRange: { readonly from: string; readonly to: string };
  readonly inSampleSharpe: number | null;
  readonly outOfSampleSharpe: number | null;
  readonly wfe: number | null;
  readonly outOfSampleTrades: number;
}

/** Aggregate walk-forward analysis result across all windows. */
export interface WFAResult {
  readonly windows: readonly WFAWindowResult[];
  readonly avgWFE: number | null;
  readonly totalOOSTrades: number;
  readonly aggregateOOSMetrics: SimulationMetrics;
}
