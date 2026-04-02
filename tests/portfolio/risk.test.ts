import { describe, it, expect } from 'vitest';
import {
  pearsonCorrelation,
  checkMaxPosition,
  checkSectorExposure,
  checkCashReserve,
  checkGrossExposure,
  checkDrawdownBreaker,
  checkMonthlyLoss,
  checkDailyLoss,
  checkCorrelatedPositions,
  checkAllRiskLimits,
  type RiskCheckResult,
} from '../../src/portfolio/risk.js';
import type { PortfolioState, NAVSnapshot } from '../../src/portfolio/types.js';
import type { RegimeState } from '../../src/analysis/regime.js';
import type { Config } from '../../src/config/schema.js';
import { ConfigSchema } from '../../src/config/schema.js';

// ── Helpers ───────────────────────────────────────────────────────────

const defaultConfig: Config = ConfigSchema.parse({});

function makePortfolio(overrides: Partial<PortfolioState> = {}): PortfolioState {
  return {
    cash: 5000,
    positions: [],
    lastUpdated: '2026-03-15T10:00:00.000Z',
    ...overrides,
  };
}

function makeRegimeState(overrides: Partial<RegimeState> = {}): RegimeState {
  return {
    currentRegime: 'RISK_ON',
    confirmedAt: '2026-03-15',
    pendingRegime: null,
    pendingDays: 0,
    exposureCap: 90,
    signals: {
      indexAboveSMA200: true,
      vixLevel: 15,
      yieldSpread: 1.0,
      breadthRatio: 1.02,
    },
    ...overrides,
  };
}

// ── pearsonCorrelation ────────────────────────────────────────────────

describe('pearsonCorrelation', () => {
  it('returns ~1.0 for perfectly correlated series', () => {
    const x = Array.from({ length: 30 }, (_, i) => i * 2 + 1);
    const y = Array.from({ length: 30 }, (_, i) => i * 3 + 5);
    const r = pearsonCorrelation(x, y);
    expect(r).toBeCloseTo(1.0, 5);
  });

  it('returns ~-1.0 for perfectly inversely correlated series', () => {
    const x = Array.from({ length: 30 }, (_, i) => i * 2);
    const y = Array.from({ length: 30 }, (_, i) => -i * 3);
    const r = pearsonCorrelation(x, y);
    expect(r).toBeCloseTo(-1.0, 5);
  });

  it('returns ~0.0 for uncorrelated series', () => {
    // sin and cos are uncorrelated over full period
    const x = Array.from({ length: 100 }, (_, i) => Math.sin((i * 2 * Math.PI) / 50));
    const y = Array.from({ length: 100 }, (_, i) => Math.cos((i * 2 * Math.PI) / 50));
    const r = pearsonCorrelation(x, y);
    expect(Math.abs(r)).toBeLessThan(0.2);
  });

  it('returns 0 for fewer than 30 data points', () => {
    const x = Array.from({ length: 29 }, (_, i) => i);
    const y = Array.from({ length: 29 }, (_, i) => i);
    expect(pearsonCorrelation(x, y)).toBe(0);
  });

  it('returns 0 for constant series (zero denominator)', () => {
    const x = Array.from({ length: 30 }, () => 5);
    const y = Array.from({ length: 30 }, (_, i) => i);
    expect(pearsonCorrelation(x, y)).toBe(0);
  });

  it('uses min(x.length, y.length) data points', () => {
    const x = Array.from({ length: 50 }, (_, i) => i);
    const y = Array.from({ length: 30 }, (_, i) => i);
    const r = pearsonCorrelation(x, y);
    // Should use last 30 points from both arrays
    expect(r).toBeCloseTo(1.0, 5);
  });
});

// ── checkMaxPosition ──────────────────────────────────────────────────

