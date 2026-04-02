/**
 * Tests for the sweep runner module.
 *
 * Mocks runWalkForward to avoid actual backtest execution.
 * Verifies: reweighting, sorting, null handling, sensitivity integration,
 * overfit detection, progress reporting, proxy disclosure.
 */

import { describe, it, expect, vi, beforeEach } from 'vitest';
import type { DailySignal, WFAConfig, WFAResult, SimulationMetrics } from '../../src/backtest/types.js';
import type { WeightCandidate, CandidateResult, SweepResult } from '../../src/optimizer/types.js';

// Mock runWalkForward before importing sweep
vi.mock('../../src/backtest/walk-forward.js', () => ({
  runWalkForward: vi.fn(),
}));

// Mock sensitivity module
vi.mock('../../src/optimizer/sensitivity.js', () => ({
  analyzeSensitivity: vi.fn(() => []),
  isOverfit: vi.fn(() => false),
}));

import { reweightSignals, runSweep } from '../../src/optimizer/sweep.js';
import { runWalkForward } from '../../src/backtest/walk-forward.js';
import { analyzeSensitivity, isOverfit } from '../../src/optimizer/sensitivity.js';

// ── Helpers ─────────────────────────────────────────────────────────

function makeDailySignal(overrides: Partial<DailySignal> = {}): DailySignal {
  return {
    date: '2024-01-01',
    technicalScore: 70,
    regimeScore: 80,
    compositeScore: 60,
    close: 100,
    pattern: null,
    ...overrides,
  };
}

function makeEmptyMetrics(sharpe: number | null = null): SimulationMetrics {
  return {
    sharpe,
    sortino: null,
    maxDrawdownPct: 0,
    winRate: 0,
    avgRR: 0,
    totalReturn: 0,
    totalTrades: 0,
    patternStats: [],
  };
}

function makeWFAResult(oosSharpe: number | null, isSharpe: number | null, trades: number): WFAResult {
  return {
    windows: [
      {
        windowIndex: 0,
        trainRange: { from: '2023-01-01', to: '2023-06-01' },
        testRange: { from: '2023-06-02', to: '2023-09-01' },
        inSampleSharpe: isSharpe,
        outOfSampleSharpe: oosSharpe,
        wfe: isSharpe && oosSharpe ? oosSharpe / isSharpe : null,
        outOfSampleTrades: trades,
      },
    ],
    avgWFE: isSharpe && oosSharpe && isSharpe > 0 ? oosSharpe / isSharpe : null,
    totalOOSTrades: trades,
    aggregateOOSMetrics: makeEmptyMetrics(oosSharpe),
  };
}

// ── Tests ────────────────────────────────────────────────────────────

describe('reweightSignals', () => {
  it('replaces compositeScore using weight formula with proxy 50 for fund/sent', () => {
    const signals = new Map<string, readonly DailySignal[]>();
    signals.set('AAPL', [
      makeDailySignal({ technicalScore: 80, regimeScore: 60 }),
    ]);

    const weights = { technical: 0.40, fundamental: 0.20, sentiment: 0.10, regime: 0.30 };
    const result = reweightSignals(signals, weights);

    const reweighted = result.get('AAPL')!;
    expect(reweighted).toHaveLength(1);

    // Expected: 0.40*80 + 0.20*50 + 0.10*50 + 0.30*60 = 32 + 10 + 5 + 18 = 65
    expect(reweighted[0].compositeScore).toBeCloseTo(65, 6);
  });

  it('preserves all other DailySignal fields immutably', () => {
    const original = makeDailySignal({
      date: '2024-05-15',
      technicalScore: 90,
      regimeScore: 70,
      compositeScore: 55,
      close: 150.25,
      pattern: 'breakout',
    });
    const signals = new Map<string, readonly DailySignal[]>();
    signals.set('MSFT', [original]);

    const weights = { technical: 0.35, fundamental: 0.30, sentiment: 0.10, regime: 0.25 };
    const result = reweightSignals(signals, weights);

    const reweighted = result.get('MSFT')![0];
    expect(reweighted.date).toBe('2024-05-15');
    expect(reweighted.technicalScore).toBe(90);
    expect(reweighted.regimeScore).toBe(70);
    expect(reweighted.close).toBe(150.25);
    expect(reweighted.pattern).toBe('breakout');
    // compositeScore should be different from original
    expect(reweighted.compositeScore).not.toBe(55);
  });

  it('handles multiple tickers', () => {
    const signals = new Map<string, readonly DailySignal[]>();
    signals.set('AAPL', [makeDailySignal()]);
    signals.set('GOOGL', [makeDailySignal({ technicalScore: 50, regimeScore: 40 })]);

    const weights = { technical: 0.50, fundamental: 0.10, sentiment: 0.10, regime: 0.30 };
    const result = reweightSignals(signals, weights);

    expect(result.size).toBe(2);
    expect(result.has('AAPL')).toBe(true);
    expect(result.has('GOOGL')).toBe(true);
  });

  it('handles empty signals map', () => {
    const signals = new Map<string, readonly DailySignal[]>();
    const weights = { technical: 0.35, fundamental: 0.30, sentiment: 0.10, regime: 0.25 };
    const result = reweightSignals(signals, weights);
    expect(result.size).toBe(0);
  });
});

