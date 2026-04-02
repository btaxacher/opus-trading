import { describe, it, expect } from 'vitest';
import { generateWeightGrid, generateCandidates } from '../../src/optimizer/grid.js';
import type { OptimizerConfig, ScoringWeights } from '../../src/optimizer/types.js';

describe('generateWeightGrid', () => {
  it('produces exactly 1771 combinations at step=0.05', () => {
    const grid = generateWeightGrid(0.05);
    expect(grid.length).toBe(1771);
  });

  it('produces exactly 286 combinations at step=0.10', () => {
    const grid = generateWeightGrid(0.10);
    expect(grid.length).toBe(286);
  });

  it('every weight tuple sums to 1.0 within tolerance', () => {
    const grid = generateWeightGrid(0.05);
    for (const w of grid) {
      const sum = w.fundamental + w.technical + w.sentiment + w.regime;
      expect(Math.abs(sum - 1.0)).toBeLessThan(1e-10);
    }
  });

  it('all weights are >= 0', () => {
    const grid = generateWeightGrid(0.05);
    for (const w of grid) {
      expect(w.fundamental).toBeGreaterThanOrEqual(0);
      expect(w.technical).toBeGreaterThanOrEqual(0);
      expect(w.sentiment).toBeGreaterThanOrEqual(0);
      expect(w.regime).toBeGreaterThanOrEqual(0);
    }
  });

  it('uses integer arithmetic to avoid floating point drift', () => {
    // At step=0.05, values should be exact multiples of 0.05
    const grid = generateWeightGrid(0.05);
    for (const w of grid) {
      // Each weight * 20 should be an integer
      expect(Math.round(w.fundamental * 20)).toBeCloseTo(w.fundamental * 20, 10);
      expect(Math.round(w.technical * 20)).toBeCloseTo(w.technical * 20, 10);
      expect(Math.round(w.sentiment * 20)).toBeCloseTo(w.sentiment * 20, 10);
      expect(Math.round(w.regime * 20)).toBeCloseTo(w.regime * 20, 10);
    }
  });

  it('includes boundary cases (0 and 1)', () => {
    const grid = generateWeightGrid(0.05);
    // Should have cases where one weight is 1.0 and rest are 0
    const hasFullWeight = grid.some(
      (w) =>
        w.fundamental === 1.0 ||
        w.technical === 1.0 ||
        w.sentiment === 1.0 ||
        w.regime === 1.0,
    );
    expect(hasFullWeight).toBe(true);
  });

  it('contains no duplicates', () => {
    const grid = generateWeightGrid(0.05);
    const keys = new Set(
      grid.map(
        (w) => `${w.fundamental}-${w.technical}-${w.sentiment}-${w.regime}`,
      ),
    );
    expect(keys.size).toBe(grid.length);
  });
});

describe('generateCandidates', () => {
  it('returns 1771*5 = 8855 candidates with step=0.05 and goThreshold 55-75 step 5', () => {
    const config: OptimizerConfig = {
      weightStep: 0.05,
      goThresholdRange: { min: 55, max: 75, step: 5 },
    };
    const candidates = generateCandidates(config);
    expect(candidates.length).toBe(8855);
  });

  it('each candidate has both weights and goThreshold fields', () => {
    const config: OptimizerConfig = {
      weightStep: 0.10,
      goThresholdRange: { min: 60, max: 70, step: 5 },
    };
    const candidates = generateCandidates(config);
    for (const c of candidates) {
      expect(c.weights).toBeDefined();
      expect(c.weights.fundamental).toBeDefined();
      expect(c.weights.technical).toBeDefined();
      expect(c.weights.sentiment).toBeDefined();
      expect(c.weights.regime).toBeDefined();
      expect(c.goThreshold).toBeDefined();
      expect(typeof c.goThreshold).toBe('number');
    }
  });

  it('GO-threshold values include exactly [55, 60, 65, 70, 75]', () => {
    const config: OptimizerConfig = {
      weightStep: 0.10,
      goThresholdRange: { min: 55, max: 75, step: 5 },
    };
    const candidates = generateCandidates(config);
    const thresholds = new Set(candidates.map((c) => c.goThreshold));
    expect([...thresholds].sort((a, b) => a - b)).toEqual([55, 60, 65, 70, 75]);
  });

  it('produces correct count with different step sizes', () => {
    const config: OptimizerConfig = {
      weightStep: 0.10,
      goThresholdRange: { min: 60, max: 70, step: 10 },
    };
    const candidates = generateCandidates(config);
    // 286 weight combos * 2 thresholds (60, 70) = 572
    expect(candidates.length).toBe(572);
  });
});
