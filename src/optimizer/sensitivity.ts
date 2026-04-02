/**
 * Sensitivity surface analysis and overfit detection.
 *
 * Pure functions: no side effects, no I/O.
 * Analyzes the neighborhood around the best candidate to assess
 * robustness of the optimal weight configuration.
 */

import type { CandidateResult, ScoringWeights, SensitivityPoint } from './types.js';

/** Floating point tolerance for weight matching. */
const TOLERANCE = 1e-9;

/**
 * Check if two ScoringWeights are equal within tolerance.
 */
function weightsEqual(a: ScoringWeights, b: ScoringWeights): boolean {
  return (
    Math.abs(a.fundamental - b.fundamental) < TOLERANCE &&
    Math.abs(a.technical - b.technical) < TOLERANCE &&
    Math.abs(a.sentiment - b.sentiment) < TOLERANCE &&
    Math.abs(a.regime - b.regime) < TOLERANCE
  );
}

/**
 * Find a CandidateResult in the results array matching the given weights and goThreshold.
 */
function findResult(
  results: readonly CandidateResult[],
  weights: ScoringWeights,
  goThreshold: number,
): CandidateResult | undefined {
  return results.find(
    (r) =>
      weightsEqual(r.candidate.weights, weights) &&
      Math.abs(r.candidate.goThreshold - goThreshold) < TOLERANCE,
  );
}

/** Weight dimension keys for iteration. */
const WEIGHT_KEYS: readonly (keyof ScoringWeights)[] = [
  'fundamental',
  'technical',
  'sentiment',
  'regime',
];

/**
 * Analyze sensitivity surface around the best candidate.
 *
 * For each of the 4 weight dimensions, checks +step and -step neighbors.
 * The 4th weight (or another weight) is adjusted so the tuple still sums to 1.0.
 * Only includes neighbors that actually exist in the results array.
 *
 * @param results - All evaluated candidate results
 * @param best - The best candidate to analyze around
 * @param step - Weight step size used in the grid
 * @returns Sensitivity surface points (best + found neighbors)
 */
export function analyzeSensitivity(
  results: readonly CandidateResult[],
  best: CandidateResult,
  step: number,
): readonly SensitivityPoint[] {
  const surface: SensitivityPoint[] = [];
  const seen = new Set<string>();

  const bestWeights = best.candidate.weights;
  const bestThreshold = best.candidate.goThreshold;

  // Helper to create a unique key for deduplication
  const key = (w: ScoringWeights, gt: number): string =>
    `${w.fundamental.toFixed(6)}-${w.technical.toFixed(6)}-${w.sentiment.toFixed(6)}-${w.regime.toFixed(6)}-${gt}`;

  // Add the best candidate itself
  const bestKey = key(bestWeights, bestThreshold);
  seen.add(bestKey);
  surface.push({
    weights: bestWeights,
    goThreshold: bestThreshold,
    oosSharpe: best.oosSharpe,
    isSharpe: best.isSharpe,
    isNeighborOfBest: false,
  });

  // For each weight dimension, try +step and -step
  for (const dimension of WEIGHT_KEYS) {
    for (const delta of [step, -step]) {
      const newVal = bestWeights[dimension] + delta;

      // Skip if the adjusted weight would be negative or > 1
      if (newVal < -TOLERANCE || newVal > 1.0 + TOLERANCE) continue;

      // Build neighbor weights: adjust this dimension and derive remainder from regime
      // Strategy: adjust the target dimension, keep others the same,
      // compute the 4th dimension as 1.0 - sum(other 3)
      const neighbor: Record<string, number> = {};
      let sumOthers = 0;

      for (const k of WEIGHT_KEYS) {
        if (k === dimension) {
          neighbor[k] = newVal;
        } else if (k !== 'regime' && dimension !== 'regime') {
          // Keep unchanged if not the dimension being varied and not the remainder dim
          neighbor[k] = bestWeights[k];
          sumOthers += bestWeights[k];
        }
      }

      // Determine which dimension absorbs the remainder
      // If we're varying a non-regime dimension, regime absorbs the rest
      // If we're varying regime, fundamental absorbs the rest
      if (dimension !== 'regime') {
        // Set the varied dimension
        sumOthers = 0;
        for (const k of WEIGHT_KEYS) {
          if (k === dimension) {
            neighbor[k] = newVal;
          } else if (k !== 'regime') {
            neighbor[k] = bestWeights[k];
          }
        }
        // Compute sum of non-regime dimensions
        let nonRegimeSum = 0;
        for (const k of WEIGHT_KEYS) {
          if (k !== 'regime') nonRegimeSum += neighbor[k];
        }
        neighbor['regime'] = 1.0 - nonRegimeSum;
      } else {
        // Varying regime: fundamental absorbs the rest
        for (const k of WEIGHT_KEYS) {
          if (k === 'regime') {
            neighbor[k] = newVal;
          } else if (k !== 'fundamental') {
            neighbor[k] = bestWeights[k];
          }
        }
        let nonFundSum = 0;
        for (const k of WEIGHT_KEYS) {
          if (k !== 'fundamental') nonFundSum += neighbor[k];
        }
        neighbor['fundamental'] = 1.0 - nonFundSum;
      }

      const neighborWeights: ScoringWeights = {
        fundamental: neighbor['fundamental'],
        technical: neighbor['technical'],
        sentiment: neighbor['sentiment'],
        regime: neighbor['regime'],
      };

      // Skip if any weight is negative
      if (
        neighborWeights.fundamental < -TOLERANCE ||
        neighborWeights.technical < -TOLERANCE ||
        neighborWeights.sentiment < -TOLERANCE ||
        neighborWeights.regime < -TOLERANCE
      )
        continue;

      const nKey = key(neighborWeights, bestThreshold);
      if (seen.has(nKey)) continue;
      seen.add(nKey);

      // Look up in results
      const match = findResult(results, neighborWeights, bestThreshold);
      if (match) {
        surface.push({
          weights: neighborWeights,
          goThreshold: bestThreshold,
          oosSharpe: match.oosSharpe,
          isSharpe: match.isSharpe,
          isNeighborOfBest: true,
        });
      }
    }
  }

  return surface;
}

/**
 * Detect overfitting: IS Sharpe more than 2x OOS Sharpe.
 *
 * @param isSharpe - In-sample Sharpe ratio
 * @param oosSharpe - Out-of-sample Sharpe ratio
 * @returns true if likely overfit
 */
export function isOverfit(
  isSharpe: number | null,
  oosSharpe: number | null,
): boolean {
  if (isSharpe === null || oosSharpe === null) return false;
  return isSharpe > 2 * oosSharpe;
}
