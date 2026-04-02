/**
 * Type contracts for the scoring weight optimizer module.
 *
 * Pure type definitions with no runtime behavior.
 * Re-exports ScoringWeights from decision/types for convenience.
 */

import type { ScoringWeights } from '../decision/types.js';
export type { ScoringWeights };

// ── Weight Candidate ────────────────────────────────────────────────

/** A single weight + GO-threshold combination to evaluate. */
export interface WeightCandidate {
  readonly weights: ScoringWeights;
  readonly goThreshold: number;
}

// ── Candidate Result ────────────────────────────────────────────────

/** Result of evaluating a single candidate via WFA. */
export interface CandidateResult {
  readonly candidate: WeightCandidate;
  readonly oosSharpe: number | null;
  readonly isSharpe: number | null;
  readonly totalOOSTrades: number;
  readonly avgWFE: number | null;
}

// ── Sensitivity Surface ─────────────────────────────────────────────

/** A point on the sensitivity surface around the best candidate. */
export interface SensitivityPoint {
  readonly weights: ScoringWeights;
  readonly goThreshold: number;
  readonly oosSharpe: number | null;
  readonly isSharpe: number | null;
  readonly isNeighborOfBest: boolean;
}

// ── Sweep Result ────────────────────────────────────────────────────

/** Full result of an optimizer sweep run. */
export interface SweepResult {
  readonly candidates: readonly CandidateResult[];
  readonly bestCandidate: CandidateResult;
  readonly sensitivitySurface: readonly SensitivityPoint[];
  readonly overfitWarning: boolean;
  readonly totalCandidates: number;
  readonly runDurationMs: number;
  readonly proxyDisclosure: string;
}

// ── Optimizer Config ────────────────────────────────────────────────

/** Configuration for the optimizer grid search. */
export interface OptimizerConfig {
  readonly weightStep: number;
  readonly goThresholdRange: {
    readonly min: number;
    readonly max: number;
    readonly step: number;
  };
}
