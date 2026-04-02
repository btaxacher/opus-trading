import { describe, it, expect } from 'vitest';
import {
  UniverseStockSchema,
  WildcardStockSchema,
  UniverseFileSchema,
} from '../../src/analysis/types.js';
import type {
  UniverseStock,
  WildcardStock,
  UniverseFile,
  FilteredUniverse,
  IndicatorValues,
  MACDValues,
  DetectedPattern,
  TechnicalScore,
  TechnicalResult,
} from '../../src/analysis/types.js';
import { filterUniverse } from '../../src/analysis/universe.js';

describe('UniverseStockSchema', () => {
  it('validates a valid stock entry', () => {
    const stock = {
      ticker: 'AAPL',
      name: 'Apple Inc.',
      sector: 'Technology',
      marketCapBln: 3200,
      avgVolume: 55000000,
      exchange: 'NASDAQ',
    };
    const result = UniverseStockSchema.parse(stock);
    expect(result.ticker).toBe('AAPL');
    expect(result.marketCapBln).toBe(3200);
  });

  it('rejects stock missing required fields', () => {
    const invalid = { ticker: 'AAPL', name: 'Apple' };
    expect(() => UniverseStockSchema.parse(invalid)).toThrow();
  });

  it('rejects stock with wrong field types', () => {
    const invalid = {
      ticker: 'AAPL',
      name: 'Apple Inc.',
      sector: 'Technology',
      marketCapBln: 'big',
      avgVolume: 55000000,
      exchange: 'NASDAQ',
    };
    expect(() => UniverseStockSchema.parse(invalid)).toThrow();
  });
});

describe('WildcardStockSchema', () => {
  it('validates wildcard with rationale', () => {
    const wildcard = {
      ticker: 'PLTR',
      name: 'Palantir Technologies',
      sector: 'Technology',
      marketCapBln: 45,
      avgVolume: 35000000,
      exchange: 'NYSE',
      rationale: 'AI/Defense play with strong government contracts',
    };
    const result = WildcardStockSchema.parse(wildcard);
    expect(result.rationale).toBe('AI/Defense play with strong government contracts');
  });

  it('rejects wildcard without rationale', () => {
    const invalid = {
      ticker: 'PLTR',
      name: 'Palantir Technologies',
      sector: 'Technology',
      marketCapBln: 45,
      avgVolume: 35000000,
      exchange: 'NYSE',
    };
    expect(() => WildcardStockSchema.parse(invalid)).toThrow();
  });
});

describe('UniverseFileSchema', () => {
  it('validates a complete universe file', () => {
    const data = {
      lastUpdated: '2026-03-15',
      stocks: [
        {
          ticker: 'AAPL',
          name: 'Apple Inc.',
          sector: 'Technology',
          marketCapBln: 3200,
          avgVolume: 55000000,
          exchange: 'NASDAQ',
        },
      ],
      wildcards: [
        {
          ticker: 'PLTR',
          name: 'Palantir Technologies',
          sector: 'Technology',
          marketCapBln: 45,
          avgVolume: 35000000,
          exchange: 'NYSE',
          rationale: 'AI/Defense play',
        },
      ],
    };
    const result = UniverseFileSchema.parse(data);
    expect(result.stocks).toHaveLength(1);
    expect(result.wildcards).toHaveLength(1);
  });

  it('rejects universe file with more than 5 wildcards', () => {
    const data = {
      lastUpdated: '2026-03-15',
      stocks: [],
      wildcards: Array.from({ length: 6 }, (_, i) => ({
        ticker: `WC${i}`,
        name: `Wildcard ${i}`,
        sector: 'Technology',
        marketCapBln: 10,
        avgVolume: 1000000,
        exchange: 'NYSE',
        rationale: `Reason ${i}`,
      })),
    };
    expect(() => UniverseFileSchema.parse(data)).toThrow();
  });

  it('rejects universe file missing lastUpdated', () => {
    const data = {
      stocks: [],
      wildcards: [],
    };
    expect(() => UniverseFileSchema.parse(data)).toThrow();
  });
});

