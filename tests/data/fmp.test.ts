import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { mkdir, rm } from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { ConfigSchema, type Config } from '../../src/config/schema.js';

describe('fmp', () => {
  let tmpDir: string;
  let config: Config;
  const originalFetch = globalThis.fetch;

  beforeEach(async () => {
    tmpDir = path.join(
      os.tmpdir(),
      `fmp-test-${Date.now()}-${Math.random().toString(36).slice(2)}`,
    );
    await mkdir(tmpDir, { recursive: true });

    config = ConfigSchema.parse({
      paths: { cache: tmpDir },
      api: { fmpApiKey: 'test-key-123' },
    });

    vi.stubGlobal('fetch', vi.fn());
  });

  afterEach(async () => {
    globalThis.fetch = originalFetch;
    vi.restoreAllMocks();
    await rm(tmpDir, { recursive: true, force: true });
  });

  describe('fetchIncomeStatement', () => {
    it('should fetch and validate income statement data', async () => {
      const mockData = [
        {
          date: '2024-09-28',
          symbol: 'AAPL',
          reportedCurrency: 'USD',
          revenue: 391035000000,
          costOfRevenue: 210352000000,
          grossProfit: 180683000000,
          operatingExpenses: 55013000000,
          operatingIncome: 125670000000,
          netIncome: 93736000000,
          ebitda: 137352000000,
          eps: 6.08,
          epsDiluted: 6.07,
        },
      ];

      vi.mocked(globalThis.fetch).mockResolvedValue({
        ok: true,
        json: async () => mockData,
      } as Response);

      const { fetchIncomeStatement } = await import('../../src/data/fmp.js');
      const result = await fetchIncomeStatement('AAPL', config);

      expect(result).toHaveLength(1);
      expect(result[0].symbol).toBe('AAPL');
      expect(result[0].revenue).toBe(391035000000);
      // grossProfitRatio is now computed from grossProfit/revenue
      expect(result[0].grossProfitRatio).toBeCloseTo(180683000000 / 391035000000, 3);
    });

    it('should throw when API key is missing', async () => {
      const noKeyConfig = ConfigSchema.parse({
        paths: { cache: tmpDir },
      });

      const { fetchIncomeStatement } = await import('../../src/data/fmp.js');

      await expect(fetchIncomeStatement('AAPL', noKeyConfig)).rejects.toThrow(
        'FMP_API_KEY not configured',
      );
    });

    it('should throw on HTTP error with status code', async () => {
      vi.mocked(globalThis.fetch).mockResolvedValue({
        ok: false,
        status: 403,
        json: async () => ({}),
      } as Response);

      const { fetchIncomeStatement } = await import('../../src/data/fmp.js');

      await expect(fetchIncomeStatement('AAPL', config)).rejects.toThrow('403');
    });

    it('should throw on malformed data (Zod validation failure)', async () => {
      vi.mocked(globalThis.fetch).mockResolvedValue({
        ok: true,
        json: async () => [{ invalid: 'data' }],
      } as Response);

      const { fetchIncomeStatement } = await import('../../src/data/fmp.js');

      await expect(fetchIncomeStatement('AAPL', config)).rejects.toThrow();
    });
  });

  describe('fetchKeyMetrics', () => {
    it('should fetch and validate key metrics data', async () => {
      // Mock data uses new FMP /stable/ratios field names
      const mockData = [
        {
          date: '2024-09-28',
          symbol: 'AAPL',
          priceToEarningsRatio: 35.2,
          returnOnEquity: 1.57,
          returnOnInvestedCapital: 0.65,
          debtToEquityRatio: 1.87,
          freeCashFlowPerShare: 7.12,
          priceToBookRatio: 55.3,
          priceToSalesRatio: 9.1,
          priceToFreeCashFlowRatio: 25.4,
        },
      ];

      vi.mocked(globalThis.fetch).mockResolvedValue({
        ok: true,
        json: async () => mockData,
      } as Response);

      const { fetchKeyMetrics } = await import('../../src/data/fmp.js');
      const result = await fetchKeyMetrics('AAPL', config);

      expect(result).toHaveLength(1);
      // Normalized field names
      expect(result[0].peRatio).toBe(35.2);
      expect(result[0].roic).toBe(0.65);
    });

    it('should handle nullable fields in key metrics', async () => {
      const mockData = [
        {
          date: '2024-09-28',
          symbol: 'AAPL',
        },
      ];

      vi.mocked(globalThis.fetch).mockResolvedValue({
        ok: true,
        json: async () => mockData,
      } as Response);

      const { fetchKeyMetrics } = await import('../../src/data/fmp.js');
      const result = await fetchKeyMetrics('AAPL', config);

      expect(result[0].peRatio).toBeNull();
      expect(result[0].roic).toBeNull();
    });
  });

  describe('fetchEarningsCalendar', () => {
    it('should return next earnings date as ISO string', async () => {
      const mockData = [
        {
          date: '2025-04-24',
          symbol: 'AAPL',
          epsActual: null,
          epsEstimated: 1.61,
          revenueActual: null,
          revenueEstimated: 94500000000,
        },
      ];

      vi.mocked(globalThis.fetch).mockResolvedValue({
        ok: true,
        json: async () => mockData,
      } as Response);

      const { fetchEarningsCalendar } = await import('../../src/data/fmp.js');
      const result = await fetchEarningsCalendar('AAPL', config);

      expect(result).toBe('2025-04-24');
    });

    it('should return null when no earnings found', async () => {
      vi.mocked(globalThis.fetch).mockResolvedValue({
        ok: true,
        json: async () => [],
      } as Response);

      const { fetchEarningsCalendar } = await import('../../src/data/fmp.js');
      const result = await fetchEarningsCalendar('AAPL', config);

      expect(result).toBeNull();
    });
  });

  describe('fetchInsiderTrades', () => {
    it('should parse valid FMP insider trade response with all fields', async () => {
      const mockData = [
        {
          symbol: 'AAPL',
          transactionDate: '2026-03-10',
          reportingName: 'Tim Cook CEO',
          transactionType: 'P-Purchase',
          securitiesTransacted: 5000,
          price: 185.50,
          securitiesOwned: 100000,
          acquistionOrDisposition: 'A',
          formType: '4',
          securityName: 'Common Stock',
        },
      ];

      vi.mocked(globalThis.fetch).mockResolvedValue({
        ok: true,
        json: async () => mockData,
      } as Response);

      const { fetchInsiderTrades } = await import('../../src/data/fmp.js');
      const result = await fetchInsiderTrades('AAPL', config);

      expect(result).toHaveLength(1);
      expect(result[0].symbol).toBe('AAPL');
      expect(result[0].transactionDate).toBe('2026-03-10');
      expect(result[0].reportingName).toBe('Tim Cook CEO');
      expect(result[0].transactionType).toBe('P-Purchase');
      expect(result[0].securitiesTransacted).toBe(5000);
      expect(result[0].price).toBe(185.50);
      expect(result[0].securitiesOwned).toBe(100000);
      expect(result[0].acquistionOrDisposition).toBe('A');
      expect(result[0].formType).toBe('4');
      expect(result[0].securityName).toBe('Common Stock');
    });

    it('should apply defaults for optional fields', async () => {
      const mockData = [
        {
          symbol: 'AAPL',
          transactionDate: '2026-03-10',
          reportingName: 'Tim Cook',
          transactionType: 'P-Purchase',
          securitiesTransacted: 1000,
        },
      ];

      vi.mocked(globalThis.fetch).mockResolvedValue({
        ok: true,
        json: async () => mockData,
      } as Response);

      const { fetchInsiderTrades } = await import('../../src/data/fmp.js');
      const result = await fetchInsiderTrades('AAPL', config);

      expect(result[0].price).toBe(0);
      expect(result[0].securitiesOwned).toBe(0);
      expect(result[0].acquistionOrDisposition).toBe('A');
      expect(result[0].formType).toBe('4');
      expect(result[0].securityName).toBe('Common Stock');
    });

    it('should call FMP /stable/insider-trading with correct URL', async () => {
      vi.mocked(globalThis.fetch).mockResolvedValue({
        ok: true,
        json: async () => [],
      } as Response);

      const { fetchInsiderTrades } = await import('../../src/data/fmp.js');
      await fetchInsiderTrades('MSFT', config);

      expect(vi.mocked(globalThis.fetch)).toHaveBeenCalledWith(
        expect.stringContaining('/stable/insider-trading?symbol=MSFT&limit=50'),
      );
    });

    it('should return empty array for ticker with no insider data', async () => {
      vi.mocked(globalThis.fetch).mockResolvedValue({
        ok: true,
        json: async () => [],
      } as Response);

      const { fetchInsiderTrades } = await import('../../src/data/fmp.js');
      const result = await fetchInsiderTrades('NODATA', config);

      expect(result).toEqual([]);
    });
  });

  describe('config', () => {
    it('should accept fmpApiKey in config', () => {
      const parsed = ConfigSchema.parse({
        api: { fmpApiKey: 'my-key' },
      });
      expect(parsed.api.fmpApiKey).toBe('my-key');
    });

    it('should accept finnhubApiKey in config', () => {
      const parsed = ConfigSchema.parse({
        api: { finnhubApiKey: 'hub-key' },
      });
      expect(parsed.api.finnhubApiKey).toBe('hub-key');
    });

    it('should default API keys to undefined', () => {
      const parsed = ConfigSchema.parse({});
      expect(parsed.api.fmpApiKey).toBeUndefined();
      expect(parsed.api.finnhubApiKey).toBeUndefined();
    });

    it('should still parse with empty config (backwards compatible)', () => {
      const parsed = ConfigSchema.parse({});
      expect(parsed.riskLimits.maxPositionPct).toBe(10);
      expect(parsed.scoringWeights.fundamental).toBe(0.3);
    });
  });
});
