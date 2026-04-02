import { describe, it, expect } from 'vitest';
import { formatOptimizerReport } from '../../src/optimizer/report.js';
import type { SweepResult, CandidateResult, SensitivityPoint } from '../../src/optimizer/types.js';

function makeCandidateResult(
  f: number,
  t: number,
  s: number,
  r: number,
  goThreshold: number,
  oosSharpe: number | null,
  isSharpe: number | null,
  totalOOSTrades = 50,
  avgWFE: number | null = 0.55,
): CandidateResult {
  return {
    candidate: {
      weights: { fundamental: f, technical: t, sentiment: s, regime: r },
      goThreshold,
    },
    oosSharpe,
    isSharpe,
    totalOOSTrades,
    avgWFE,
  };
}

function buildSweepResult(overrides: Partial<SweepResult> = {}): SweepResult {
  const best = makeCandidateResult(0.30, 0.35, 0.10, 0.25, 65, 1.2, 1.5);
  const candidates: CandidateResult[] = [best];
  for (let i = 1; i <= 15; i++) {
    candidates.push(
      makeCandidateResult(
        0.25 + i * 0.01,
        0.35 - i * 0.005,
        0.10,
        1 - (0.25 + i * 0.01) - (0.35 - i * 0.005) - 0.10,
        65,
        1.2 - i * 0.05,
        1.5 - i * 0.03,
        50 - i,
        0.55 - i * 0.01,
      ),
    );
  }

  const sensitivitySurface: SensitivityPoint[] = [
    {
      weights: { fundamental: 0.30, technical: 0.35, sentiment: 0.10, regime: 0.25 },
      goThreshold: 65,
      oosSharpe: 1.2,
      isSharpe: 1.5,
      isNeighborOfBest: false,
    },
    {
      weights: { fundamental: 0.35, technical: 0.35, sentiment: 0.10, regime: 0.20 },
      goThreshold: 65,
      oosSharpe: 1.1,
      isSharpe: 1.4,
      isNeighborOfBest: true,
    },
  ];

  return {
    candidates,
    bestCandidate: best,
    sensitivitySurface,
    overfitWarning: false,
    totalCandidates: 8855,
    runDurationMs: 120000,
    proxyDisclosure:
      'Fundamental and sentiment scores use neutral proxy (50). Optimizer effectively finds optimal tech/regime balance and GO-threshold.',
    ...overrides,
  };
}

describe('formatOptimizerReport', () => {
  it('contains the advisory-only header', () => {
    const report = formatOptimizerReport(buildSweepResult());
    expect(report).toContain('=== SCORING WEIGHT OPTIMIZER REPORT (ADVISORY ONLY) ===');
  });

  it('contains summary section with total candidates and run duration', () => {
    const report = formatOptimizerReport(buildSweepResult());
    expect(report).toContain('8855');
    expect(report).toContain('2m 0s');
  });

  it('contains top 10 candidates table', () => {
    const report = formatOptimizerReport(buildSweepResult());
    expect(report).toContain('Top 10');
    // Best candidate values
    expect(report).toContain('0.30');
    expect(report).toContain('0.35');
  });

  it('contains sensitivity surface section', () => {
    const report = formatOptimizerReport(buildSweepResult());
    expect(report).toContain('Sensitivity');
  });

  it('shows overfit warning when overfitWarning is true', () => {
    const report = formatOptimizerReport(
      buildSweepResult({ overfitWarning: true }),
    );
    expect(report).toContain('WARNING');
    expect(report).toContain('IS Sharpe > 2x OOS Sharpe');
    expect(report).toContain('overfitting');
  });

  it('does not show overfit warning when overfitWarning is false', () => {
    const report = formatOptimizerReport(
      buildSweepResult({ overfitWarning: false }),
    );
    expect(report).not.toContain('WARNING: IS Sharpe > 2x OOS Sharpe');
  });

  it('contains proxy disclosure', () => {
    const report = formatOptimizerReport(buildSweepResult());
    expect(report).toContain('Fundamental and sentiment scores use neutral proxy (50)');
  });

  it('contains advisory-only footer', () => {
    const report = formatOptimizerReport(buildSweepResult());
    expect(report).toContain('advisory only');
    expect(report).toContain('manually update config.json');
  });

  it('does not import fs module', async () => {
    // Read the source file and verify no fs import
    const { readFileSync } = await import('fs');
    const source = readFileSync(
      'src/optimizer/report.ts',
      'utf-8',
    );
    expect(source).not.toContain("from 'fs'");
    expect(source).not.toContain('require("fs")');
    expect(source).not.toContain("require('fs')");
    expect(source).not.toContain('writeFile');
  });

  it('returns a string (not void, not a file write)', () => {
    const report = formatOptimizerReport(buildSweepResult());
    expect(typeof report).toBe('string');
    expect(report.length).toBeGreaterThan(100);
  });

  it('contains methodology disclosure about proxy factors', () => {
    const report = formatOptimizerReport(buildSweepResult());
    expect(report).toContain('proxy');
  });
});
