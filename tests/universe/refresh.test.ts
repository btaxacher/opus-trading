import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { mkdir, rm, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import type { UniverseFile } from '../../src/analysis/types.js';

// Mock yahoo-finance2 before importing the module under test
vi.mock('yahoo-finance2', () => {
  const mockQuote = vi.fn();
  return {
    default: class YahooFinance {
      chart = vi.fn();
      quote = mockQuote;
    },
    __mockQuote: mockQuote,
  };
});

// Mock cache to pass through (no caching in tests)
vi.mock('../../src/data/cache.js', () => ({
  getCached: async (_dir: string, _key: string, _ttl: number, fetcher: () => Promise<unknown>) => fetcher(),
  TTL: { PRICES: 900000, FUNDAMENTALS: 86400000, NEWS: 3600000 },
}));

describe('refresh', () => {
  let tmpDir: string;
  let mockQuote: ReturnType<typeof vi.fn>;

  const sampleUniverse: UniverseFile = {
    lastUpdated: '2026-03-01',
    stocks: [
      { ticker: 'AAPL', name: 'Apple Inc.', sector: 'Technology', marketCapBln: 3200, avgVolume: 55000000, exchange: 'NASDAQ', yahooTicker: 'AAPL' },
      { ticker: 'SAP', name: 'SAP SE', sector: 'Technology', marketCapBln: 280, avgVolume: 2200000, exchange: 'XETRA', yahooTicker: 'SAP.DE' },
      { ticker: 'MSFT', name: 'Microsoft Corp.', sector: 'Technology', marketCapBln: 3100, avgVolume: 22000000, exchange: 'NASDAQ', yahooTicker: 'MSFT' },
    ],
    wildcards: [],
  };

  beforeEach(async () => {
    tmpDir = path.join(os.tmpdir(), `refresh-test-${Date.now()}-${Math.random().toString(36).slice(2)}`);
    await mkdir(tmpDir, { recursive: true });

    vi.clearAllMocks();
    const mod = await import('yahoo-finance2');
    mockQuote = (mod as unknown as { __mockQuote: ReturnType<typeof vi.fn> }).__mockQuote;
  });

  afterEach(async () => {
    vi.restoreAllMocks();
    await rm(tmpDir, { recursive: true, force: true });
  });

  describe('fetchQuoteForRefresh', () => {
    it('should fetch and return marketCap, averageVolume, and price', async () => {
      mockQuote.mockResolvedValue({
        regularMarketPrice: 195.5,
        regularMarketTime: new Date('2026-03-16'),
        symbol: 'AAPL',
        marketCap: 3250000000000,
        averageDailyVolume3Month: 56000000,
      });

      const { fetchQuoteForRefresh } = await import('../../src/data/yahoo.js');
      const config = (await import('../../src/config/schema.js')).ConfigSchema.parse({
        paths: { cache: tmpDir },
      });
      const result = await fetchQuoteForRefresh('AAPL', config);

      expect(result.marketCap).toBe(3250000000000);
      expect(result.averageDailyVolume3Month).toBe(56000000);
      expect(result.regularMarketPrice).toBe(195.5);
    });
  });

  describe('computeRefreshDiff', () => {
    it('should detect market cap changes >5%', async () => {
      // AAPL: 3200 -> 3400 bln (6.25% change)
      // SAP: 280 -> 285 bln (1.78% change, below threshold)
      // MSFT: fetch failure (potentially delisted)
      mockQuote
        .mockResolvedValueOnce({
          regularMarketPrice: 210,
          regularMarketTime: new Date(),
          symbol: 'AAPL',
          marketCap: 3400000000000,
          averageDailyVolume3Month: 56000000,
        })
        .mockResolvedValueOnce({
          regularMarketPrice: 190,
          regularMarketTime: new Date(),
          symbol: 'SAP.DE',
          marketCap: 285000000000,
          averageDailyVolume3Month: 2300000,
        })
        .mockRejectedValueOnce(new Error('Ticker not found'));

      const { computeRefreshDiff } = await import('../../src/universe/refresh.js');
      const config = (await import('../../src/config/schema.js')).ConfigSchema.parse({
        paths: { cache: tmpDir },
      });

      const diff = await computeRefreshDiff(sampleUniverse, config);

      // AAPL has >5% market cap change
      expect(diff.changed.length).toBeGreaterThanOrEqual(1);
      const aaplChange = diff.changed.find((c) => c.ticker === 'AAPL');
      expect(aaplChange).toBeDefined();

      // MSFT fetch failed
      expect(diff.potentiallyDelisted.length).toBe(1);
      expect(diff.potentiallyDelisted[0].ticker).toBe('MSFT');
    });

    it('should count unchanged tickers', async () => {
      // Return matching values for each ticker (below thresholds)
      mockQuote
        .mockResolvedValueOnce({
          regularMarketPrice: 195,
          regularMarketTime: new Date(),
          symbol: 'AAPL',
          marketCap: 3200000000000,
          averageDailyVolume3Month: 55000000,
        })
        .mockResolvedValueOnce({
          regularMarketPrice: 190,
          regularMarketTime: new Date(),
          symbol: 'SAP.DE',
          marketCap: 280000000000,
          averageDailyVolume3Month: 2200000,
        })
        .mockResolvedValueOnce({
          regularMarketPrice: 420,
          regularMarketTime: new Date(),
          symbol: 'MSFT',
          marketCap: 3100000000000,
          averageDailyVolume3Month: 22000000,
        });

      const { computeRefreshDiff } = await import('../../src/universe/refresh.js');
      const config = (await import('../../src/config/schema.js')).ConfigSchema.parse({
        paths: { cache: tmpDir },
      });

      const diff = await computeRefreshDiff(sampleUniverse, config);

      expect(diff.unchangedCount).toBe(3);
    });
  });

  describe('applyRefresh', () => {
    it('should write updated universe.json with new values and today date', async () => {
      const universePath = path.join(tmpDir, 'universe.json');
      await writeFile(universePath, JSON.stringify(sampleUniverse, null, 2));

      const { applyRefresh } = await import('../../src/universe/refresh.js');

      const diff = {
        changed: [
          {
            ticker: 'AAPL',
            oldMarketCapBln: 3200,
            newMarketCapBln: 3400,
            marketCapDeltaPct: 6.25,
            oldAvgVolume: 55000000,
            newAvgVolume: 56000000,
            volumeDeltaPct: 1.82,
          },
        ],
        potentiallyDelisted: [],
        unchangedCount: 2,
      };

      await applyRefresh(universePath, sampleUniverse, diff);

      const updated = JSON.parse(await readFile(universePath, 'utf-8'));
      const aapl = updated.stocks.find((s: { ticker: string }) => s.ticker === 'AAPL');
      expect(aapl.marketCapBln).toBe(3400);
      expect(aapl.avgVolume).toBe(56000000);
      expect(updated.lastUpdated).toBe(new Date().toISOString().slice(0, 10));
    });
  });

  describe('formatUniverseDiff', () => {
    it('should format diff as readable table', async () => {
      const { formatUniverseDiff } = await import('../../src/universe/refresh.js');

      const diff = {
        changed: [
          {
            ticker: 'AAPL',
            oldMarketCapBln: 3200,
            newMarketCapBln: 3400,
            marketCapDeltaPct: 6.25,
            oldAvgVolume: 55000000,
            newAvgVolume: 56000000,
            volumeDeltaPct: 1.82,
          },
        ],
        potentiallyDelisted: [{ ticker: 'XYZ', error: 'Ticker not found' }],
        unchangedCount: 10,
      };

      const output = formatUniverseDiff(diff);

      expect(output).toContain('AAPL');
      expect(output).toContain('3200');
      expect(output).toContain('3400');
      expect(output).toContain('XYZ');
      expect(output).toContain('10');
    });

    it('should show message when no changes detected', async () => {
      const { formatUniverseDiff } = await import('../../src/universe/refresh.js');

      const diff = {
        changed: [],
        potentiallyDelisted: [],
        unchangedCount: 5,
      };

      const output = formatUniverseDiff(diff);

      expect(output).toContain('No significant changes');
    });
  });
});
