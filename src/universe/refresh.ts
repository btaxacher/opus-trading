import { writeFile } from 'node:fs/promises';
import { fetchQuoteForRefresh } from '../data/yahoo.js';
import { toYahooTicker } from './ticker-map.js';
import type { Config } from '../config/schema.js';
import type { UniverseFile, UniverseStock } from '../analysis/types.js';

// ── Types ────────────────────────────────────────────────────────────

export interface StockChange {
  readonly ticker: string;
  readonly oldMarketCapBln: number;
  readonly newMarketCapBln: number;
  readonly marketCapDeltaPct: number;
  readonly oldAvgVolume: number;
  readonly newAvgVolume: number;
  readonly volumeDeltaPct: number;
}

export interface DelistedCandidate {
  readonly ticker: string;
  readonly error: string;
}

export interface UniverseDiff {
  readonly changed: readonly StockChange[];
  readonly potentiallyDelisted: readonly DelistedCandidate[];
  readonly unchangedCount: number;
}

// ── Constants ────────────────────────────────────────────────────────

const MS_PER_DAY = 24 * 60 * 60 * 1000;
const MARKET_CAP_THRESHOLD_PCT = 5;
const VOLUME_THRESHOLD_PCT = 10;
const BATCH_SIZE = 5;
const BLN = 1_000_000_000;

// ── Staleness ────────────────────────────────────────────────────────

/**
 * Check whether the universe data is stale (older than thresholdDays).
 * Returns a warning string if stale, null if fresh.
 */
export function checkStaleness(
  lastUpdated: string,
  thresholdDays: number = 30,
): string | null {
  const updatedDate = new Date(lastUpdated);
  const now = new Date();
  const ageDays = Math.floor((now.getTime() - updatedDate.getTime()) / MS_PER_DAY);

  if (ageDays > thresholdDays) {
    return `Warning: universe.json is ${ageDays} days old (last updated: ${lastUpdated}). Run 'refresh-universe' to update.`;
  }

  return null;
}

// ── Batched Quote Fetching ───────────────────────────────────────────

interface QuoteResult {
  readonly ticker: string;
  readonly marketCapBln: number;
  readonly avgVolume: number;
  readonly error?: undefined;
}

interface QuoteError {
  readonly ticker: string;
  readonly error: string;
  readonly marketCapBln?: undefined;
  readonly avgVolume?: undefined;
}

type BatchResult = QuoteResult | QuoteError;

async function fetchBatch(
  tickers: readonly string[],
  yahooTickers: readonly string[],
  config: Config,
): Promise<readonly BatchResult[]> {
  const results = await Promise.all(
    tickers.map(async (ticker, i) => {
      const yahooTicker = yahooTickers[i];
      try {
        const quote = await fetchQuoteForRefresh(yahooTicker, config);
        return {
          ticker,
          marketCapBln: Math.round((quote.marketCap / BLN) * 100) / 100,
          avgVolume: quote.averageDailyVolume3Month,
        } as QuoteResult;
      } catch (err: unknown) {
        const msg = err instanceof Error ? err.message : 'Unknown error';
        return { ticker, error: msg } as QuoteError;
      }
    }),
  );
  return results;
}

// ── Diff Computation ─────────────────────────────────────────────────

function percentDelta(oldVal: number, newVal: number): number {
  if (oldVal === 0) return newVal === 0 ? 0 : 100;
  return Math.round(((newVal - oldVal) / oldVal) * 10000) / 100;
}

export async function computeRefreshDiff(
  universe: UniverseFile,
  config: Config,
): Promise<UniverseDiff> {
  const allStocks: readonly UniverseStock[] = [...universe.stocks, ...universe.wildcards];
  const tickers = allStocks.map((s) => s.ticker);
  const yahooTickers = allStocks.map((s) => s.yahooTicker ?? toYahooTicker(s.ticker, s.exchange));

  // Fetch in batches
  const allResults: BatchResult[] = [];
  for (let i = 0; i < tickers.length; i += BATCH_SIZE) {
    const batchTickers = tickers.slice(i, i + BATCH_SIZE);
    const batchYahoo = yahooTickers.slice(i, i + BATCH_SIZE);
    const batchResults = await fetchBatch(batchTickers, batchYahoo, config);
    allResults.push(...batchResults);
  }

  // Compute diff
  const changed: StockChange[] = [];
  const potentiallyDelisted: DelistedCandidate[] = [];
  let unchangedCount = 0;

  for (const result of allResults) {
    if (result.error !== undefined) {
      potentiallyDelisted.push({ ticker: result.ticker, error: result.error });
      continue;
    }

    const stock = allStocks.find((s) => s.ticker === result.ticker);
    if (!stock) continue;

    const capDelta = Math.abs(percentDelta(stock.marketCapBln, result.marketCapBln));
    const volDelta = Math.abs(percentDelta(stock.avgVolume, result.avgVolume));

    if (capDelta >= MARKET_CAP_THRESHOLD_PCT || volDelta >= VOLUME_THRESHOLD_PCT) {
      changed.push({
        ticker: result.ticker,
        oldMarketCapBln: stock.marketCapBln,
        newMarketCapBln: result.marketCapBln,
        marketCapDeltaPct: percentDelta(stock.marketCapBln, result.marketCapBln),
        oldAvgVolume: stock.avgVolume,
        newAvgVolume: result.avgVolume,
        volumeDeltaPct: percentDelta(stock.avgVolume, result.avgVolume),
      });
    } else {
      unchangedCount++;
    }
  }

  return { changed, potentiallyDelisted, unchangedCount };
}

