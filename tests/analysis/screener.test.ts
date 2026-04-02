import { describe, it, expect, vi } from 'vitest';
import { screenTicker } from '../../src/analysis/screener.js';
import type { Config } from '../../src/config/schema.js';
import type { OHLCV } from '../../src/data/types.js';

vi.mock('../../src/data/yahoo.js', () => ({
  fetchDailyOHLCV: vi.fn(),
}));

function generateOHLCV(count: number, options: {
  basePrice?: number;
  trend?: 'up' | 'down' | 'flat';
} = {}): OHLCV[] {
  const { basePrice = 100, trend = 'up' } = options;
  const quotes: OHLCV[] = [];
  for (let i = 0; i < count; i++) {
    const trendFactor = trend === 'up' ? i * 0.1 : trend === 'down' ? -i * 0.1 : 0;
    const price = basePrice + trendFactor;
    quotes.push({
      date: new Date(2025, 0, 1 + i),
      open: price - 0.5,
      high: price + 1,
      low: price - 1,
      close: price,
      volume: 1000000,
    });
  }
  return quotes;
}

describe('screenTicker', () => {
  const config = {} as Config;

  it('should return null for insufficient data (< 201 bars)', async () => {
    const { fetchDailyOHLCV } = await import('../../src/data/yahoo.js');
    vi.mocked(fetchDailyOHLCV).mockResolvedValueOnce({
      quotes: generateOHLCV(100),
      meta: { currency: 'USD', symbol: 'TEST', exchangeTimezoneName: 'US/Eastern' },
    });

    const result = await screenTicker('TEST', 'Technology', config);
    expect(result).toBeNull();
  });

  it('should return ScreenResult with SMA200 for sufficient data', async () => {
    const { fetchDailyOHLCV } = await import('../../src/data/yahoo.js');
    vi.mocked(fetchDailyOHLCV).mockResolvedValueOnce({
      quotes: generateOHLCV(252, { basePrice: 50, trend: 'up' }),
      meta: { currency: 'USD', symbol: 'AAPL', exchangeTimezoneName: 'US/Eastern' },
    });

    const result = await screenTicker('AAPL', 'Technology', config);
    expect(result).not.toBeNull();
    expect(result!.ticker).toBe('AAPL');
    expect(result!.sma200).toBeGreaterThan(0);
    expect(typeof result!.aboveSma200).toBe('boolean');
  });

  it('should give higher momentum score when above SMA200 in uptrend', async () => {
    const { fetchDailyOHLCV } = await import('../../src/data/yahoo.js');

    // Strong uptrend — should be above SMA200
    vi.mocked(fetchDailyOHLCV).mockResolvedValueOnce({
      quotes: generateOHLCV(252, { basePrice: 50, trend: 'up' }),
      meta: { currency: 'USD', symbol: 'BULL', exchangeTimezoneName: 'US/Eastern' },
    });
    const bullResult = await screenTicker('BULL', 'Technology', config);

    // Downtrend — should be below SMA200
    vi.mocked(fetchDailyOHLCV).mockResolvedValueOnce({
      quotes: generateOHLCV(252, { basePrice: 150, trend: 'down' }),
      meta: { currency: 'USD', symbol: 'BEAR', exchangeTimezoneName: 'US/Eastern' },
    });
    const bearResult = await screenTicker('BEAR', 'Technology', config);

    expect(bullResult).not.toBeNull();
    expect(bearResult).not.toBeNull();
    // Uptrend stock should score higher
    expect(bullResult!.momentumScore).toBeGreaterThan(bearResult!.momentumScore);
    expect(bullResult!.aboveSma200).toBe(true);
    expect(bearResult!.aboveSma200).toBe(false);
  });

  it('should return null on fetch error', async () => {
    const { fetchDailyOHLCV } = await import('../../src/data/yahoo.js');
    vi.mocked(fetchDailyOHLCV).mockRejectedValueOnce(new Error('Network error'));

    const result = await screenTicker('FAIL', 'Technology', config);
    expect(result).toBeNull();
  });
});