describe('checkMaxPosition', () => {
  it('fails for position exceeding 10% NAV', () => {
    const portfolio = makePortfolio({
      positions: [
        { ticker: 'AAPL', shares: 25, avgCost: 80, sector: 'Technology', entryDate: '2026-01-15T00:00:00.000Z' },
      ],
    });
    const prices = { AAPL: 100 }; // value = 2500, NAV = 20000, 12.5%
    const nav = 20000;

    const results = checkMaxPosition(portfolio, prices, nav, defaultConfig);
    expect(results).toHaveLength(1);
    expect(results[0].passed).toBe(false);
    expect(results[0].severity).toBe('critical');
    expect(results[0].currentValue).toBeCloseTo(12.5);
    expect(results[0].limit).toBe(10);
  });

  it('passes for position within 10% NAV', () => {
    const portfolio = makePortfolio({
      positions: [
        { ticker: 'AAPL', shares: 15, avgCost: 80, sector: 'Technology', entryDate: '2026-01-15T00:00:00.000Z' },
      ],
    });
    const prices = { AAPL: 100 }; // value = 1500, NAV = 20000, 7.5%
    const nav = 20000;

    const results = checkMaxPosition(portfolio, prices, nav, defaultConfig);
    expect(results).toHaveLength(0); // No violations
  });
});

// ── checkSectorExposure ───────────────────────────────────────────────

describe('checkSectorExposure', () => {
  it('fails for sector exceeding 30% NAV', () => {
    const portfolio = makePortfolio({
      positions: [
        { ticker: 'AAPL', shares: 20, avgCost: 100, sector: 'Technology', entryDate: '2026-01-15T00:00:00.000Z' },
        { ticker: 'MSFT', shares: 10, avgCost: 300, sector: 'Technology', entryDate: '2026-02-01T00:00:00.000Z' },
      ],
    });
    const prices = { AAPL: 200, MSFT: 300 }; // Tech total = 4000+3000 = 7000, 35% of 20000
    const nav = 20000;

    const results = checkSectorExposure(portfolio, prices, nav, defaultConfig);
    expect(results).toHaveLength(1);
    expect(results[0].passed).toBe(false);
    expect(results[0].severity).toBe('critical');
    expect(results[0].currentValue).toBe(35);
  });

  it('passes for sector within 30% NAV', () => {
    const portfolio = makePortfolio({
      positions: [
        { ticker: 'AAPL', shares: 10, avgCost: 100, sector: 'Technology', entryDate: '2026-01-15T00:00:00.000Z' },
      ],
    });
    const prices = { AAPL: 200 }; // Tech = 2000, 10% of 20000
    const nav = 20000;

    const results = checkSectorExposure(portfolio, prices, nav, defaultConfig);
    expect(results).toHaveLength(0);
  });
});

// ── checkCashReserve ──────────────────────────────────────────────────

describe('checkCashReserve', () => {
  it('fails when cash is below 10% NAV', () => {
    const portfolio = makePortfolio({ cash: 1500 });
    const nav = 20000; // cash/NAV = 7.5%

    const result = checkCashReserve(portfolio, nav, defaultConfig);
    expect(result.passed).toBe(false);
    expect(result.severity).toBe('warning');
    expect(result.currentValue).toBe(7.5);
    expect(result.limit).toBe(10);
  });

  it('passes when cash is at or above 10% NAV', () => {
    const portfolio = makePortfolio({ cash: 3000 });
    const nav = 20000; // cash/NAV = 15%

    const result = checkCashReserve(portfolio, nav, defaultConfig);
    expect(result.passed).toBe(true);
  });
});

// ── checkGrossExposure ────────────────────────────────────────────────

