import type { RegimeName } from '../analysis/regime.js';
import type { CompositeScore, ScoringDecision, ScoringWeights } from './types.js';

// ── Regime Score Mapping ────────────────────────────────────────────

const REGIME_SCORE_MAP: Readonly<Record<RegimeName, number>> = {
  RISK_ON: 90,
  TRANSITION_UP: 70,
  VOLATILE: 50,
  TRANSITION_DOWN: 30,
  RISK_OFF: 15,
} as const;

/**
 * Map a regime name to a 0-100 score.
 * This is distinct from exposureCap — it represents how favorable
 * the market environment is for new entries.
 */
export function regimeToScore(regime: RegimeName): number {
  return REGIME_SCORE_MAP[regime];
}

// ── Sentiment Normalization ─────────────────────────────────────────

/**
 * Convert sentiment from [-100, +100] to [0, 100].
 * Formula: (clamped_raw + 100) / 2
 * Clamps input to [-100, 100] for safety.
 */
export function normalizeSentiment(raw: number): number {
  const clamped = Math.max(-100, Math.min(100, raw));
  return (clamped + 100) / 2;
}

// ── Decision Thresholds (dynamic per regime) ────────────────────────

const REGIME_GO_THRESHOLD: Readonly<Record<RegimeName, number>> = {
  RISK_ON: 60,
  TRANSITION_UP: 62,
  VOLATILE: 65,
  TRANSITION_DOWN: 70,
  RISK_OFF: 75,
} as const;

export function getGoThreshold(regime: RegimeName): number {
  return REGIME_GO_THRESHOLD[regime];
}

/**
 * Get GO threshold with +/-2 hysteresis based on previous decision.
 *
 * - Previous 'go': threshold - 2 (sticky, keep going)
 * - Previous 'hold': threshold + 2 (harder to flip to go)
 * - null or 'exit-review': base threshold (no hysteresis)
 */
export function getGoThresholdWithHysteresis(
  regime: RegimeName,
  previousDecision: ScoringDecision | null,
): number {
  const base = REGIME_GO_THRESHOLD[regime];
  if (previousDecision === 'go') return base - 2;
  if (previousDecision === 'hold') return base + 2;
  return base;
}

function scoreToDecision(
  total: number,
  regime?: RegimeName,
  previousDecision?: ScoringDecision | null,
): ScoringDecision {
  let goThreshold: number;
  if (regime && previousDecision !== undefined && previousDecision !== null) {
    goThreshold = getGoThresholdWithHysteresis(regime, previousDecision);
  } else {
    goThreshold = regime ? REGIME_GO_THRESHOLD[regime] : 65;
  }
  if (total >= goThreshold) return 'go';
  if (total < 40) return 'exit-review';
  return 'hold';
}

// ── Composite Score ─────────────────────────────────────────────────

/**
 * Compute weighted composite score from 4 sub-scores.
 *
 * All inputs should be on 0-100 scale (sentiment already normalized).
 * Weights from config: fundamental=0.30, technical=0.35, sentiment=0.10, regime=0.25.
 */
export function computeCompositeScore(
  technical: number,
  fundamental: number,
  sentiment: number,
  regimeScore: number,
  weights: ScoringWeights,
  regimeName?: RegimeName,
  insiderScore?: number | null,
  previousDecision?: ScoringDecision | null,
): CompositeScore {
  const insiderBonus = insiderScore != null ? Math.min(insiderScore * 0.05, 5) : 0;

  const total =
    weights.technical * technical +
    weights.fundamental * fundamental +
    weights.sentiment * sentiment +
    weights.regime * regimeScore +
    insiderBonus;

  return {
    total,
    components: { technical, fundamental, sentiment, regime: regimeScore },
    weights,
    decision: scoreToDecision(total, regimeName, previousDecision),
    insiderBonus,
  };
}

// ── Position Sizing ─────────────────────────────────────────────────

/**
 * Compute number of shares based on 2% NAV risk budget,
 * capped at maxPositionPct of NAV and available cash budget.
 *
 * Three constraints (tightest wins):
 * 1. Risk-based: floor((NAV * maxRiskPct/100) / abs(entry - stop))
 * 2. Position cap: floor((NAV * maxPositionPct/100) / entryPrice)
 * 3. Cash budget: floor(maxSpend / entryPrice)
 *
 * Returns 0 if risk per share is <= 0 or no budget available.
 * Always returns integer shares (never fractional).
 */
export function computePositionSize(
  nav: number,
  maxRiskPct: number,
  entryPrice: number,
  stopLossPrice: number,
  maxPositionPct?: number,
  maxSpend?: number,
): number {
  const riskPerShare = Math.abs(entryPrice - stopLossPrice);
  if (riskPerShare <= 0) return 0;

  const maxRisk = nav * (maxRiskPct / 100);
  let shares = Math.floor(maxRisk / riskPerShare);

  if (maxPositionPct !== undefined && maxPositionPct > 0 && entryPrice > 0) {
    const maxValue = nav * (maxPositionPct / 100);
    const maxShares = Math.floor(maxValue / entryPrice);
    shares = Math.min(shares, maxShares);
  }

  if (maxSpend !== undefined && maxSpend > 0 && entryPrice > 0) {
    const maxSharesByBudget = Math.floor(maxSpend / entryPrice);
    shares = Math.min(shares, maxSharesByBudget);
  } else if (maxSpend !== undefined && maxSpend <= 0) {
    return 0;
  }

  return Math.max(shares, 0);
}
