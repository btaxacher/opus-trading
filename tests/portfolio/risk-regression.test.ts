/**
 * RISK-04 Regression snapshot: captures existing 8-rule behavior
 * with deterministic fixtures so v2 changes never loosen limits.
 */
import { describe, it, expect, vi, beforeAll, afterAll } from 'vitest';
import { checkAllRiskLimits } from '../../src/portfolio/risk.js';
import type { PortfolioState, NAVSnapshot } from '../../src/portfolio/types.js';
import type { RegimeState } from '../../src/analysis/regime.js';
import type { Config } from '../../src/config/schema.js';
import { ConfigSchema } from '../../src/config/schema.js';
import type { PriceMap } from '../../src/portfolio/nav.js';

// ── Deterministic Fixtures ────────────────────────────────────────────

const portfolio: PortfolioState = {
  cash: 30000,
  positions: [
    {
      ticker: 'AAPL',
      shares: 50,
      avgCost: 180,
      sector: 'Technology',
      entryDate: '2026-02-20T10:00:00Z',
    },
    {
      ticker: 'MSFT',
      shares: 30,
      avgCost: 390,
      sector: 'Technology',
      entryDate: '2026-02-25T10:00:00Z',
    },
  ],
  lastUpdated: '2026-03-15T20:00:00Z',
};

const prices: PriceMap = {
  AAPL: 185,
  MSFT: 395,
};

const nav = 45000;

const navHistory: readonly NAVSnapshot[] = [
  { date: '2026-03-01', nav: 44500, cash: 31000, invested: 13500 },
  { date: '2026-03-10', nav: 44800, cash: 30500, invested: 14300 },
  { date: '2026-03-15', nav: 45000, cash: 30000, invested: 15000 },
];

const regimeState: RegimeState = {
  currentRegime: 'TRANSITION_UP',
  confirmedAt: '2026-03-10T12:00:00Z',
  pendingRegime: null,
  pendingDays: 0,
  exposureCap: 70,
  signals: {
    indexAboveSMA200: true,
    vixBelow20: true,
    yieldCurvePositive: true,
    breadthAboveThreshold: true,
  },
};

const config: Config = ConfigSchema.parse({});

// Close prices for correlation: 2 tickers, 30+ data points each
// Perfectly correlated (same slope) => r ~ 1.0 => 1 correlated pair
const closePrices: Record<string, readonly number[]> = {
  AAPL: Array.from({ length: 35 }, (_, i) => 175 + i * 0.3),
  MSFT: Array.from({ length: 35 }, (_, i) => 385 + i * 0.3),
};

// ── Tests ─────────────────────────────────────────────────────────────

describe('RISK-04 Regression Snapshot', () => {
  // Fix time to March 2026 so monthlyLoss always finds the navHistory snapshots
  beforeAll(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-03-17T12:00:00Z'));
  });

  afterAll(() => {
    vi.useRealTimers();
  });

  it('returns results for all 8 rule categories', () => {
    const results = checkAllRiskLimits(
      portfolio,
      prices,
      nav,
      navHistory,
      regimeState,
      config,
      closePrices,
    );
    const ruleNames = [...new Set(results.map((r) => r.rule))];
    expect(ruleNames).toEqual([
      'maxPosition',
      'sectorExposure',
      'cashReserve',
      'grossExposure',
      'drawdownBreaker',
      'monthlyLoss',
      'dailyLoss',
      'correlatedPositions',
    ]);
  });

  it('snapshot: each rule passed/failed status matches deterministic fixture', () => {
    const results = checkAllRiskLimits(
      portfolio,
      prices,
      nav,
      navHistory,
      regimeState,
      config,
      closePrices,
    );
    // AAPL: 50*185=9250 -> 20.6% > 10% => FAIL
    // MSFT: 30*395=11850 -> 26.3% > 10% => FAIL
    // Tech sector: 21100/45000 -> 46.9% > 30% => FAIL
    // Cash: 30000/45000 -> 66.7% >= 20% => PASS
    // Gross: 21100/45000 -> 46.9% <= 70% => PASS
    // Drawdown: peak 45000, dd=0% => PASS
    // Monthly: start 44500, gain => PASS
    // Daily: last 45000, change 0% => PASS
    // Correlation: 1 pair <= 3 max => PASS
    expect(
      results.map((r) => ({ rule: r.rule, passed: r.passed })),
    ).toMatchInlineSnapshot(`
      [
        {
          "passed": false,
          "rule": "maxPosition",
        },
        {
          "passed": false,
          "rule": "maxPosition",
        },
        {
          "passed": false,
          "rule": "sectorExposure",
        },
        {
          "passed": true,
          "rule": "cashReserve",
        },
        {
          "passed": true,
          "rule": "grossExposure",
        },
        {
          "passed": true,
          "rule": "drawdownBreaker",
        },
        {
          "passed": true,
          "rule": "monthlyLoss",
        },
        {
          "passed": true,
          "rule": "dailyLoss",
        },
        {
          "passed": true,
          "rule": "correlatedPositions",
        },
      ]
    `);
  });

  it('snapshot: severity levels match for all results', () => {
    const results = checkAllRiskLimits(
      portfolio,
      prices,
      nav,
      navHistory,
      regimeState,
      config,
      closePrices,
    );
    expect(
      results.map((r) => ({ rule: r.rule, severity: r.severity })),
    ).toMatchInlineSnapshot(`
      [
        {
          "rule": "maxPosition",
          "severity": "critical",
        },
        {
          "rule": "maxPosition",
          "severity": "critical",
        },
        {
          "rule": "sectorExposure",
          "severity": "critical",
        },
        {
          "rule": "cashReserve",
          "severity": "warning",
        },
        {
          "rule": "grossExposure",
          "severity": "critical",
        },
        {
          "rule": "drawdownBreaker",
          "severity": "circuit-breaker",
        },
        {
          "rule": "monthlyLoss",
          "severity": "circuit-breaker",
        },
        {
          "rule": "dailyLoss",
          "severity": "circuit-breaker",
        },
        {
          "rule": "correlatedPositions",
          "severity": "warning",
        },
      ]
    `);
  });

  it('snapshot is stable across runs (no dynamic values)', () => {
    const results1 = checkAllRiskLimits(
      portfolio,
      prices,
      nav,
      navHistory,
      regimeState,
      config,
      closePrices,
    );
    const results2 = checkAllRiskLimits(
      portfolio,
      prices,
      nav,
      navHistory,
      regimeState,
      config,
      closePrices,
    );
    expect(results2).toEqual(results1);
  });
});
