import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { TTL } from '../../src/data/cache.js';
import { cacheTickerHistory, loadCachedHistory, cacheAllHistory } from '../../src/data/history-cache.js';

// Mock yahoo-finance2
const mockChart = vi.fn();
vi.mock('yahoo-finance2', () => ({
  default: class MockYahooFinance {
    chart = mockChart;
  },
}));

function makeChartResponse(ticker: string, days: number) {
  const quotes = Array.from({ length: days }, (_, i) => {
    const d = new Date('2021-01-04');
    d.setDate(d.getDate() + i);
    return {
      date: d.toISOString(),
      open: 100 + i,
      high: 105 + i,
      low: 98 + i,
      close: 102 + i,
      volume: 1_000_000 + i * 1000,
    };
  });
  return {
    quotes,
    meta: { currency: 'USD', symbol: ticker },
  };
}

describe('TTL.PERMANENT', () => {
  it('equals Number.MAX_SAFE_INTEGER', () => {
    expect(TTL.PERMANENT).toBe(Number.MAX_SAFE_INTEGER);
  });
});

describe('history-cache', () => {
  let cacheDir: string;

  beforeEach(async () => {
    cacheDir = await mkdtemp(path.join(tmpdir(), 'backtest-cache-'));
    mockChart.mockReset();
  });

  afterEach(async () => {
    await rm(cacheDir, { recursive: true, force: true });
  });

  describe('cacheTickerHistory', () => {
    it('fetches and caches ticker data', async () => {
      const response = makeChartResponse('AAPL', 10);
      mockChart.mockResolvedValueOnce(response);

      const result = await cacheTickerHistory('AAPL', cacheDir);
      expect(result.quotes).toHaveLength(10);
      expect(result.meta.symbol).toBe('AAPL');
      expect(mockChart).toHaveBeenCalledOnce();
    });

    it('returns cached data on second call without re-fetching', async () => {
      const response = makeChartResponse('MSFT', 5);
      mockChart.mockResolvedValueOnce(response);

      await cacheTickerHistory('MSFT', cacheDir);
      const result = await cacheTickerHistory('MSFT', cacheDir);

      expect(result.quotes).toHaveLength(5);
      expect(mockChart).toHaveBeenCalledOnce(); // NOT called twice
    });

    it('filters out null OHLCV quotes', async () => {
      const response = makeChartResponse('GOOGL', 3);
      // Add a null-OHLCV entry (holiday)
      response.quotes.push({ date: '2021-01-10', open: null, high: null, low: null, close: null, volume: null } as unknown as typeof response.quotes[0]);
      mockChart.mockResolvedValueOnce(response);

      const result = await cacheTickerHistory('GOOGL', cacheDir);
      expect(result.quotes).toHaveLength(3); // null entry filtered
    });

    it('force=true triggers re-download', async () => {
      const response1 = makeChartResponse('NVDA', 5);
      const response2 = makeChartResponse('NVDA', 8);
      mockChart.mockResolvedValueOnce(response1);
      mockChart.mockResolvedValueOnce(response2);

      await cacheTickerHistory('NVDA', cacheDir);
      const result = await cacheTickerHistory('NVDA', cacheDir, true);

      expect(result.quotes).toHaveLength(8);
      expect(mockChart).toHaveBeenCalledTimes(2);
    });
  });

  describe('loadCachedHistory', () => {
    it('returns null for uncached ticker', async () => {
      const result = await loadCachedHistory('UNKNOWN', cacheDir);
      expect(result).toBeNull();
    });

    it('returns data for cached ticker', async () => {
      const response = makeChartResponse('AMZN', 7);
      mockChart.mockResolvedValueOnce(response);

      await cacheTickerHistory('AMZN', cacheDir);
      const result = await loadCachedHistory('AMZN', cacheDir);

      expect(result).not.toBeNull();
      expect(result!.quotes).toHaveLength(7);
      expect(result!.meta.symbol).toBe('AMZN');
    });
  });

  describe('cacheAllHistory', () => {
    it('processes tickers and reports progress', async () => {
      const tickers = ['AAPL', 'MSFT', 'GOOGL'];
      tickers.forEach(t => mockChart.mockResolvedValueOnce(makeChartResponse(t, 5)));

      const progress: Array<{ ticker: string; index: number; total: number }> = [];

      const result = await cacheAllHistory(tickers, cacheDir, (ticker, index, total) => {
        progress.push({ ticker, index, total });
      });

      expect(result.cached).toBe(3);
      expect(result.failed).toEqual([]);
      expect(progress).toHaveLength(3);
      // All tickers reported with correct total (order within batch may vary)
      const reported = progress.map(p => p.ticker).sort();
      expect(reported).toEqual(['AAPL', 'GOOGL', 'MSFT']);
      expect(progress.every(p => p.total === 3)).toBe(true);
    });

    it('collects failures without stopping', async () => {
      mockChart.mockResolvedValueOnce(makeChartResponse('AAPL', 5));
      mockChart.mockRejectedValueOnce(new Error('API limit'));
      mockChart.mockResolvedValueOnce(makeChartResponse('GOOGL', 5));

      const result = await cacheAllHistory(['AAPL', 'MSFT', 'GOOGL'], cacheDir);

      expect(result.cached).toBe(2);
      expect(result.failed).toEqual(['MSFT']);
    });
  });
});
