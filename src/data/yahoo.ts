import YahooFinance from 'yahoo-finance2';
import { ChartResultSchema, QuoteSchema, RefreshQuoteSchema, type ChartResult, type Quote, type RefreshQuote } from './types.js';
import { getCached, TTL } from './cache.js';
import type { Config } from '../config/schema.js';

function getErrorMessage(error: unknown): string {
  if (error instanceof Error) {
    return error.message;
  }
  return 'Unknown error';
}

export async function fetchDailyOHLCV(
  ticker: string,
  config: Config,
): Promise<ChartResult> {
  const cacheDir = config.paths.cache;
  const cacheKey = `chart-${ticker}`;

  return getCached(cacheDir, cacheKey, TTL.PRICES, async () => {
    try {
      const yf = new YahooFinance();
      const oneYearAgo = new Date();
      oneYearAgo.setFullYear(oneYearAgo.getFullYear() - 1);

      const raw = await yf.chart(ticker, {
        period1: oneYearAgo,
        interval: '1d',
      });

      // Yahoo returns null OHLCV on holidays/halted days — filter them out
      const filtered = {
        ...raw,
        quotes: (raw as { quotes: unknown[] }).quotes.filter(
          (q: unknown) => {
            const rec = q as Record<string, unknown>;
            return rec.open != null && rec.close != null;
          },
        ),
      };
      return ChartResultSchema.parse(filtered);
    } catch (error: unknown) {
      throw new Error(`Failed to fetch OHLCV for ${ticker}: ${getErrorMessage(error)}`);
    }
  });
}

export async function fetchQuote(
  ticker: string,
  config: Config,
): Promise<Quote> {
  const cacheDir = config.paths.cache;
  const cacheKey = `quote-${ticker}`;

  return getCached(cacheDir, cacheKey, TTL.PRICES, async () => {
    try {
      const yf = new YahooFinance();
      const raw = await yf.quote(ticker);

      return QuoteSchema.parse(raw);
    } catch (error: unknown) {
      throw new Error(`Failed to fetch quote for ${ticker}: ${getErrorMessage(error)}`);
    }
  });
}

/**
 * Fetch extended quote data for universe refresh (includes marketCap and volume).
 * Separate from fetchQuote to avoid breaking the existing QuoteSchema contract.
 */
export async function fetchQuoteForRefresh(
  ticker: string,
  config: Config,
): Promise<RefreshQuote> {
  const cacheDir = config.paths.cache;
  const cacheKey = `refresh-quote-${ticker}`;

  return getCached(cacheDir, cacheKey, TTL.PRICES, async () => {
    try {
      const yf = new YahooFinance();
      const raw = await yf.quote(ticker);

      return RefreshQuoteSchema.parse(raw);
    } catch (error: unknown) {
      throw new Error(`Failed to fetch refresh quote for ${ticker}: ${getErrorMessage(error)}`);
    }
  });
}
