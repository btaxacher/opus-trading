import { describe, it, expect, vi, beforeEach } from 'vitest';
import { fetchFredSeries, fetchCreditSpread, fetchYieldSpread10Y2Y, fetchFedFundsRate } from '../../src/data/fred.js';
import type { Config } from '../../src/config/schema.js';

// Mock cache to bypass file system
vi.mock('../../src/data/cache.js', () => ({
  getCached: vi.fn((_dir: string, _key: string, _ttl: number, fetcher: () => Promise<unknown>) => fetcher()),
  TTL: { PRICES: 900000, FUNDAMENTALS: 86400000, NEWS: 3600000, PERMANENT: Number.MAX_SAFE_INTEGER },
}));

const mockConfig: Config = {
  riskFreeRate: 0.035,
  riskLimits: { maxPositionPct: 10, maxSectorPct: 30, maxRiskPerTradePct: 2, maxGrossExposurePct: 90, drawdownCircuitBreakerPct: 10, monthlyLossLimitPct: 5, minCashReservePct: 20 },
  scoringWeights: { fundamental: 0.3, technical: 0.35, sentiment: 0.1, regime: 0.25 },
  api: {
    fredApiKey: 'test-fred-key',
    cacheTtl: { pricesMs: 900000, fundamentalsMs: 86400000, newsMs: 3600000, macroMs: 14400000 },
  },
  paths: { portfolio: 'state/portfolio.json', navHistory: 'state/nav-history.json', pendingOrders: 'state/pending-orders.json', tradeHistory: 'state/trade-history.json', cache: 'data/cache', journal: 'journal', trailingStops: 'state/trailing-stops.json' },
  alerting: { discord: { enabled: false }, telegram: { enabled: false }, deduplicationWindowMs: 1800000, fallbackPath: 'state/URGENT-ALERTS.md' },
  featureFlags: {},
};

const validResponse = {
  observations: [
    { date: '2026-03-17', value: '3.45' },
    { date: '2026-03-14', value: '3.52' },
    { date: '2026-03-13', value: '.' },
    { date: '2026-03-12', value: '3.60' },
  ],
};

beforeEach(() => {
  vi.restoreAllMocks();
});

describe('fetchFredSeries', () => {
  it('should fetch and parse FRED observations correctly', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({
      ok: true,
      json: () => Promise.resolve(validResponse),
    }));

    const result = await fetchFredSeries('T10Y2Y', mockConfig);

    expect(result).toHaveLength(3); // "." value filtered out
    expect(result[0]).toEqual({ date: '2026-03-17', value: 3.45 });
    expect(result[2]).toEqual({ date: '2026-03-12', value: 3.60 });
  });

  it('should construct correct URL with params', async () => {
    const mockFetch = vi.fn().mockResolvedValue({
      ok: true,
      json: () => Promise.resolve({ observations: [] }),
    });
    vi.stubGlobal('fetch', mockFetch);

    await fetchFredSeries('BAMLH0A0HYM2', mockConfig, 5);

    const url = mockFetch.mock.calls[0][0] as string;
    expect(url).toContain('series_id=BAMLH0A0HYM2');
    expect(url).toContain('api_key=test-fred-key');
    expect(url).toContain('file_type=json');
    expect(url).toContain('sort_order=desc');
    expect(url).toContain('limit=5');
  });

  it('should throw on API error', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({
      ok: false,
      status: 429,
    }));

    await expect(fetchFredSeries('T10Y2Y', mockConfig)).rejects.toThrow('FRED API error: 429');
  });

  it('should throw when fredApiKey is not configured', async () => {
    const noKeyConfig = { ...mockConfig, api: { ...mockConfig.api, fredApiKey: undefined } };
    await expect(fetchFredSeries('T10Y2Y', noKeyConfig)).rejects.toThrow('FRED_API_KEY not configured');
  });

  it('should filter out missing values (dot notation)', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({
      ok: true,
      json: () => Promise.resolve({
        observations: [
          { date: '2026-03-17', value: '.' },
          { date: '2026-03-16', value: '.' },
        ],
      }),
    }));

    const result = await fetchFredSeries('DFF', mockConfig);
    expect(result).toHaveLength(0);
  });
});

describe('fetchCreditSpread', () => {
  it('should return latest value on success', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({
      ok: true,
      json: () => Promise.resolve(validResponse),
    }));

    const result = await fetchCreditSpread(mockConfig);
    expect(result).toBe(3.45);
  });

  it('should return null on API failure', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: false, status: 500 }));

    const result = await fetchCreditSpread(mockConfig);
    expect(result).toBeNull();
  });

  it('should return null when no observations', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({
      ok: true,
      json: () => Promise.resolve({ observations: [] }),
    }));

    const result = await fetchCreditSpread(mockConfig);
    expect(result).toBeNull();
  });
});

describe('fetchYieldSpread10Y2Y', () => {
  it('should return latest value on success', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({
      ok: true,
      json: () => Promise.resolve({
        observations: [{ date: '2026-03-17', value: '0.42' }],
      }),
    }));

    const result = await fetchYieldSpread10Y2Y(mockConfig);
    expect(result).toBe(0.42);
  });

  it('should return null on failure', async () => {
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('Network error')));

    const result = await fetchYieldSpread10Y2Y(mockConfig);
    expect(result).toBeNull();
  });
});

describe('fetchFedFundsRate', () => {
  it('should return latest value on success', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({
      ok: true,
      json: () => Promise.resolve({
        observations: [{ date: '2026-03-17', value: '4.33' }],
      }),
    }));

    const result = await fetchFedFundsRate(mockConfig);
    expect(result).toBe(4.33);
  });
});
