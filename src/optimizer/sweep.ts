/**
 * Sweep runner for the scoring weight optimizer.
 *
 * Orchestrates WFA across all weight/threshold candidates with signal reweighting.
 * Uses proxy scores (neutral 50) for fundamental and sentiment dimensions because
 * historical data for those is unavailable in backtest replay.
 *
 * Pure orchestrator -- all simulation logic lives in walk-forward.ts and portfolio-simulator.ts.
 */

import type { DailySignal, PortfolioSimConfig, WFAConfig } from '../backtest/types.js';
import { runWalkForward } from '../backtest/walk-forward.js';
import type {
  CandidateResult,
  ScoringWeights,
  SweepResult,
  WeightCandidate,
} from './types.js';
import { analyzeSensitivity, isOverfit } from './sensitivity.js';

// ── Constants ────────────────────────────────────────────────────────

/** Proxy value for fundamental and sentiment scores (neutral midpoint). */
const PROXY_SCORE = 50;

const PROXY_DISCLOSURE =
  'Fundamental and sentiment scores use neutral proxy (50) because historical data ' +
  'is unavailable in backtest replay. The optimizer effectively finds the optimal ' +
  'technical/regime weight balance and GO-threshold. Adjust fundamental/sentiment ' +
  'weights using domain judgment.';

// ── Public API ───────────────────────────────────────────────────────

/**
 * Reweight signals by replacing compositeScore with the weighted formula.
 *
 * Formula: w_tech * technicalScore + w_fund * 50 + w_sent * 50 + w_regime * regimeScore
 *
 * The proxy value 50 (neutral) is used for fundamental and sentiment because
 * historical data for those dimensions is not available in the backtest replay.
 * This means the optimizer effectively finds the optimal tech/regime balance
 * and GO-threshold while fundamental+sentiment act as a constant offset.
 *
 * All other DailySignal fields are preserved immutably.
 */
export function reweightSignals(
  signals: ReadonlyMap<string, readonly DailySignal[]>,
  weights: ScoringWeights,
): ReadonlyMap<string, readonly DailySignal[]> {
  const result = new Map<string, readonly DailySignal[]>();

  for (const [ticker, tickerSignals] of signals) {
    const reweighted = tickerSignals.map((s) => ({
      ...s,
      compositeScore:
        weights.technical * s.technicalScore +
        weights.fundamental * PROXY_SCORE +
        weights.sentiment * PROXY_SCORE +
        weights.regime * s.regimeScore,
    }));
    result.set(ticker, reweighted);
  }

  return result;
}

/**
 * Run a full grid sweep: evaluate every candidate via WFA with reweighted signals.
 *
 * For each candidate:
 * 1. Reweight signals using the candidate's weights
 * 2. Build full PortfolioSimConfig (baseSimConfig + candidate's goThreshold + weights)
 * 3. Call runWalkForward
 * 4. Extract OOS Sharpe and IS Sharpe from the last window
 *
 * Results are sorted by OOS Sharpe descending (nulls last).
 * Calls analyzeSensitivity on the best candidate and checks for overfitting.
 *
 * @param candidates - All weight/threshold combinations to evaluate
 * @param tickerSignals - Pre-computed daily signals (from replayTechnical)
 * @param baseSimConfig - Base simulation config (without goThreshold/scoringWeights)
 * @param wfaConfig - Walk-forward window configuration
 * @param regimeScores - Historical regime scores for WFA
 * @param onProgress - Optional progress callback (completed, total)
 */
export function runSweep(
  candidates: readonly WeightCandidate[],
  tickerSignals: ReadonlyMap<string, readonly DailySignal[]>,
  baseSimConfig: Omit<PortfolioSimConfig, 'goThreshold' | 'scoringWeights'>,
  wfaConfig: WFAConfig,
  regimeScores: readonly { readonly date: string; readonly score: number }[],
  onProgress?: (completed: number, total: number) => void,
): SweepResult {
  const startTime = Date.now();
  const total = candidates.length;
  const results: CandidateResult[] = [];

  for (let i = 0; i < candidates.length; i++) {
    const candidate = candidates[i];

    // Reweight signals with this candidate's weights
    const reweighted = reweightSignals(tickerSignals, candidate.weights);

    // Build full sim config
    const simConfig: PortfolioSimConfig = {
      ...baseSimConfig,
      goThreshold: candidate.goThreshold,
      scoringWeights: candidate.weights,
    };

    // Run WFA
    const wfaResult = runWalkForward(wfaConfig, simConfig, reweighted, regimeScores);

    // Extract metrics from last window (or null if no windows)
    const lastWindow = wfaResult.windows.length > 0
      ? wfaResult.windows[wfaResult.windows.length - 1]
      : null;

    const oosSharpe = lastWindow?.outOfSampleSharpe ?? null;
    const isSharpe = lastWindow?.inSampleSharpe ?? null;

    results.push({
      candidate,
      oosSharpe,
      isSharpe,
      totalOOSTrades: wfaResult.totalOOSTrades,
      avgWFE: wfaResult.avgWFE,
    });

    // Fire progress callback
    if (onProgress) {
      onProgress(i + 1, total);
    }
  }

  // Sort by OOS Sharpe descending, nulls last
  results.sort((a, b) => {
    if (a.oosSharpe === null && b.oosSharpe === null) return 0;
    if (a.oosSharpe === null) return 1;
    if (b.oosSharpe === null) return -1;
    return b.oosSharpe - a.oosSharpe;
  });

  const bestCandidate = results[0];

  // Sensitivity analysis around best
  const sensitivitySurface = analyzeSensitivity(results, bestCandidate, 0.05);

  // Overfit detection
  const overfitWarning = isOverfit(bestCandidate.isSharpe, bestCandidate.oosSharpe);

  const runDurationMs = Date.now() - startTime;

  return {
    candidates: results,
    bestCandidate,
    sensitivitySurface,
    overfitWarning,
    totalCandidates: total,
    runDurationMs,
    proxyDisclosure: PROXY_DISCLOSURE,
  };
}
