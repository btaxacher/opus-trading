/**
 * Weight grid and candidate generation for the scoring weight optimizer.
 *
 * Pure functions: no side effects, no I/O.
 * Uses integer arithmetic internally to avoid IEEE 754 floating point drift.
 */

import type { ScoringWeights, WeightCandidate, OptimizerConfig } from './types.js';

/**
 * Generate all valid weight combinations that sum to 1.0.
 *
 * Uses stars-and-bars combinatorics: 4 weights (fundamental, technical,
 * sentiment, regime) each in [0, 1] at the given step size.
 * Integer arithmetic avoids floating point sum != 1.0.
 *
 * @param step - Weight step size (e.g. 0.05 for 5% increments)
 * @returns Array of ScoringWeights, each summing to exactly 1.0
 */
export function generateWeightGrid(step: number): readonly ScoringWeights[] {
  const n = Math.round(1 / step);
  const results: ScoringWeights[] = [];

  // Triple nested loop for first 3 weights; 4th derived as remainder
  for (let f = 0; f <= n; f++) {
    for (let t = 0; t <= n - f; t++) {
      for (let s = 0; s <= n - f - t; s++) {
        const r = n - f - t - s;
        results.push({
          fundamental: f / n,
          technical: t / n,
          sentiment: s / n,
          regime: r / n,
        });
      }
    }
  }

  return results;
}

/**
 * Generate all candidates: cross-product of weight grid with GO-threshold range.
 *
 * @param config - Optimizer configuration with weight step and threshold range
 * @returns Array of WeightCandidate (weights + goThreshold pairs)
 */
export function generateCandidates(config: OptimizerConfig): readonly WeightCandidate[] {
  const grid = generateWeightGrid(config.weightStep);
  const { min, max, step } = config.goThresholdRange;

  const thresholds: number[] = [];
  for (let t = min; t <= max; t += step) {
    thresholds.push(t);
  }

  const candidates: WeightCandidate[] = [];
  for (const weights of grid) {
    for (const goThreshold of thresholds) {
      candidates.push({ weights, goThreshold });
    }
  }

  return candidates;
}
