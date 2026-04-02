import { describe, it, expect, vi, beforeEach } from 'vitest';

// Mock modules before importing
vi.mock('../../src/data/fmp.js', () => ({
  fetchScreener: vi.fn(),
}));

vi.mock('../../src/analysis/universe.js', () => ({
  loadUniverse: vi.fn(),
}));

import { discoverStocks, formatDiscoveryResults } from '../../src/universe/discover.js';
import { fetchScreener } from '../../src/data/fmp.js';
import { loadUniverse } from '../../src/analysis/universe.js';
import type { Config } from '../../src/config/schema.js';

const mockFetchScreener = vi.mocked(fetchScreener);
const mockLoadUniverse = vi.mocked(loadUniverse);

function makeConfig(): Config {
  return {
    api: { fmpApiKey: 'test-key', finnhubApiKey: '' },
    paths: {
      portfolio: 'state/portfolio.json',
      cache: '.cache',
      navHistory: 'state/nav-history.json',
      tradeHistory: 'state/trade-history.json',
      journal: 'journal',
      pendingOrders: 'state/pending-orders.json',
    },
    riskFreeRate: 0.035,
    scoring: {
      weights: { technical: 0.35, fundamental: 0.35, sentiment: 0.15, regime: 0.15 },
      minimumComposite: 65,
    },
    risk: {
      maxPositionPct: 10,
      maxSectorPct: 30,
      maxRiskPerTradePct: 2,
      maxCorrelatedPairs: 3,
      correlationThreshold: 0.7,
      drawdownCircuitBreakerPct: 10,
      monthlyLossLimitPct: 5,
      dailyLossPausePct: 3,
      dailyLossPauseHours: 48,
      minCashReservePct: 20,
    },
  } as Config;
}

function makeFMPScreenerResults() {
  return [
    {
      symbol: 'AAPL',
      companyName: 'Apple Inc.',
      marketCap: 3_000_000_000_000,
      sector: 'Technology',
      industry: 'Consumer Electronics',
      price: 190,
      volume: 50_000_000,
      exchange: 'NASDAQ',
      exchangeShortName: 'NASDAQ',
      country: 'US',
      isActivelyTrading: true,
    },
    {
      symbol: 'SAP',
      companyName: 'SAP SE',
      marketCap: 250_000_000_000,
      sector: 'Technology',
      industry: 'Software',
      price: 180,
      volume: 2_000_000,
      exchange: 'ETR',
      exchangeShortName: 'ETR',
      country: 'DE',
      isActivelyTrading: true,
    },
    {
      symbol: 'NESN',
      companyName: 'Nestle SA',
      marketCap: 300_000_000_000,
      sector: 'Consumer Defensive',
      industry: 'Food',
      price: 100,
      volume: 3_000_000,
      exchange: 'SWX',
      exchangeShortName: 'SWX',
      country: 'CH',
      isActivelyTrading: true,
    },
    {
      symbol: 'LVMH',
      companyName: 'LVMH Moet Hennessy',
      marketCap: 400_000_000_000,
      sector: 'Consumer Cyclical',
      industry: 'Luxury',
      price: 800,
      volume: 1_000_000,
      exchange: 'EPA',
      exchangeShortName: 'EPA',
      country: 'FR',
      isActivelyTrading: true,
    },
    {
      symbol: 'XYZ',
      companyName: 'Unknown Corp',
      marketCap: 10_000_000_000,
      sector: 'Unknown',
      industry: 'Unknown',
      price: 50,
      volume: 1_000_000,
      exchange: 'TSE',
      exchangeShortName: 'TSE',
      country: 'JP',
      isActivelyTrading: true,
    },
  ];
}

function makeUniverseFile() {
  return {
    lastUpdated: '2026-03-15',
    stocks: [
      { ticker: 'AAPL', name: 'Apple Inc.', sector: 'Technology', marketCapBln: 3000, avgVolume: 50000000, exchange: 'NASDAQ' },
      { ticker: 'MSFT', name: 'Microsoft', sector: 'Technology', marketCapBln: 2800, avgVolume: 30000000, exchange: 'NASDAQ' },
    ],
    wildcards: [],
  };
}

