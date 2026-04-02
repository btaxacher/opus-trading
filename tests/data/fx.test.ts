import { describe, it, expect, vi } from 'vitest';
import { convertUSDtoEUR, fetchEURUSD } from '../../src/data/fx.js';
import type { Config } from '../../src/config/schema.js';

describe('convertUSDtoEUR', () => {
  it('should convert USD to EUR by dividing by EURUSD rate', () => {
    expect(convertUSDtoEUR(108, 1.08)).toBe(100);
  });

  it('should return 0 when usdAmount is 0', () => {
    expect(convertUSDtoEUR(0, 1.08)).toBe(0);
  });

  it('should throw when eurusdRate is 0', () => {
    expect(() => convertUSDtoEUR(100, 0)).toThrow();
  });

  it('should throw when eurusdRate is negative', () => {
    expect(() => convertUSDtoEUR(100, -1.08)).toThrow();
  });

  it('should handle fractional conversions correctly', () => {
    // 50 USD / 1.25 = 40 EUR
    expect(convertUSDtoEUR(50, 1.25)).toBe(40);
  });
});

describe('fetchEURUSD', () => {
  it('should return FXRate with rate and timestamp from yahoo quote', async () => {
    const mockQuote = {
      regularMarketPrice: 1.085,
      regularMarketTime: new Date('2026-03-14T16:00:00.000Z'),
      symbol: 'EURUSD=X',
    };

    const { fetchQuote } = await import('../../src/data/yahoo.js');
    vi.mocked(fetchQuote).mockResolvedValueOnce(mockQuote);

    const config = {} as Config;
    const result = await fetchEURUSD(config);

    expect(result.rate).toBe(1.085);
    expect(result.timestamp).toEqual(new Date('2026-03-14T16:00:00.000Z'));
  });

  it('should throw when rate is below sanity minimum (0.70)', async () => {
    const { fetchQuote } = await import('../../src/data/yahoo.js');
    vi.mocked(fetchQuote).mockResolvedValueOnce({
      regularMarketPrice: 0.001,
      regularMarketTime: new Date(),
      symbol: 'EURUSD=X',
    });

    await expect(fetchEURUSD({} as Config)).rejects.toThrow('outside sanity bounds');
  });

  it('should throw when rate is above sanity maximum (1.80)', async () => {
    const { fetchQuote } = await import('../../src/data/yahoo.js');
    vi.mocked(fetchQuote).mockResolvedValueOnce({
      regularMarketPrice: 999,
      regularMarketTime: new Date(),
      symbol: 'EURUSD=X',
    });

    await expect(fetchEURUSD({} as Config)).rejects.toThrow('outside sanity bounds');
  });

  it('should accept rates at boundary values', async () => {
    const { fetchQuote } = await import('../../src/data/yahoo.js');
    vi.mocked(fetchQuote).mockResolvedValueOnce({
      regularMarketPrice: 0.70,
      regularMarketTime: new Date('2026-03-14T16:00:00.000Z'),
      symbol: 'EURUSD=X',
    });

    const result = await fetchEURUSD({} as Config);
    expect(result.rate).toBe(0.70);
  });
});

vi.mock('../../src/data/yahoo.js', () => ({
  fetchQuote: vi.fn(),
}));
