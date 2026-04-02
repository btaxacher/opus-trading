import { describe, it, expect, vi } from 'vitest';
import { computeWFE, runWalkForward, sliceSignalsByDateRange } from '../../src/backtest/walk-forward.js';
import type {
  DailySignal,
  PortfolioSimConfig,
  WFAConfig,
  WFAResult,
} from '../../src/backtest/types.js';
import type { ScoringWeights } from '../../src/decision/types.js';

// ── Test Helpers ──────────────────────────────────────────────────────

const DEFAULT_WEIGHTS: ScoringWeights = {
  technical: 0.35,
  fundamental: 0.30,
  sentiment: 0.10,
  regime: 0.25,
};

function makeSimConfig(overrides: Partial<PortfolioSimConfig> = {}): PortfolioSimConfig {
  return {
    startingCash: 100_000,
    slippagePct: 0.001,
    maxRiskPerTradePct: 2,
    maxPositionPct: 15,
    goThreshold: 65,
    exitThreshold: 40,
    maxHoldingDays: 30,
    maxPositions: 5,
    scoringWeights: DEFAULT_WEIGHTS,
    ...overrides,
  };
}

function makeSignal(date: string, compositeScore: number, close: number): DailySignal {
  return {
    date,
    technicalScore: compositeScore * 0.58,
    regimeScore: compositeScore * 0.42,
    compositeScore,
    close,
    pattern: null,
  };
}

/** Generate N consecutive trading day signals starting from a date string. */
function generateSignals(startDate: string, days: number, score: number, close: number): DailySignal[] {
  const signals: DailySignal[] = [];
  const start = new Date(startDate);
  for (let i = 0; i < days; i++) {
    const d = new Date(start);
    d.setDate(d.getDate() + i);
    const dateStr = d.toISOString().slice(0, 10);
    signals.push(makeSignal(dateStr, score, close));
  }
  return signals;
}

function makeRegimeScores(startDate: string, days: number, score: number): readonly { date: string; score: number }[] {
  const scores: { date: string; score: number }[] = [];
  const start = new Date(startDate);
  for (let i = 0; i < days; i++) {
    const d = new Date(start);
    d.setDate(d.getDate() + i);
    scores.push({ date: d.toISOString().slice(0, 10), score });
  }
  return scores;
}

// ── computeWFE Tests ─────────────────────────────────────────────────

describe('computeWFE', () => {
  it('returns OOS/IS ratio for valid positive values', () => {
    expect(computeWFE(1.0, 0.6)).toBeCloseTo(0.6);
  });

  it('returns null when isSharpe is null', () => {
    expect(computeWFE(null, 0.5)).toBeNull();
  });

  it('returns null when oosSharpe is null', () => {
    expect(computeWFE(1.0, null)).toBeNull();
  });

  it('returns null when isSharpe is zero (division by zero guard)', () => {
    expect(computeWFE(0, 0.5)).toBeNull();
  });

  it('returns null when isSharpe is negative (meaningless ratio)', () => {
    expect(computeWFE(-0.5, 0.3)).toBeNull();
  });

  it('handles both null', () => {
    expect(computeWFE(null, null)).toBeNull();
  });

  it('returns correct ratio for fractional values', () => {
    expect(computeWFE(2.0, 1.5)).toBeCloseTo(0.75);
  });
});

// ── sliceSignalsByDateRange Tests ────────────────────────────────────

describe('sliceSignalsByDateRange', () => {
  it('filters signals within date range', () => {
    const signals = new Map<string, readonly DailySignal[]>([
      ['AAPL', generateSignals('2024-01-01', 30, 70, 150)],
      ['MSFT', generateSignals('2024-01-01', 30, 65, 300)],
    ]);

    const sliced = sliceSignalsByDateRange(signals, '2024-01-10', '2024-01-20');

    for (const [, tickerSignals] of sliced) {
      for (const s of tickerSignals) {
        expect(s.date >= '2024-01-10').toBe(true);
        expect(s.date <= '2024-01-20').toBe(true);
      }
    }
  });

  it('returns empty arrays for tickers with no signals in range', () => {
    const signals = new Map<string, readonly DailySignal[]>([
      ['AAPL', generateSignals('2024-01-01', 5, 70, 150)],
    ]);

    const sliced = sliceSignalsByDateRange(signals, '2024-06-01', '2024-06-30');
    const aaplSignals = sliced.get('AAPL');
    expect(aaplSignals).toBeDefined();
    expect(aaplSignals!.length).toBe(0);
  });
});

// ── runWalkForward Tests ─────────────────────────────────────────────