// ── Apply ────────────────────────────────────────────────────────────

export async function applyRefresh(
  universePath: string,
  universe: UniverseFile,
  diff: UniverseDiff,
): Promise<void> {
  // Build lookup of changes
  const changeMap = new Map(diff.changed.map((c) => [c.ticker, c]));

  const updatedStocks = universe.stocks.map((stock) => {
    const change = changeMap.get(stock.ticker);
    if (!change) return stock;
    return {
      ...stock,
      marketCapBln: change.newMarketCapBln,
      avgVolume: change.newAvgVolume,
    };
  });

  const updatedWildcards = universe.wildcards.map((stock) => {
    const change = changeMap.get(stock.ticker);
    if (!change) return stock;
    return {
      ...stock,
      marketCapBln: change.newMarketCapBln,
      avgVolume: change.newAvgVolume,
    };
  });

  const updated: UniverseFile = {
    lastUpdated: new Date().toISOString().slice(0, 10),
    stocks: updatedStocks,
    wildcards: updatedWildcards,
  };

  await writeFile(universePath, JSON.stringify(updated, null, 2));
}

// ── Format ───────────────────────────────────────────────────────────

function padRight(str: string, len: number): string {
  return str.length >= len ? str : str + ' '.repeat(len - str.length);
}

function padLeft(str: string, len: number): string {
  return str.length >= len ? str : ' '.repeat(len - str.length) + str;
}

function formatNumber(n: number): string {
  if (Math.abs(n) >= 1_000_000) {
    return `${(n / 1_000_000).toFixed(1)}M`;
  }
  if (Math.abs(n) >= 1_000) {
    return `${(n / 1_000).toFixed(0)}K`;
  }
  return n.toString();
}

export function formatUniverseDiff(diff: UniverseDiff): string {
  const lines: string[] = [];

  if (diff.changed.length === 0 && diff.potentiallyDelisted.length === 0) {
    lines.push(`No significant changes detected. ${diff.unchangedCount} tickers unchanged.`);
    return lines.join('\n');
  }

  if (diff.changed.length > 0) {
    lines.push('=== Market Cap / Volume Changes ===');
    lines.push('');
    lines.push(
      `${padRight('Ticker', 10)} ${padLeft('Old Cap(B)', 12)} ${padLeft('New Cap(B)', 12)} ${padLeft('Delta%', 8)} ${padLeft('Old Vol', 10)} ${padLeft('New Vol', 10)} ${padLeft('Delta%', 8)}`,
    );
    lines.push('-'.repeat(72));

    for (const c of diff.changed) {
      lines.push(
        `${padRight(c.ticker, 10)} ${padLeft(c.oldMarketCapBln.toString(), 12)} ${padLeft(c.newMarketCapBln.toString(), 12)} ${padLeft((c.marketCapDeltaPct > 0 ? '+' : '') + c.marketCapDeltaPct.toFixed(1) + '%', 8)} ${padLeft(formatNumber(c.oldAvgVolume), 10)} ${padLeft(formatNumber(c.newAvgVolume), 10)} ${padLeft((c.volumeDeltaPct > 0 ? '+' : '') + c.volumeDeltaPct.toFixed(1) + '%', 8)}`,
      );
    }
    lines.push('');
  }

  if (diff.potentiallyDelisted.length > 0) {
    lines.push('=== Potentially Delisted (fetch failed) ===');
    lines.push('');
    for (const d of diff.potentiallyDelisted) {
      lines.push(`  ${d.ticker}: ${d.error}`);
    }
    lines.push('');
  }

  lines.push(`${diff.unchangedCount} tickers unchanged.`);
  lines.push(`${diff.changed.length} tickers with significant changes.`);
  if (diff.potentiallyDelisted.length > 0) {
    lines.push(`${diff.potentiallyDelisted.length} tickers potentially delisted.`);
  }

  return lines.join('\n');
}
