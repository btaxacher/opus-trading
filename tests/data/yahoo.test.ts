import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { mkdir, rm } from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import type { Config } from '../../src/config/schema.js';
import { ConfigSchema } from '../../src/config/schema.js';

// Mock yahoo-finance2 before importing the module under test
vi.mock('yahoo-finance2', () => {
  const mockChart = vi.fn();
  const mockQuote = vi.fn();

  return {
    default: class YahooFinance {
      chart = mockChart;
      quote = mockQuote;
    },
    __mockChart: mockChart,
    __mockQuote: mockQuote,
  };
});

// eslint-disable-next-line @typescript-eslint/no-explicit-any
let mockChart: ReturnType<typeof vi.fn>;
// eslint-disable-next-line @typescript-eslint/no-explicit-any
let mockQuote: ReturnType<typeof vi.fn>;

describe('yahoo', () => {
  let tmpDir: string;
  let config: Config;

  beforeEach(async () => {
    tmpDir = path.join(os.tmpdir(), `yahoo-test-${Date.now()}-${Math.random().toString(36).slice(2)}`);
    await mkdir(tmpDir, { recursive: true });

    config = ConfigSchema.parse({
      paths: { cache: tmpDir },
    });

    // Reset mocks and get fresh references
    vi.clearAllMocks();
    const mod = await import('yahoo-finance2');
    // Access the mock functions from the module
    mockChart = (mod as unknown as { __mockChart: ReturnType<typeof vi.fn> }).__mockChart;
    mockQuote = (mod as unknown as { __mockQuote: ReturnType<typeof vi.fn> }).__mockQuote;
  });

  afterEach(async () => {
    vi.restoreAllMocks();
    await rm(tmpDir, { recursive: true, force: true });
  });

  describe('fetchDailyOHLCV', () => {
    it('should fetch and validate OHLCV data from Yahoo', async () => {
      mockChart.mockResolvedValue({
        quotes: [
          { date: new Date('2025-01-02'), open: 150, high: 155, low: 149, close: 153, volume: 1000000 },
          { date: new Date('2025-01-03'), open: 153, high: 158, low: 152, close: 157, volume: 1200000 },
        ],
        meta: { currency: 'USD', symbol: 'AAPL' },
      });

      const { fetchDailyOHLCV } = await import('../../src/data/yahoo.js');
      const result = await fetchDailyOHLCV('AAPL', config);

      expect(result.meta.symbol).toBe('AAPL');
      expect(result.meta.currency).toBe('USD');
      expect(result.quotes).toHaveLength(2);
      expect(result.quotes[0].close).toBe(153);
    });

    it('should cache results and not re-fetch within TTL', async () => {
      mockChart.mockResolvedValue({
        quotes: [
          { date: new Date('2025-01-02'), open: 150, high: 155, low: 149, close: 153, volume: 1000000 },
        ],
        meta: { currency: 'USD', symbol: 'MSFT' },
      });

      const { fetchDailyOHLCV } = await import('../../src/data/yahoo.js');

      await fetchDailyOHLCV('MSFT', config);
      await fetchDailyOHLCV('MSFT', config);

      expect(mockChart).toHaveBeenCalledOnce();
    });

    it('should throw clear error when Yahoo API fails', async () => {
      mockChart.mockRejectedValue(new Error('Network timeout'));

      const { fetchDailyOHLCV } = await import('../../src/data/yahoo.js');

      await expect(fetchDailyOHLCV('INVALID', config)).rejects.toThrow(
        'Failed to fetch OHLCV for INVALID: Network timeout',
      );
    });

    it('should throw when Yahoo response fails Zod validation', async () => {
      // Quote has non-null open/close (passes filter) but invalid types
      mockChart.mockResolvedValue({
        quotes: [{ date: 'not-a-date', open: 100, high: 'bad', low: 'bad', close: 100, volume: 'bad' }],
        meta: { currency: 'USD', symbol: 'BAD' },
      });

      const { fetchDailyOHLCV } = await import('../../src/data/yahoo.js');

      await expect(fetchDailyOHLCV('BAD', config)).rejects.toThrow();
    });
  });

  describe('fetchQuote', () => {
    it('should fetch and validate quote data from Yahoo', async () => {
      mockQuote.mockResolvedValue({
        regularMarketPrice: 175.50,
        regularMarketTime: new Date('2025-01-03T16:00:00Z'),
        symbol: 'AAPL',
      });

      const { fetchQuote } = await import('../../src/data/yahoo.js');
      const result = await fetchQuote('AAPL', config);

      expect(result.symbol).toBe('AAPL');
      expect(result.regularMarketPrice).toBe(175.50);
    });

    it('should cache quote results', async () => {
      mockQuote.mockResolvedValue({
        regularMarketPrice: 175.50,
        regularMarketTime: new Date('2025-01-03T16:00:00Z'),
        symbol: 'GOOG',
      });

      const { fetchQuote } = await import('../../src/data/yahoo.js');

      await fetchQuote('GOOG', config);
      await fetchQuote('GOOG', config);

      expect(mockQuote).toHaveBeenCalledOnce();
    });

    it('should throw clear error when quote fetch fails', async () => {
      mockQuote.mockRejectedValue(new Error('Ticker not found'));

      const { fetchQuote } = await import('../../src/data/yahoo.js');

      await expect(fetchQuote('FAKE', config)).rejects.toThrow(
        'Failed to fetch quote for FAKE: Ticker not found',
      );
    });
  });
});
