import { describe, it, expect } from 'vitest';
import { analyzeSensitivity, isOverfit } from '../../src/optimizer/sensitivity.js';
import type { CandidateResult, WeightCandidate } from '../../src/optimizer/types.js';

function makeCandidate(
  f: number,
  t: number,
  s: number,
  r: number,
  goThreshold: number,
): WeightCandidate {
  return {
    weights: { fundamental: f, technical: t, sentiment: s, regime: r },
    goThreshold,
  };
}

function makeResult(
  f: number,
  t: number,
  s: number,
  r: number,
  goThreshold: number,
  oosSharpe: number | null,
  isSharpe: number | null,
  totalOOSTrades = 10,
  avgWFE: number | null = 0.5,
): CandidateResult {
  return {
    candidate: makeCandidate(f, t, s, r, goThreshold),
    oosSharpe,
    isSharpe,
    totalOOSTrades,
    avgWFE,
  };
}

describe('analyzeSensitivity', () => {
  // Best candidate: f=0.30, t=0.35, s=0.10, r=0.25, goThreshold=65
  const best = makeResult(0.30, 0.35, 0.10, 0.25, 65, 1.2, 1.5);

  // Neighbors: +/-0.05 on each of the 4 weight dimensions
  // For fundamental +0.05: f=0.35, adjust regime to 0.20
  // For fundamental -0.05: f=0.25, adjust regime to 0.30
  const results: readonly CandidateResult[] = [
    best,
    // fundamental neighbors (adjust regime as remainder)
    makeResult(0.35, 0.35, 0.10, 0.20, 65, 1.1, 1.4),
    makeResult(0.25, 0.35, 0.10, 0.30, 65, 1.0, 1.3),
    // technical neighbors (adjust regime as remainder)
    makeResult(0.30, 0.40, 0.10, 0.20, 65, 0.9, 1.2),
    makeResult(0.30, 0.30, 0.10, 0.30, 65, 1.3, 1.6),
    // sentiment neighbors (adjust regime as remainder)
    makeResult(0.30, 0.35, 0.15, 0.20, 65, 0.8, 1.1),
    makeResult(0.30, 0.35, 0.05, 0.30, 65, 1.1, 1.5),
    // regime neighbors (adjust fundamental as remainder)
    makeResult(0.25, 0.35, 0.10, 0.30, 65, 1.0, 1.3), // same as fund -0.05
    makeResult(0.35, 0.35, 0.10, 0.20, 65, 1.1, 1.4), // same as fund +0.05
    // Some unrelated results
    makeResult(0.50, 0.20, 0.10, 0.20, 65, 0.5, 0.8),
    makeResult(0.30, 0.35, 0.10, 0.25, 60, 1.1, 1.4), // different goThreshold
  ];

  it('includes the best candidate with isNeighborOfBest=false', () => {
    const surface = analyzeSensitivity(results, best, 0.05);
    const bestPoint = surface.find(
      (p) =>
        p.weights.fundamental === 0.30 &&
        p.weights.technical === 0.35 &&
        p.goThreshold === 65 &&
        !p.isNeighborOfBest,
    );
    expect(bestPoint).toBeDefined();
    expect(bestPoint!.oosSharpe).toBe(1.2);
  });

  it('finds neighbor points with isNeighborOfBest=true', () => {
    const surface = analyzeSensitivity(results, best, 0.05);
    const neighbors = surface.filter((p) => p.isNeighborOfBest);
    // Should find at least some neighbors
    expect(neighbors.length).toBeGreaterThan(0);
  });

  it('neighbors all sum to 1.0', () => {
    const surface = analyzeSensitivity(results, best, 0.05);
    for (const p of surface) {
      const sum =
        p.weights.fundamental +
        p.weights.technical +
        p.weights.sentiment +
        p.weights.regime;
      expect(Math.abs(sum - 1.0)).toBeLessThan(1e-10);
    }
  });

  it('only includes points that exist in the results array', () => {
    const surface = analyzeSensitivity(results, best, 0.05);
    // All points should map to an actual result
    for (const p of surface) {
      expect(p.oosSharpe).not.toBeUndefined();
    }
  });
});

describe('isOverfit', () => {
  it('returns true when isSharpe > 2 * oosSharpe', () => {
    expect(isOverfit(3.0, 1.0)).toBe(true);
    expect(isOverfit(2.5, 1.0)).toBe(true);
  });

  it('returns false when isSharpe <= 2 * oosSharpe', () => {
    expect(isOverfit(2.0, 1.0)).toBe(false);
    expect(isOverfit(1.5, 1.0)).toBe(false);
    expect(isOverfit(1.0, 1.0)).toBe(false);
  });

  it('returns false when isSharpe is null', () => {
    expect(isOverfit(null, 1.0)).toBe(false);
  });

  it('returns false when oosSharpe is null', () => {
    expect(isOverfit(2.0, null)).toBe(false);
  });

  it('returns false when both are null', () => {
    expect(isOverfit(null, null)).toBe(false);
  });

  it('handles zero oosSharpe (positive isSharpe is overfit)', () => {
    expect(isOverfit(1.0, 0)).toBe(true);
  });

  it('handles negative values correctly', () => {
    // IS = -1, OOS = -2: IS > 2*OOS => -1 > -4 => true
    expect(isOverfit(-1.0, -2.0)).toBe(true);
    // IS = -3, OOS = -1: IS > 2*OOS => -3 > -2 => false
    expect(isOverfit(-3.0, -1.0)).toBe(false);
  });
});
