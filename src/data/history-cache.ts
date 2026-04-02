/**
 * Historical OHLCV data cache for backtesting.
 *
 * Downloads 5-year daily OHLCV data via yahoo-finance2 and permanently caches
 * it on disk. Designed for bulk download of the entire universe.
 */

import YahooFinance from 'yahoo-finance2';
import { ChartResultSchema, type ChartResult } from './types.js';
import { getCached, clearCache, TTL } from './cache.js';
import { readFile } from 'node:fs/promises';
import path from 'node:path';

function cacheKey(ticker: string): string {
  return `history-5y-${ticker}`;
}

function fiveYearsAgo(): Date {
  const d = new Date();
  d.setFullYear(d.getFullYear() - 5);
  return d;
}

function filterNullQuotes(raw: unknown): unknown[] {
  const data = raw as { quotes: unknown[] };
  return data.quotes.filter((q: unknown) => {
    const rec = q as Record<string, unknown>;
    return rec.open != null && rec.close != null;
  });
}

/**
 * Fetch and permanently cache 5-year OHLCV data for a single ticker.
 *
 * @param ticker - Stock ticker symbol
 * @param cacheDir - Directory for cache files
 * @param force - If true, clears existing cache before fetching
 */
export async function cacheTickerHistory(
  ticker: string,
  cacheDir: string,
  force?: boolean,
): Promise<ChartResult> {
  const key = cacheKey(ticker);

  if (force) {
    await clearCache(cacheDir, key);
  }

  return getCached(cacheDir, key, TTL.PERMANENT, async () => {
    const yf = new YahooFinance();
    const raw = await yf.chart(ticker, {
      period1: fiveYearsAgo(),
      interval: '1d',
    });

    const filtered = {
      ...raw,
      quotes: filterNullQuotes(raw),
    };

    return ChartResultSchema.parse(filtered);
  });
}

/**
 * Load cached history for a ticker without triggering a fetch.
 *
 * @returns Cached ChartResult or null if not cached
 */
export async function loadCachedHistory(
  ticker: string,
  cacheDir: string,
): Promise<ChartResult | null> {
  const key = cacheKey(ticker);
  const filePath = path.join(cacheDir, `${key}.json`);

  try {
    const raw = await readFile(filePath, 'utf-8');
    const entry = JSON.parse(raw) as { data: unknown; cachedAt: number; ttlMs: number };
    return entry.data as ChartResult;
  } catch {
    return null;
  }
}

/**
 * Bulk-download and cache history for all tickers with controlled concurrency.
 *
 * Processes tickers in batches of 3 with 500ms delay between batches.
 * Individual ticker failures are collected, not thrown.
 *
 * @param tickers - Array of ticker symbols
 * @param cacheDir - Directory for cache files
 * @param onProgress - Optional callback for progress reporting
 * @param force - If true, re-downloads all tickers
 */
export async function cacheAllHistory(
  tickers: readonly string[],
  cacheDir: string,
  onProgress?: (ticker: string, index: number, total: number) => void,
  force?: boolean,
): Promise<{ readonly cached: number; readonly failed: readonly string[] }> {
  const total = tickers.length;
  const failed: string[] = [];
  let cached = 0;

  const concurrency = 3;

  for (let batchStart = 0; batchStart < total; batchStart += concurrency) {
    const batch = tickers.slice(batchStart, batchStart + concurrency);

    const results = await Promise.allSettled(
      batch.map(async (ticker, batchIndex) => {
        const globalIndex = batchStart + batchIndex;
        await cacheTickerHistory(ticker, cacheDir, force);
        onProgress?.(ticker, globalIndex, total);
        return ticker;
      }),
    );

    for (let i = 0; i < results.length; i++) {
      const result = results[i];
      if (result.status === 'fulfilled') {
        cached++;
      } else {
        const globalIndex = batchStart + i;
        failed.push(batch[i]);
        // Still report progress for failed tickers
        onProgress?.(batch[i], globalIndex, total);
      }
    }

    // 500ms delay between batches (skip after last batch)
    if (batchStart + concurrency < total) {
      await new Promise(resolve => setTimeout(resolve, 500));
    }
  }

  return { cached, failed };
}