describe('checkGrossExposure', () => {
  it('fails when gross exposure exceeds regime cap', () => {
    const portfolio = makePortfolio({
      cash: 4000,
      positions: [
        { ticker: 'AAPL', shares: 80, avgCost: 100, sector: 'Technology', entryDate: '2026-01-15T00:00:00.000Z' },
        { ticker: 'MSFT', shares: 80, avgCost: 100, sector: 'Technology', entryDate: '2026-01-15T00:00:00.000Z' },
      ],
    });
    const prices = { AAPL: 100, MSFT: 100 }; // invested = 16000
    const nav = 20000; // 80% invested
    const regime = makeRegimeState({ exposureCap: 60, currentRegime: 'VOLATILE' });

    const result = checkGrossExposure(portfolio, prices, nav, regime);
    expect(result.passed).toBe(false);
    expect(result.severity).toBe('critical');
    expect(result.currentValue).toBe(80);
    expect(result.limit).toBe(60);
  });

  it('passes when gross exposure is within regime cap', () => {
    const portfolio = makePortfolio({
      positions: [
        { ticker: 'AAPL', shares: 50, avgCost: 100, sector: 'Technology', entryDate: '2026-01-15T00:00:00.000Z' },
      ],
    });
    const prices = { AAPL: 100 }; // invested = 5000
    const nav = 20000; // 25% invested
    const regime = makeRegimeState({ exposureCap: 90 });

    const result = checkGrossExposure(portfolio, prices, nav, regime);
    expect(result.passed).toBe(true);
  });
});

// ── checkDrawdownBreaker ──────────────────────────────────────────────

describe('checkDrawdownBreaker', () => {
  it('fails when drawdown exceeds 10% from peak', () => {
    const navHistory: readonly NAVSnapshot[] = [
      { date: '2026-01-01', nav: 20000, cash: 5000, invested: 15000 },
      { date: '2026-02-01', nav: 22000, cash: 5000, invested: 17000 },
      { date: '2026-03-01', nav: 21000, cash: 5000, invested: 16000 },
    ];
    const currentNAV = 19000; // 13.6% drawdown from 22000 peak

    const result = checkDrawdownBreaker(currentNAV, navHistory, defaultConfig);
    expect(result.passed).toBe(false);
    expect(result.severity).toBe('circuit-breaker');
    expect(result.currentValue).toBeCloseTo(13.636, 1);
    expect(result.limit).toBe(10);
  });

  it('passes with empty nav history', () => {
    const result = checkDrawdownBreaker(19000, [], defaultConfig);
    expect(result.passed).toBe(true);
  });

  it('passes when drawdown is within limit', () => {
    const navHistory: readonly NAVSnapshot[] = [
      { date: '2026-01-01', nav: 20000, cash: 5000, invested: 15000 },
    ];
    const currentNAV = 19000; // 5% drawdown

    const result = checkDrawdownBreaker(currentNAV, navHistory, defaultConfig);
    expect(result.passed).toBe(true);
  });
});

// ── checkMonthlyLoss ──────────────────────────────────────────────────

describe('checkMonthlyLoss', () => {
  it('fails when monthly loss exceeds 5%', () => {
    const navHistory: readonly NAVSnapshot[] = [
      { date: '2026-02-28', nav: 19000, cash: 4000, invested: 15000 },
      { date: '2026-03-01', nav: 20000, cash: 5000, invested: 15000 },
      { date: '2026-03-10', nav: 19500, cash: 4500, invested: 15000 },
    ];
    const currentNAV = 18800; // 6% loss from month-start 20000

    const result = checkMonthlyLoss(currentNAV, navHistory, defaultConfig);
    expect(result.passed).toBe(false);
    expect(result.severity).toBe('circuit-breaker');
    expect(result.currentValue).toBe(6);
    expect(result.limit).toBe(5);
  });

  it('passes when no data for current month', () => {
    const navHistory: readonly NAVSnapshot[] = [
      { date: '2026-01-15', nav: 20000, cash: 5000, invested: 15000 },
    ];
    const currentNAV = 18000;

    const result = checkMonthlyLoss(currentNAV, navHistory, defaultConfig);
    expect(result.passed).toBe(true);
  });
});

// ── checkDailyLoss ────────────────────────────────────────────────────