describe('runWalkForward', () => {
  // Use small window sizes for fast unit tests
  const wfaConfig: WFAConfig = { trainDays: 10, testDays: 5, stepDays: 5 };

  it('returns empty result when insufficient data', () => {
    // 10 days < trainDays(10) + testDays(5) = 15
    const signals = new Map<string, readonly DailySignal[]>([
      ['AAPL', generateSignals('2024-01-01', 10, 70, 150)],
    ]);
    const regimeScores = makeRegimeScores('2024-01-01', 10, 90);

    const result = runWalkForward(wfaConfig, makeSimConfig(), signals, regimeScores);

    expect(result.windows).toHaveLength(0);
    expect(result.avgWFE).toBeNull();
    expect(result.totalOOSTrades).toBe(0);
  });

  it('produces at least 1 window with sufficient data', () => {
    // 20 days >= trainDays(10) + testDays(5) = 15
    const signals = new Map<string, readonly DailySignal[]>([
      ['AAPL', generateSignals('2024-01-01', 20, 70, 150)],
    ]);
    const regimeScores = makeRegimeScores('2024-01-01', 20, 90);

    const result = runWalkForward(wfaConfig, makeSimConfig(), signals, regimeScores);

    expect(result.windows.length).toBeGreaterThanOrEqual(1);
  });

  it('produces correct number of windows for known data length', () => {
    // 25 days: window 0 = train[0..9], test[10..14]; window 1 = train[5..14], test[15..19]; window 2 would need index 24 = 10+5+5+5-1, 20+5=25 <= 25 so window 2 = train[10..19], test[20..24]
    const signals = new Map<string, readonly DailySignal[]>([
      ['AAPL', generateSignals('2024-01-01', 25, 70, 150)],
    ]);
    const regimeScores = makeRegimeScores('2024-01-01', 25, 90);

    const result = runWalkForward(wfaConfig, makeSimConfig(), signals, regimeScores);

    // windowStart=0: 0+10+5=15<=25 OK
    // windowStart=5: 5+10+5=20<=25 OK
    // windowStart=10: 10+10+5=25<=25 OK
    // windowStart=15: 15+10+5=30>25 STOP
    expect(result.windows).toHaveLength(3);
  });

  it('train and test ranges do not overlap', () => {
    const signals = new Map<string, readonly DailySignal[]>([
      ['AAPL', generateSignals('2024-01-01', 30, 70, 150)],
    ]);
    const regimeScores = makeRegimeScores('2024-01-01', 30, 90);

    const result = runWalkForward(wfaConfig, makeSimConfig(), signals, regimeScores);

    for (const w of result.windows) {
      // Train range ends before test range starts
      expect(w.trainRange.to < w.testRange.from).toBe(true);
    }
  });

  it('totalOOSTrades sums outOfSampleTrades across windows', () => {
    const signals = new Map<string, readonly DailySignal[]>([
      ['AAPL', generateSignals('2024-01-01', 30, 70, 150)],
    ]);
    const regimeScores = makeRegimeScores('2024-01-01', 30, 90);

    const result = runWalkForward(wfaConfig, makeSimConfig(), signals, regimeScores);

    const sumOOS = result.windows.reduce((sum, w) => sum + w.outOfSampleTrades, 0);
    expect(result.totalOOSTrades).toBe(sumOOS);
  });

  it('avgWFE is mean of non-null WFE values', () => {
    const signals = new Map<string, readonly DailySignal[]>([
      ['AAPL', generateSignals('2024-01-01', 30, 70, 150)],
    ]);
    const regimeScores = makeRegimeScores('2024-01-01', 30, 90);

    const result = runWalkForward(wfaConfig, makeSimConfig(), signals, regimeScores);

    const nonNullWFEs = result.windows
      .map((w) => w.wfe)
      .filter((wfe): wfe is number => wfe !== null);

    if (nonNullWFEs.length === 0) {
      expect(result.avgWFE).toBeNull();
    } else {
      const expectedAvg = nonNullWFEs.reduce((sum, w) => sum + w, 0) / nonNullWFEs.length;
      expect(result.avgWFE).toBeCloseTo(expectedAvg);
    }
  });

  it('window indices are sequential starting from 0', () => {
    const signals = new Map<string, readonly DailySignal[]>([
      ['AAPL', generateSignals('2024-01-01', 30, 70, 150)],
    ]);
    const regimeScores = makeRegimeScores('2024-01-01', 30, 90);

    const result = runWalkForward(wfaConfig, makeSimConfig(), signals, regimeScores);

    result.windows.forEach((w, i) => {
      expect(w.windowIndex).toBe(i);
    });
  });

  it('handles multiple tickers', () => {
    const signals = new Map<string, readonly DailySignal[]>([
      ['AAPL', generateSignals('2024-01-01', 25, 70, 150)],
      ['MSFT', generateSignals('2024-01-01', 25, 68, 300)],
    ]);
    const regimeScores = makeRegimeScores('2024-01-01', 25, 90);

    const result = runWalkForward(wfaConfig, makeSimConfig(), signals, regimeScores);

    expect(result.windows.length).toBeGreaterThanOrEqual(1);
  });
});