describe('filterUniverse', () => {
  const makeStock = (overrides: Partial<UniverseStock> = {}): UniverseStock => ({
    ticker: 'TEST',
    name: 'Test Stock',
    sector: 'Technology',
    marketCapBln: 10,
    avgVolume: 1000000,
    exchange: 'NYSE',
    ...overrides,
  });

  const makeWildcard = (overrides: Partial<WildcardStock> = {}): WildcardStock => ({
    ticker: 'WC',
    name: 'Wildcard',
    sector: 'Technology',
    marketCapBln: 2,
    avgVolume: 100000,
    exchange: 'NYSE',
    rationale: 'Test rationale',
    ...overrides,
  });

  it('filters stocks by marketCapBln >= 5 and avgVolume >= 500000', () => {
    const data: UniverseFile = {
      lastUpdated: '2026-03-15',
      stocks: [
        makeStock({ ticker: 'BIG', marketCapBln: 50, avgVolume: 5000000 }),
        makeStock({ ticker: 'SMALL_CAP', marketCapBln: 3, avgVolume: 5000000 }),
        makeStock({ ticker: 'LOW_VOL', marketCapBln: 50, avgVolume: 300000 }),
        makeStock({ ticker: 'BOTH_LOW', marketCapBln: 2, avgVolume: 100000 }),
        makeStock({ ticker: 'EDGE', marketCapBln: 5, avgVolume: 500000 }),
      ],
      wildcards: [],
    };
    const result = filterUniverse(data);
    expect(result.stocks).toHaveLength(2);
    expect(result.stocks.map((s) => s.ticker)).toEqual(['BIG', 'EDGE']);
  });

  it('always includes wildcards regardless of thresholds', () => {
    const data: UniverseFile = {
      lastUpdated: '2026-03-15',
      stocks: [makeStock({ ticker: 'BIG', marketCapBln: 50, avgVolume: 5000000 })],
      wildcards: [
        makeWildcard({ ticker: 'WC1', marketCapBln: 1, avgVolume: 50000 }),
        makeWildcard({ ticker: 'WC2', marketCapBln: 100, avgVolume: 10000000 }),
      ],
    };
    const result = filterUniverse(data);
    expect(result.wildcards).toHaveLength(2);
    expect(result.wildcards[0].ticker).toBe('WC1');
    expect(result.wildcards[1].ticker).toBe('WC2');
  });

  it('handles empty stocks array', () => {
    const data: UniverseFile = {
      lastUpdated: '2026-03-15',
      stocks: [],
      wildcards: [makeWildcard({ ticker: 'WC1' })],
    };
    const result = filterUniverse(data);
    expect(result.stocks).toHaveLength(0);
    expect(result.wildcards).toHaveLength(1);
    expect(result.totalCount).toBe(1);
  });

  it('calculates totalCount as stocks + wildcards', () => {
    const data: UniverseFile = {
      lastUpdated: '2026-03-15',
      stocks: [
        makeStock({ ticker: 'A', marketCapBln: 10, avgVolume: 1000000 }),
        makeStock({ ticker: 'B', marketCapBln: 20, avgVolume: 2000000 }),
      ],
      wildcards: [makeWildcard({ ticker: 'WC1' })],
    };
    const result = filterUniverse(data);
    expect(result.totalCount).toBe(3);
  });

  it('returns a frozen result', () => {
    const data: UniverseFile = {
      lastUpdated: '2026-03-15',
      stocks: [makeStock({ ticker: 'A', marketCapBln: 10, avgVolume: 1000000 })],
      wildcards: [],
    };
    const result = filterUniverse(data);
    expect(Object.isFrozen(result)).toBe(true);
  });

  it('keeps wildcards above thresholds in wildcards section (not moved to stocks)', () => {
    const data: UniverseFile = {
      lastUpdated: '2026-03-15',
      stocks: [],
      wildcards: [makeWildcard({ ticker: 'WC_BIG', marketCapBln: 100, avgVolume: 50000000 })],
    };
    const result = filterUniverse(data);
    expect(result.stocks).toHaveLength(0);
    expect(result.wildcards).toHaveLength(1);
    expect(result.wildcards[0].ticker).toBe('WC_BIG');
  });
});

describe('Technical analysis type contracts', () => {
  it('IndicatorValues interface has correct shape', () => {
    const indicators: IndicatorValues = {
      sma20: 150.5,
      sma50: 148.2,
      sma200: 140.0,
      rsi: 55.3,
      macd: { macdLine: 2.5, signalLine: 1.8, histogram: 0.7 },
      atr: 3.2,
    };
    expect(indicators.sma20).toBe(150.5);
    expect(indicators.macd.histogram).toBe(0.7);
  });

  it('DetectedPattern interface has correct shape', () => {
    const pattern: DetectedPattern = {
      name: 'pullback-to-sma',
      confidence: 0.85,
      entry: 150.0,
      stopLoss: 145.0,
      target: 165.0,
      riskRewardRatio: 3.0,
    };
    expect(pattern.name).toBe('pullback-to-sma');
    expect(pattern.confidence).toBe(0.85);
  });

  it('TechnicalResult interface has correct shape', () => {
    const result: TechnicalResult = {
      ticker: 'AAPL',
      indicators: {
        sma20: 150.5,
        sma50: 148.2,
        sma200: 140.0,
        rsi: 55.3,
        macd: { macdLine: 2.5, signalLine: 1.8, histogram: 0.7 },
        atr: 3.2,
      },
      patterns: [],
      score: {
        total: 75,
        trendAlignment: 80,
        momentum: 70,
        setupQuality: 75,
        riskReward: 72,
      },
      bestEntry: 150.0,
      bestStopLoss: 145.0,
      bestTarget: 165.0,
      bestRiskRewardRatio: 3.0,
    };
    expect(result.ticker).toBe('AAPL');
    expect(result.score.total).toBe(75);
  });
});