describe('checkDailyLoss', () => {
  it('fails when daily loss exceeds 3%', () => {
    const navHistory: readonly NAVSnapshot[] = [
      { date: '2026-03-13', nav: 19500, cash: 4500, invested: 15000 },
      { date: '2026-03-14', nav: 20000, cash: 5000, invested: 15000 },
    ];
    const currentNAV = 19300; // 3.5% loss from yesterday's 20000

    const result = checkDailyLoss(currentNAV, navHistory);
    expect(result.passed).toBe(false);
    expect(result.severity).toBe('circuit-breaker');
    expect(result.currentValue).toBeCloseTo(3.5, 5);
    expect(result.description).toContain('48h');
  });

  it('passes when no previous day snapshot', () => {
    const result = checkDailyLoss(19000, []);
    expect(result.passed).toBe(true);
  });

  it('passes when daily loss is within 3%', () => {
    const navHistory: readonly NAVSnapshot[] = [
      { date: '2026-03-14', nav: 20000, cash: 5000, invested: 15000 },
    ];
    const currentNAV = 19500; // 2.5% loss

    const result = checkDailyLoss(currentNAV, navHistory);
    expect(result.passed).toBe(true);
  });
});

// ── checkCorrelatedPositions ──────────────────────────────────────────

describe('checkCorrelatedPositions', () => {
  it('fails when more than 3 correlated pairs (r>0.7)', () => {
    // 4 positions with high correlation between all pairs = 6 pairs, 4+ with r>0.7
    const base = Array.from({ length: 50 }, (_, i) => 100 + i * 0.5);
    const closePrices: Record<string, readonly number[]> = {
      AAPL: base.map((v) => v + Math.random() * 0.01),
      MSFT: base.map((v) => v * 1.1 + Math.random() * 0.01),
      GOOGL: base.map((v) => v * 0.9 + Math.random() * 0.01),
      AMZN: base.map((v) => v * 1.2 + Math.random() * 0.01),
    };

    const results = checkCorrelatedPositions(closePrices);
    const failed = results.filter((r) => !r.passed);
    expect(failed.length).toBeGreaterThan(0);
  });

  it('passes when few correlated pairs', () => {
    // 2 positions = 1 pair max, which is <= 3
    const closePrices: Record<string, readonly number[]> = {
      AAPL: Array.from({ length: 50 }, (_, i) => 100 + i),
      MSFT: Array.from({ length: 50 }, (_, i) => 200 - i),
    };

    const results = checkCorrelatedPositions(closePrices);
    const failed = results.filter((r) => !r.passed);
    expect(failed).toHaveLength(0);
  });
});

// ── checkAllRiskLimits ────────────────────────────────────────────────

describe('checkAllRiskLimits', () => {
  it('aggregates all checks into single array', () => {
    const portfolio = makePortfolio({
      cash: 5000,
      positions: [
        { ticker: 'AAPL', shares: 10, avgCost: 100, sector: 'Technology', entryDate: '2026-01-15T00:00:00.000Z' },
      ],
    });
    const prices = { AAPL: 150 };
    const nav = 6500; // cash 5000 + invested 1500
    const navHistory: readonly NAVSnapshot[] = [
      { date: '2026-03-14', nav: 6500, cash: 5000, invested: 1500 },
    ];
    const regime = makeRegimeState({ exposureCap: 90 });
    const closePrices: Record<string, readonly number[]> = {};

    const results = checkAllRiskLimits(
      portfolio,
      prices,
      nav,
      navHistory,
      regime,
      defaultConfig,
      closePrices,
    );

    expect(Array.isArray(results)).toBe(true);
    // Should have results for all checks that produce single results
    // (cashReserve, grossExposure, drawdown, monthlyLoss, dailyLoss) = 5 minimum
    expect(results.length).toBeGreaterThanOrEqual(5);
    // Each result should have the expected shape
    for (const r of results) {
      expect(r).toHaveProperty('rule');
      expect(r).toHaveProperty('passed');
      expect(r).toHaveProperty('severity');
    }
  });
});
