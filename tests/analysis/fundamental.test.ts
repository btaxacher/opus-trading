import { describe, it, expect, vi, beforeEach } from 'vitest';
import type { FMPIncomeStatement, FMPKeyMetrics } from '../../src/data/fmp.js';
import type { Config } from '../../src/config/schema.js';
import { ConfigSchema } from '../../src/config/schema.js';

// Mock the FMP module
vi.mock('../../src/data/fmp.js', () => ({
  fetchIncomeStatement: vi.fn(),
  fetchKeyMetrics: vi.fn(),
  fetchEarningsCalendar: vi.fn(),
}));

// Mock Yahoo adapter to always fail so FMP fallback is used in tests
vi.mock('../../src/data/yahoo-fundamentals.js', () => ({
  fetchIncomeStatementYahoo: vi.fn().mockRejectedValue(new Error('Yahoo mock disabled')),
  fetchKeyMetricsYahoo: vi.fn().mockRejectedValue(new Error('Yahoo mock disabled')),
  fetchEarningsCalendarYahoo: vi.fn().mockRejectedValue(new Error('Yahoo mock disabled')),
}));

function makeIncome(overrides: Partial<FMPIncomeStatement> = {}): FMPIncomeStatement {
  return {
    date: '2024-09-28',
    symbol: 'TEST',
    reportedCurrency: 'USD',
    revenue: 100_000_000,
    costOfRevenue: 50_000_000,
    grossProfit: 50_000_000,
    grossProfitRatio: 0.50,
    operatingExpenses: 20_000_000,
    operatingIncome: 30_000_000,
    operatingIncomeRatio: 0.30,
    netIncome: 25_000_000,
    netIncomeRatio: 0.25,
    ebitda: 35_000_000,
    eps: 5.0,
    epsdiluted: 4.95,
    ...overrides,
  };
}

function makeMetrics(overrides: Partial<FMPKeyMetrics> = {}): FMPKeyMetrics {
  return {
    date: '2024-09-28',
    symbol: 'TEST',
    peRatio: 20,
    roe: 0.25,
    roic: 0.20,
    debtToEquity: 0.5,
    freeCashFlowPerShare: 5.0,
    priceToBookRatio: 4.0,
    priceToSalesRatio: 3.0,
    priceToFreeCashFlowsRatio: 20,
    ...overrides,
  };
}