describe('runSweep', () => {
  const baseSimConfig = {
    startingCash: 45000,
    slippagePct: 0.001,
    maxRiskPerTradePct: 0.02,
    maxPositionPct: 0.15,
    exitThreshold: 40,
    maxHoldingDays: 30,
    maxPositions: 10,
  };

  const wfaConfig: WFAConfig = { trainDays: 504, testDays: 63, stepDays: 63 };

  const regimeScores = [{ date: '2024-01-01', score: 80 }];

  const signals = new Map<string, readonly DailySignal[]>();
  signals.set('AAPL', [makeDailySignal()]);

  const candidates: readonly WeightCandidate[] = [
    { weights: { technical: 0.40, fundamental: 0.20, sentiment: 0.10, regime: 0.30 }, goThreshold: 60 },
    { weights: { technical: 0.35, fundamental: 0.30, sentiment: 0.10, regime: 0.25 }, goThreshold: 65 },
    { weights: { technical: 0.50, fundamental: 0.10, sentiment: 0.10, regime: 0.30 }, goThreshold: 70 },
  ];

  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('sorts results by OOS Sharpe descending', () => {
    const mockRunWFA = vi.mocked(runWalkForward);
    // Return different Sharpe values per call
    mockRunWFA
      .mockReturnValueOnce(makeWFAResult(0.5, 0.8, 10))  // candidate 0
      .mockReturnValueOnce(makeWFAResult(1.2, 1.5, 15))  // candidate 1 (best)
      .mockReturnValueOnce(makeWFAResult(0.8, 1.0, 12));  // candidate 2

    vi.mocked(analyzeSensitivity).mockReturnValue([]);
    vi.mocked(isOverfit).mockReturnValue(false);

    const result = runSweep(candidates, signals, baseSimConfig, wfaConfig, regimeScores);

    expect(result.candidates[0].oosSharpe).toBe(1.2);
    expect(result.candidates[1].oosSharpe).toBe(0.8);
    expect(result.candidates[2].oosSharpe).toBe(0.5);
  });

  it('ranks null OOS Sharpe candidates last', () => {
    const mockRunWFA = vi.mocked(runWalkForward);
    mockRunWFA
      .mockReturnValueOnce(makeWFAResult(null, null, 0))  // candidate 0 (null)
      .mockReturnValueOnce(makeWFAResult(0.5, 0.8, 10))   // candidate 1
      .mockReturnValueOnce(makeWFAResult(null, null, 0));  // candidate 2 (null)

    vi.mocked(analyzeSensitivity).mockReturnValue([]);
    vi.mocked(isOverfit).mockReturnValue(false);

    const result = runSweep(candidates, signals, baseSimConfig, wfaConfig, regimeScores);

    expect(result.candidates[0].oosSharpe).toBe(0.5);
    expect(result.candidates[1].oosSharpe).toBeNull();
    expect(result.candidates[2].oosSharpe).toBeNull();
  });

  it('calls analyzeSensitivity on best candidate', () => {
    const mockRunWFA = vi.mocked(runWalkForward);
    mockRunWFA
      .mockReturnValueOnce(makeWFAResult(0.5, 0.8, 10))
      .mockReturnValueOnce(makeWFAResult(1.2, 1.5, 15))
      .mockReturnValueOnce(makeWFAResult(0.8, 1.0, 12));

    vi.mocked(analyzeSensitivity).mockReturnValue([]);
    vi.mocked(isOverfit).mockReturnValue(false);

    runSweep(candidates, signals, baseSimConfig, wfaConfig, regimeScores);

    expect(analyzeSensitivity).toHaveBeenCalledTimes(1);
    // Best candidate has oosSharpe 1.2 (candidate index 1)
    const callArgs = vi.mocked(analyzeSensitivity).mock.calls[0];
    expect(callArgs[1].oosSharpe).toBe(1.2);
  });

  it('detects overfit via isOverfit check', () => {
    const mockRunWFA = vi.mocked(runWalkForward);
    mockRunWFA
      .mockReturnValueOnce(makeWFAResult(0.5, 2.0, 10))
      .mockReturnValueOnce(makeWFAResult(1.0, 3.0, 15))
      .mockReturnValueOnce(makeWFAResult(0.3, 1.5, 5));

    vi.mocked(analyzeSensitivity).mockReturnValue([]);
    vi.mocked(isOverfit).mockReturnValue(true);

    const result = runSweep(candidates, signals, baseSimConfig, wfaConfig, regimeScores);

    expect(result.overfitWarning).toBe(true);
    expect(isOverfit).toHaveBeenCalledWith(3.0, 1.0); // best candidate's IS/OOS
  });

  it('returns complete SweepResult with proxyDisclosure', () => {
    const mockRunWFA = vi.mocked(runWalkForward);
    mockRunWFA
      .mockReturnValueOnce(makeWFAResult(0.5, 0.8, 10))
      .mockReturnValueOnce(makeWFAResult(1.2, 1.5, 15))
      .mockReturnValueOnce(makeWFAResult(0.8, 1.0, 12));

    vi.mocked(analyzeSensitivity).mockReturnValue([]);
    vi.mocked(isOverfit).mockReturnValue(false);

    const result = runSweep(candidates, signals, baseSimConfig, wfaConfig, regimeScores);

    expect(result.totalCandidates).toBe(3);
    expect(result.bestCandidate.oosSharpe).toBe(1.2);
    expect(result.proxyDisclosure).toContain('proxy');
    expect(result.proxyDisclosure).toContain('50');
    expect(result.runDurationMs).toBeGreaterThanOrEqual(0);
    expect(result.sensitivitySurface).toBeDefined();
  });

  it('fires progress callback for each candidate', () => {
    const mockRunWFA = vi.mocked(runWalkForward);
    mockRunWFA
      .mockReturnValueOnce(makeWFAResult(0.5, 0.8, 10))
      .mockReturnValueOnce(makeWFAResult(1.2, 1.5, 15))
      .mockReturnValueOnce(makeWFAResult(0.8, 1.0, 12));

    vi.mocked(analyzeSensitivity).mockReturnValue([]);
    vi.mocked(isOverfit).mockReturnValue(false);

    const progressCalls: Array<[number, number]> = [];
    const onProgress = (completed: number, total: number) => {
      progressCalls.push([completed, total]);
    };

    runSweep(candidates, signals, baseSimConfig, wfaConfig, regimeScores, onProgress);

    expect(progressCalls).toEqual([
      [1, 3],
      [2, 3],
      [3, 3],
    ]);
  });

  it('handles candidates with zero trades (null Sharpe)', () => {
    const mockRunWFA = vi.mocked(runWalkForward);
    // All candidates produce zero trades
    mockRunWFA
      .mockReturnValueOnce(makeWFAResult(null, null, 0))
      .mockReturnValueOnce(makeWFAResult(null, null, 0))
      .mockReturnValueOnce(makeWFAResult(null, null, 0));

    vi.mocked(analyzeSensitivity).mockReturnValue([]);
    vi.mocked(isOverfit).mockReturnValue(false);

    const result = runSweep(candidates, signals, baseSimConfig, wfaConfig, regimeScores);

    // Should not crash
    expect(result.candidates).toHaveLength(3);
    expect(result.bestCandidate.oosSharpe).toBeNull();
    expect(result.totalCandidates).toBe(3);
  });

  it('extracts IS and OOS Sharpe from last WFA window', () => {
    const mockRunWFA = vi.mocked(runWalkForward);
    const wfaResult: WFAResult = {
      windows: [
        {
          windowIndex: 0,
          trainRange: { from: '2023-01-01', to: '2023-06-01' },
          testRange: { from: '2023-06-02', to: '2023-09-01' },
          inSampleSharpe: 0.9,
          outOfSampleSharpe: 0.6,
          wfe: 0.67,
          outOfSampleTrades: 5,
        },
        {
          windowIndex: 1,
          trainRange: { from: '2023-03-01', to: '2023-09-01' },
          testRange: { from: '2023-09-02', to: '2023-12-01' },
          inSampleSharpe: 1.1,
          outOfSampleSharpe: 0.8,
          wfe: 0.73,
          outOfSampleTrades: 7,
        },
      ],
      avgWFE: 0.70,
      totalOOSTrades: 12,
      aggregateOOSMetrics: makeEmptyMetrics(0.8),
    };

    mockRunWFA
      .mockReturnValueOnce(wfaResult)
      .mockReturnValueOnce(makeWFAResult(0.5, 0.7, 8))
      .mockReturnValueOnce(makeWFAResult(0.3, 0.5, 4));

    vi.mocked(analyzeSensitivity).mockReturnValue([]);
    vi.mocked(isOverfit).mockReturnValue(false);

    const result = runSweep(candidates, signals, baseSimConfig, wfaConfig, regimeScores);

    // Best candidate: the one with wfaResult (OOS Sharpe 0.8 from last window)
    const best = result.candidates[0];
    expect(best.oosSharpe).toBe(0.8);
    expect(best.isSharpe).toBe(1.1); // last window IS Sharpe
    expect(best.totalOOSTrades).toBe(12);
  });
});
