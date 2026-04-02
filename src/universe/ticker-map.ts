import type { UniverseStock } from '../analysis/types.js';

// ── Exchange suffix mapping for Yahoo Finance tickers ────────────────

export const EXCHANGE_SUFFIX: Readonly<Record<string, string>> = {
  XETRA: '.DE',
  EURONEXT: '.PA',
  SIX: '.SW',
  NYSE: '',
  NASDAQ: '',
};

/**
 * Convert a ticker + exchange pair to a Yahoo Finance compatible ticker.
 * If the ticker already contains a dot (e.g. 'SIE.DE'), it is returned as-is.
 * Unknown exchanges default to no suffix.
 */
export function toYahooTicker(ticker: string, exchange: string): string {
  if (ticker.includes('.')) {
    return ticker;
  }

  const suffix = EXCHANGE_SUFFIX[exchange] ?? '';
  return `${ticker}${suffix}`;
}

/**
 * Populate the yahooTicker field for each stock using exchange-based suffix mapping.
 * Returns a new array (does not mutate input).
 */
export function populateYahooTickers(stocks: readonly UniverseStock[]): UniverseStock[] {
  return stocks.map((stock) => ({
    ...stock,
    yahooTicker: toYahooTicker(stock.ticker, stock.exchange),
  }));
}
