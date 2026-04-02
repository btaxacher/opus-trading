/**
 * Universe screener — quick technical pre-filter for all universe stocks.
 *
 * Fetches price data for each ticker, computes quick indicators (RSI, SMA trend),
 * and ranks by a momentum score. This avoids full scoring (which calls FMP/Finnhub)
 * for stocks with no technical setup.
 */

import { fetchDailyOHLCV } from '../data/yahoo.js';
import { computeRSI, computeSMA } from './indicators.js';
import type { Config } from '../config/schema.js';
import type { OHLCV } from '../data/types.js';

export interface ScreenResult {
  readonly ticker: string;
  readonly sector: string;
  readonly price: number;
  readonly rsi14: number;
  readonly sma20: number;
  readonly sma50: number;
  readonly sma200: number;
  readonly trendUp: boolean;
  readonly aboveSma50: boolean;
  readonly aboveSma200: boolean;
  readonly momentumScore: number;
  readonly signal: 'STRONG' | 'MODERATE' | 'WEAK' | 'OVERSOLD';
}

function computeQuickIndicators(quotes: readonly OHLCV[]): {
  price: number;
  rsi14: number;
  sma20: number;
  sma50: number;
  sma200: number;
} | null {
  if (quotes.length < 201) return null;

  const closes = quotes.map((q) => q.close);
  const rsiValues = computeRSI(closes, 14);
  const sma20Values = computeSMA(closes, 20);
  const sma50Values = computeSMA(closes, 50);
  const sma200Values = computeSMA(closes, 200);

  if (rsiValues.length === 0 || sma20Values.length === 0 || sma50Values.length === 0 || sma200Values.length === 0) {
    return null;
  }

  return {
    price: closes[closes.length - 1],
    rsi14: rsiValues[rsiValues.length - 1],
    sma20: sma20Values[sma20Values.length - 1],
    sma50: sma50Values[sma50Values.length - 1],
    sma200: sma200Values[sma200Values.length - 1],
  };
}

function computeMomentumScore(
  price: number,
  rsi14: number,
  sma20: number,
  sma50: number,
  sma200: number,
): number {
  let score = 0;

  // Long-term structural uptrend: price above SMA200 and SMA50 above SMA200
  if (price > sma200 && sma50 > sma200) score += 15;

  // Trend: SMA20 > SMA50 (uptrend)
  if (sma20 > sma50) score += 30;

  // Price above SMA50
  if (price > sma50) score += 20;

  // Price above SMA20
  if (price > sma20) score += 10;

  // RSI momentum (40-70 is ideal buying zone)
  if (rsi14 >= 40 && rsi14 <= 70) score += 25;
  else if (rsi14 < 30) score += 15; // Oversold bounce potential
  else if (rsi14 > 70) score += 5; // Overbought risk

  // Price distance from SMA50 (closer = better pullback entry)
  const distFromSMA50 = (price - sma50) / sma50;
  if (distFromSMA50 > 0 && distFromSMA50 < 0.05) score += 15; // Near SMA50 support
  else if (distFromSMA50 >= 0.05 && distFromSMA50 < 0.15) score += 10;

  return Math.min(score, 115);
}

function classifySignal(momentumScore: number, rsi14: number): ScreenResult['signal'] {
  if (rsi14 < 30) return 'OVERSOLD';
  if (momentumScore >= 70) return 'STRONG';
  if (momentumScore >= 45) return 'MODERATE';
  return 'WEAK';
}

export async function screenTicker(
  ticker: string,
  sector: string,
  config: Config,
): Promise<ScreenResult | null> {
  try {
    const data = await fetchDailyOHLCV(ticker, config);
    const indicators = computeQuickIndicators(data.quotes);

    if (indicators === null) return null;

    const { price, rsi14, sma20, sma50, sma200 } = indicators;
    const trendUp = sma20 > sma50;
    const aboveSma50 = price > sma50;
    const aboveSma200 = price > sma200;
    const momentumScore = computeMomentumScore(price, rsi14, sma20, sma50, sma200);
    const signal = classifySignal(momentumScore, rsi14);

    return {
      ticker,
      sector,
      price,
      rsi14,
      sma20,
      sma50,
      sma200,
      trendUp,
      aboveSma50,
      aboveSma200,
      momentumScore,
      signal,
    };
  } catch {
    return null;
  }
}

export async function screenUniverse(
  stocks: readonly { readonly ticker: string; readonly sector: string }[],
  config: Config,
  concurrency = 5,
): Promise<readonly ScreenResult[]> {
  const results: ScreenResult[] = [];

  // Process in batches to avoid overwhelming Yahoo Finance
  for (let i = 0; i < stocks.length; i += concurrency) {
    const batch = stocks.slice(i, i + concurrency);
    const batchResults = await Promise.all(
      batch.map((s) => screenTicker(s.ticker, s.sector, config)),
    );

    for (const result of batchResults) {
      if (result !== null) {
        results.push(result);
      }
    }
  }

  // Sort by momentum score descending
  return results.sort((a, b) => b.momentumScore - a.momentumScore);
}