describe('discoverStocks', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('filters results to allowed exchanges only', async () => {
    mockFetchScreener.mockResolvedValue(makeFMPScreenerResults());
    mockLoadUniverse.mockResolvedValue(makeUniverseFile());

    const config = makeConfig();
    const result = await discoverStocks(config);

    // TSE (Tokyo) should be excluded
    const tickers = result.candidates.map((c) => c.ticker);
    expect(tickers).not.toContain('XYZ');
  });

  it('normalizes FMP exchange variants (ETR->XETRA, SWX->SIX, EPA->EURONEXT)', async () => {
    mockFetchScreener.mockResolvedValue(makeFMPScreenerResults());
    mockLoadUniverse.mockResolvedValue({
      lastUpdated: '2026-03-15',
      stocks: [],
      wildcards: [],
    });

    const config = makeConfig();
    const result = await discoverStocks(config);

    const sapCandidate = result.candidates.find((c) => c.ticker === 'SAP');
    expect(sapCandidate).toBeDefined();
    expect(sapCandidate!.exchange).toBe('XETRA');

    const nesnCandidate = result.candidates.find((c) => c.ticker === 'NESN');
    expect(nesnCandidate).toBeDefined();
    expect(nesnCandidate!.exchange).toBe('SIX');

    const lvmhCandidate = result.candidates.find((c) => c.ticker === 'LVMH');
    expect(lvmhCandidate).toBeDefined();
    expect(lvmhCandidate!.exchange).toBe('EURONEXT');
  });

  it('deduplicates against existing universe tickers (case-insensitive)', async () => {
    mockFetchScreener.mockResolvedValue(makeFMPScreenerResults());
    mockLoadUniverse.mockResolvedValue(makeUniverseFile());

    const config = makeConfig();
    const result = await discoverStocks(config);

    // AAPL is already in universe, should be excluded
    const tickers = result.candidates.map((c) => c.ticker);
    expect(tickers).not.toContain('AAPL');
  });

  it('converts marketCap from raw number to billions', async () => {
    mockFetchScreener.mockResolvedValue(makeFMPScreenerResults());
    mockLoadUniverse.mockResolvedValue({
      lastUpdated: '2026-03-15',
      stocks: [],
      wildcards: [],
    });

    const config = makeConfig();
    const result = await discoverStocks(config);

    const sapCandidate = result.candidates.find((c) => c.ticker === 'SAP');
    expect(sapCandidate).toBeDefined();
    expect(sapCandidate!.marketCapBln).toBeCloseTo(250, 0);
  });

  it('sorts results by market cap descending', async () => {
    mockFetchScreener.mockResolvedValue(makeFMPScreenerResults());
    mockLoadUniverse.mockResolvedValue({
      lastUpdated: '2026-03-15',
      stocks: [],
      wildcards: [],
    });

    const config = makeConfig();
    const result = await discoverStocks(config);

    for (let i = 1; i < result.candidates.length; i++) {
      expect(result.candidates[i - 1].marketCapBln).toBeGreaterThanOrEqual(
        result.candidates[i].marketCapBln,
      );
    }
  });

  it('returns totalScanned and filtered counts', async () => {
    mockFetchScreener.mockResolvedValue(makeFMPScreenerResults());
    mockLoadUniverse.mockResolvedValue(makeUniverseFile());

    const config = makeConfig();
    const result = await discoverStocks(config);

    expect(result.totalScanned).toBe(5);
    // 5 scanned, 1 rejected (TSE), 1 deduplicated (AAPL) = 3 candidates
    expect(result.filtered).toBe(2); // TSE + AAPL excluded by exchange/dedup
    expect(result.candidates.length).toBe(3);
  });

  it('handles empty screener results', async () => {
    mockFetchScreener.mockResolvedValue([]);
    mockLoadUniverse.mockResolvedValue(makeUniverseFile());

    const config = makeConfig();
    const result = await discoverStocks(config);

    expect(result.candidates).toHaveLength(0);
    expect(result.totalScanned).toBe(0);
  });
});

describe('formatDiscoveryResults', () => {
  it('produces readable table with summary line', () => {
    const result = {
      candidates: [
        { ticker: 'SAP', name: 'SAP SE', sector: 'Technology', marketCapBln: 250, avgVolume: 2_000_000, exchange: 'XETRA' },
        { ticker: 'NESN', name: 'Nestle SA', sector: 'Consumer Defensive', marketCapBln: 300, avgVolume: 3_000_000, exchange: 'SIX' },
      ] as const,
      totalScanned: 10,
      filtered: 8,
    };

    const output = formatDiscoveryResults(result);

    expect(output).toContain('SAP');
    expect(output).toContain('NESN');
    expect(output).toContain('Technology');
    expect(output).toContain('XETRA');
    expect(output).toContain('SIX');
    expect(output).toContain('2 new candidates');
  });

  it('shows "No new candidates found" for empty results', () => {
    const result = {
      candidates: [] as const,
      totalScanned: 10,
      filtered: 10,
    };

    const output = formatDiscoveryResults(result);
    expect(output).toContain('No new candidates found');
  });
});