describe('fundamental', () => {
  describe('computeQualityScore', () => {
    it('should return max 40 for excellent quality', async () => {
      const { computeQualityScore } = await import('../../src/analysis/fundamental.js');

      // grossMargin 50% (10), opMargin 30% (10), ROIC 20% (10), D/E 0.5 (10) = 40
      const income = [makeIncome({ grossProfitRatio: 0.50, operatingIncomeRatio: 0.30 })];
      const metrics = [makeMetrics({ roic: 0.20, debtToEquity: 0.5 })];

      expect(computeQualityScore(income, metrics)).toBe(40);
    });

    it('should return mid-range for moderate quality', async () => {
      const { computeQualityScore } = await import('../../src/analysis/fundamental.js');

      // grossMargin 30% (5), opMargin 10% (5), ROIC 10% (5), D/E 1.5 (5) = 20
      const income = [makeIncome({ grossProfitRatio: 0.30, operatingIncomeRatio: 0.10 })];
      const metrics = [makeMetrics({ roic: 0.10, debtToEquity: 1.5 })];

      expect(computeQualityScore(income, metrics)).toBe(20);
    });

    it('should return 0 for empty data', async () => {
      const { computeQualityScore } = await import('../../src/analysis/fundamental.js');
      expect(computeQualityScore([], [])).toBe(0);
    });

    it('should handle null ROIC and debtToEquity gracefully', async () => {
      const { computeQualityScore } = await import('../../src/analysis/fundamental.js');

      const income = [makeIncome({ grossProfitRatio: 0.50, operatingIncomeRatio: 0.20 })];
      const metrics = [makeMetrics({ roic: null, debtToEquity: null })];

      // grossMargin 50% (10), opMargin 20% (10), ROIC null (0), D/E null (0) = 20
      expect(computeQualityScore(income, metrics)).toBe(20);
    });
  });

  describe('computeGrowthScore', () => {
    it('should return max 30 for strong growth', async () => {
      const { computeGrowthScore } = await import('../../src/analysis/fundamental.js');

      // Revenue growth >15% = 15pts, EPS growth >20% = 15pts
      const income = [
        makeIncome({ revenue: 120_000_000, eps: 6.0 }),
        makeIncome({ revenue: 100_000_000, eps: 4.5 }),
      ];

      expect(computeGrowthScore(income)).toBe(30);
    });

    it('should return mid-range for moderate growth', async () => {
      const { computeGrowthScore } = await import('../../src/analysis/fundamental.js');

      // Revenue growth ~10% = 8pts, EPS growth ~10% = 8pts
      const income = [
        makeIncome({ revenue: 110_000_000, eps: 5.5 }),
        makeIncome({ revenue: 100_000_000, eps: 5.0 }),
      ];

      expect(computeGrowthScore(income)).toBe(16);
    });

    it('should return 0 for single period (no comparison)', async () => {
      const { computeGrowthScore } = await import('../../src/analysis/fundamental.js');
      expect(computeGrowthScore([makeIncome()])).toBe(0);
    });

    it('should return 0 for empty data', async () => {
      const { computeGrowthScore } = await import('../../src/analysis/fundamental.js');
      expect(computeGrowthScore([])).toBe(0);
    });

    it('should return 0 for negative growth', async () => {
      const { computeGrowthScore } = await import('../../src/analysis/fundamental.js');

      const income = [
        makeIncome({ revenue: 80_000_000, eps: 3.0 }),
        makeIncome({ revenue: 100_000_000, eps: 5.0 }),
      ];

      expect(computeGrowthScore(income)).toBe(0);
    });
  });

  describe('computeValuationScore', () => {
    it('should return max 30 for deep value', async () => {
      const { computeValuationScore } = await import('../../src/analysis/fundamental.js');

      // P/E <15 (10), P/B <3 (10), P/FCF <15 (10) = 30
      const metrics = [makeMetrics({ peRatio: 12, priceToBookRatio: 2.0, priceToFreeCashFlowsRatio: 10 })];

      expect(computeValuationScore(metrics)).toBe(30);
    });

    it('should return mid-range for fair value', async () => {
      const { computeValuationScore } = await import('../../src/analysis/fundamental.js');

      // P/E 20 (5), P/B 4 (5), P/FCF 20 (5) = 15
      const metrics = [makeMetrics({ peRatio: 20, priceToBookRatio: 4.0, priceToFreeCashFlowsRatio: 20 })];

      expect(computeValuationScore(metrics)).toBe(15);
    });

    it('should return 0 for all null ratios', async () => {
      const { computeValuationScore } = await import('../../src/analysis/fundamental.js');

      const metrics = [makeMetrics({ peRatio: null, priceToBookRatio: null, priceToFreeCashFlowsRatio: null })];

      expect(computeValuationScore(metrics)).toBe(0);
    });

    it('should return 0 for empty data', async () => {
      const { computeValuationScore } = await import('../../src/analysis/fundamental.js');
      expect(computeValuationScore([])).toBe(0);
    });
  });

  describe('computeFundamentalScore', () => {
    it('should combine all three sub-scores', async () => {
      const { computeFundamentalScore } = await import('../../src/analysis/fundamental.js');

      const income = [
        makeIncome({ grossProfitRatio: 0.50, operatingIncomeRatio: 0.30, revenue: 120_000_000, eps: 6.0 }),
        makeIncome({ revenue: 100_000_000, eps: 4.5 }),
      ];
      const metrics = [makeMetrics({ roic: 0.20, debtToEquity: 0.5, peRatio: 12, priceToBookRatio: 2.0, priceToFreeCashFlowsRatio: 10 })];

      const result = computeFundamentalScore(income, metrics);

      expect(result.quality).toBe(40);
      expect(result.growth).toBe(30);
      expect(result.valuation).toBe(30);
      expect(result.total).toBe(100);
    });

    it('should return all zeros for empty data', async () => {
      const { computeFundamentalScore } = await import('../../src/analysis/fundamental.js');

      const result = computeFundamentalScore([], []);

      expect(result.total).toBe(0);
      expect(result.quality).toBe(0);
      expect(result.growth).toBe(0);
      expect(result.valuation).toBe(0);
    });
  });

  describe('detectRedFlags', () => {
    it('should detect negative FCF as critical', async () => {
      const { detectRedFlags } = await import('../../src/analysis/fundamental.js');

      const income = [makeIncome(), makeIncome()];
      const metrics = [
        makeMetrics({ freeCashFlowPerShare: -2.0 }),
        makeMetrics({ freeCashFlowPerShare: 5.0 }),
      ];

      const flags = detectRedFlags(income, metrics);
      expect(flags).toHaveLength(1);
      expect(flags[0].type).toBe('negative_fcf');
      expect(flags[0].severity).toBe('critical');
    });

    it('should detect rising debt >20% as warning', async () => {
      const { detectRedFlags } = await import('../../src/analysis/fundamental.js');

      const income = [makeIncome(), makeIncome()];
      const metrics = [
        makeMetrics({ debtToEquity: 2.5, freeCashFlowPerShare: 5.0 }),
        makeMetrics({ debtToEquity: 1.5 }),
      ];

      const flags = detectRedFlags(income, metrics);
      expect(flags).toHaveLength(1);
      expect(flags[0].type).toBe('rising_debt');
      expect(flags[0].severity).toBe('warning');
    });

    it('should detect margin erosion >15% as warning', async () => {
      const { detectRedFlags } = await import('../../src/analysis/fundamental.js');

      const income = [
        makeIncome({ operatingIncomeRatio: 0.10 }),
        makeIncome({ operatingIncomeRatio: 0.20 }),
      ];
      const metrics = [makeMetrics(), makeMetrics()];

      const flags = detectRedFlags(income, metrics);
      expect(flags).toHaveLength(1);
      expect(flags[0].type).toBe('margin_erosion');
      expect(flags[0].severity).toBe('warning');
    });

    it('should detect multiple red flags combined', async () => {
      const { detectRedFlags } = await import('../../src/analysis/fundamental.js');

      const income = [
        makeIncome({ operatingIncomeRatio: 0.10 }),
        makeIncome({ operatingIncomeRatio: 0.20 }),
      ];
      const metrics = [
        makeMetrics({ freeCashFlowPerShare: -1.0, debtToEquity: 3.0 }),
        makeMetrics({ debtToEquity: 1.0 }),
      ];

      const flags = detectRedFlags(income, metrics);
      expect(flags).toHaveLength(3);
    });

    it('should return empty array for less than 2 periods', async () => {
      const { detectRedFlags } = await import('../../src/analysis/fundamental.js');

      expect(detectRedFlags([makeIncome()], [makeMetrics()])).toEqual([]);
      expect(detectRedFlags([], [])).toEqual([]);
    });

    it('should handle null debtToEquity gracefully', async () => {
      const { detectRedFlags } = await import('../../src/analysis/fundamental.js');

      const income = [makeIncome(), makeIncome()];
      const metrics = [
        makeMetrics({ freeCashFlowPerShare: 5.0, debtToEquity: null }),
        makeMetrics({ debtToEquity: null }),
      ];

      const flags = detectRedFlags(income, metrics);
      expect(flags).toEqual([]);
    });
  });

  describe('checkEarningsDate', () => {
    it('should return true when earnings within 14 days', async () => {
      const { checkEarningsDate } = await import('../../src/analysis/fundamental.js');

      const now = new Date('2025-04-10');
      expect(checkEarningsDate('2025-04-20', now)).toBe(true);
    });

    it('should return false when earnings beyond 14 days', async () => {
      const { checkEarningsDate } = await import('../../src/analysis/fundamental.js');

      const now = new Date('2025-04-01');
      expect(checkEarningsDate('2025-04-30', now)).toBe(false);
    });

    it('should return false for null date', async () => {
      const { checkEarningsDate } = await import('../../src/analysis/fundamental.js');

      expect(checkEarningsDate(null)).toBe(false);
    });

    it('should return false for past earnings date', async () => {
      const { checkEarningsDate } = await import('../../src/analysis/fundamental.js');

      const now = new Date('2025-04-20');
      expect(checkEarningsDate('2025-04-10', now)).toBe(false);
    });
  });

  describe('analyzeFundamental', () => {
    let config: Config;

    beforeEach(() => {
      config = ConfigSchema.parse({
        api: { fmpApiKey: 'test-key' },
      });
      vi.clearAllMocks();
    });

    it('should orchestrate fetching, scoring, red flags, and earnings', async () => {
      const fmp = await import('../../src/data/fmp.js');

      const incomeData = [
        makeIncome({ grossProfitRatio: 0.50, operatingIncomeRatio: 0.30, revenue: 120_000_000, eps: 6.0 }),
        makeIncome({ revenue: 100_000_000, eps: 4.5 }),
      ];
      const metricsData = [
        makeMetrics({ roic: 0.20, debtToEquity: 0.5, peRatio: 12, priceToBookRatio: 2.0, priceToFreeCashFlowsRatio: 10 }),
        makeMetrics(),
      ];

      vi.mocked(fmp.fetchIncomeStatement).mockResolvedValue(incomeData);
      vi.mocked(fmp.fetchKeyMetrics).mockResolvedValue(metricsData);
      vi.mocked(fmp.fetchEarningsCalendar).mockResolvedValue(null);

      const { analyzeFundamental } = await import('../../src/analysis/fundamental.js');
      const result = await analyzeFundamental('AAPL', config);

      expect(result.ticker).toBe('AAPL');
      expect(result.score.total).toBe(100);
      expect(result.redFlags).toEqual([]);
      expect(result.nextEarningsDate).toBeNull();

      // Verify result is frozen
      expect(Object.isFrozen(result)).toBe(true);
    });

    it('should include red flags in result', async () => {
      const fmp = await import('../../src/data/fmp.js');

      vi.mocked(fmp.fetchIncomeStatement).mockResolvedValue([makeIncome(), makeIncome()]);
      vi.mocked(fmp.fetchKeyMetrics).mockResolvedValue([
        makeMetrics({ freeCashFlowPerShare: -1.0 }),
        makeMetrics(),
      ]);
      vi.mocked(fmp.fetchEarningsCalendar).mockResolvedValue(null);

      const { analyzeFundamental } = await import('../../src/analysis/fundamental.js');
      const result = await analyzeFundamental('TSLA', config);

      expect(result.redFlags.length).toBeGreaterThan(0);
      expect(result.redFlags[0].type).toBe('negative_fcf');
    });
  });

  describe('computeFCFYield', () => {
    it('computes correct yield: 100M FCF / 2B EV = 0.05', async () => {
      const { computeFCFYield } = await import('../../src/analysis/fundamental.js');
      expect(computeFCFYield(100_000_000, 2_000_000_000)).toBeCloseTo(0.05, 10);
    });

    it('returns null for null freeCashflow', async () => {
      const { computeFCFYield } = await import('../../src/analysis/fundamental.js');
      expect(computeFCFYield(null, 2_000_000_000)).toBeNull();
    });

    it('returns null for negative EV', async () => {
      const { computeFCFYield } = await import('../../src/analysis/fundamental.js');
      expect(computeFCFYield(100_000_000, -500_000_000)).toBeNull();
    });

    it('returns null for zero EV', async () => {
      const { computeFCFYield } = await import('../../src/analysis/fundamental.js');
      expect(computeFCFYield(100_000_000, 0)).toBeNull();
    });

    it('returns null for NaN freeCashflow', async () => {
      const { computeFCFYield } = await import('../../src/analysis/fundamental.js');
      expect(computeFCFYield(NaN, 2_000_000_000)).toBeNull();
    });

    it('returns null for null EV', async () => {
      const { computeFCFYield } = await import('../../src/analysis/fundamental.js');
      expect(computeFCFYield(100_000_000, null)).toBeNull();
    });
  });

  describe('scoreFCFYield', () => {
    it('scores >8% yield as 10 points', async () => {
      const { scoreFCFYield } = await import('../../src/analysis/fundamental.js');
      expect(scoreFCFYield(0.09)).toBe(10);
    });

    it('scores 4-8% yield as 5 points', async () => {
      const { scoreFCFYield } = await import('../../src/analysis/fundamental.js');
      expect(scoreFCFYield(0.06)).toBe(5);
    });

    it('scores negative yield as 0 points', async () => {
      const { scoreFCFYield } = await import('../../src/analysis/fundamental.js');
      expect(scoreFCFYield(-0.02)).toBe(0);
    });

    it('scores null yield as 0 points', async () => {
      const { scoreFCFYield } = await import('../../src/analysis/fundamental.js');
      expect(scoreFCFYield(null)).toBe(0);
    });
  });

  describe('computeSectorRelativePE', () => {
    it('computes z-score: PE 15 in sector median 30, MAD 10 gives z = -1.5', async () => {
      const { computeSectorRelativePE } = await import('../../src/analysis/fundamental.js');
      // Sector: 20, 25, 30, 35, 40 -> median=30, deviations=[10,5,0,5,10] -> MAD=5
      // z = (15 - 30) / 5 = -3.0
      // Let's use values that give MAD=10: [10, 20, 30, 40, 50] -> median=30, devs=[20,10,0,10,20] -> MAD=10
      const result = computeSectorRelativePE(15, [10, 20, 30, 40, 50]);
      expect(result).not.toBeNull();
      expect(result!.sectorMedian).toBe(30);
      expect(result!.zScore).toBeCloseTo(-1.5, 5);
    });

    it('computes positive z-score for expensive stock: PE 35 in sector median 30', async () => {
      const { computeSectorRelativePE } = await import('../../src/analysis/fundamental.js');
      const result = computeSectorRelativePE(35, [10, 20, 30, 40, 50]);
      expect(result).not.toBeNull();
      expect(result!.zScore).toBeGreaterThan(0);
    });

    it('returns null for fewer than 3 valid PEs', async () => {
      const { computeSectorRelativePE } = await import('../../src/analysis/fundamental.js');
      expect(computeSectorRelativePE(15, [20, 25])).toBeNull();
    });

    it('filters out non-positive PEs before counting', async () => {
      const { computeSectorRelativePE } = await import('../../src/analysis/fundamental.js');
      // Only 2 valid after filtering negatives/zeros
      expect(computeSectorRelativePE(15, [-5, 0, 20, 25])).toBeNull();
    });
  });

  describe('scoreSectorRelativePE', () => {
    it('scores z < -1 as 10 points', async () => {
      const { scoreSectorRelativePE } = await import('../../src/analysis/fundamental.js');
      expect(scoreSectorRelativePE({ zScore: -1.5 }, 15)).toBe(10);
    });

    it('scores z in [-1, 0] as 5 points', async () => {
      const { scoreSectorRelativePE } = await import('../../src/analysis/fundamental.js');
      expect(scoreSectorRelativePE({ zScore: -0.5 }, 20)).toBe(5);
    });

    it('scores z > 0 as 0 points', async () => {
      const { scoreSectorRelativePE } = await import('../../src/analysis/fundamental.js');
      expect(scoreSectorRelativePE({ zScore: 0.5 }, 35)).toBe(0);
    });

    it('falls back to absolute thresholds when result is null: PE < 15 = 10', async () => {
      const { scoreSectorRelativePE } = await import('../../src/analysis/fundamental.js');
      expect(scoreSectorRelativePE(null, 12)).toBe(10);
    });

    it('falls back to absolute thresholds when result is null: PE < 25 = 5', async () => {
      const { scoreSectorRelativePE } = await import('../../src/analysis/fundamental.js');
      expect(scoreSectorRelativePE(null, 20)).toBe(5);
    });

    it('falls back to absolute thresholds when result is null: PE >= 25 = 0', async () => {
      const { scoreSectorRelativePE } = await import('../../src/analysis/fundamental.js');
      expect(scoreSectorRelativePE(null, 30)).toBe(0);
    });
  });

  describe('computeValuationScoreV2', () => {
    it('uses FCF Yield + sector-relative PE + P/B', async () => {
      const { computeValuationScoreV2 } = await import('../../src/analysis/fundamental.js');
      // FCF Yield 10% -> 10pts, PE 15 in sector [10,20,30,40,50] z=-1.5 -> 10pts, P/B 2 -> 10pts = 30
      const metrics = [makeMetrics({
        peRatio: 15,
        priceToBookRatio: 2.0,
        enterpriseValue: 2_000_000_000,
        freeCashflow: 200_000_000,
      })];
      const result = computeValuationScoreV2(metrics, [10, 20, 30, 40, 50]);
      expect(result).toBe(30);
    });

    it('returns 0 for empty metrics', async () => {
      const { computeValuationScoreV2 } = await import('../../src/analysis/fundamental.js');
      expect(computeValuationScoreV2([], [20, 30, 40])).toBe(0);
    });

    it('falls back to absolute PE thresholds when fewer than 3 sector PEs', async () => {
      const { computeValuationScoreV2 } = await import('../../src/analysis/fundamental.js');
      const metrics = [makeMetrics({
        peRatio: 12,
        priceToBookRatio: 2.0,
        enterpriseValue: 2_000_000_000,
        freeCashflow: 200_000_000,
      })];
      // FCF 10% -> 10pts, PE 12 fallback -> 10pts, P/B 2 -> 10pts = 30
      const result = computeValuationScoreV2(metrics, [20, 30]);
      expect(result).toBe(30);
    });
  });

  describe('computeFundamentalScore with v2 flag', () => {
    it('uses v1 when flag is off (no config)', async () => {
      const { computeFundamentalScore } = await import('../../src/analysis/fundamental.js');
      const income = [makeIncome()];
      const metrics = [makeMetrics({ peRatio: 20, priceToBookRatio: 4.0, priceToFreeCashFlowsRatio: 20 })];

      const result = computeFundamentalScore(income, metrics);
      // V1: PE 20 (5), P/B 4 (5), P/FCF 20 (5) = 15
      expect(result.valuation).toBe(15);
    });

    it('uses v2 when flag is on and sectorPEs provided', async () => {
      const { computeFundamentalScore } = await import('../../src/analysis/fundamental.js');
      const v2Config = ConfigSchema.parse({
        api: { fmpApiKey: 'test-key' },
        featureFlags: { v2_fundamental_scoring: true },
      });

      const income = [makeIncome()];
      const metrics = [makeMetrics({
        peRatio: 15,
        priceToBookRatio: 2.0,
        enterpriseValue: 2_000_000_000,
        freeCashflow: 200_000_000,
      })];

      const result = computeFundamentalScore(income, metrics, v2Config, [10, 20, 30, 40, 50]);
      // FCF 10% -> 10pts, PE 15 z=-1.5 -> 10pts, P/B 2 -> 10pts = 30
      expect(result.valuation).toBe(30);
      expect(result.fcfYield).toBeCloseTo(0.10, 5);
      expect(result.sectorRelativePE).not.toBeNull();
    });

    it('uses v1 when flag is on but sectorPEs not provided', async () => {
      const { computeFundamentalScore } = await import('../../src/analysis/fundamental.js');
      const v2Config = ConfigSchema.parse({
        api: { fmpApiKey: 'test-key' },
        featureFlags: { v2_fundamental_scoring: true },
      });

      const income = [makeIncome()];
      const metrics = [makeMetrics({ peRatio: 20, priceToBookRatio: 4.0, priceToFreeCashFlowsRatio: 20 })];

      const result = computeFundamentalScore(income, metrics, v2Config);
      // Falls back to v1 since no sectorPEs
      expect(result.valuation).toBe(15);
    });
  });
});
