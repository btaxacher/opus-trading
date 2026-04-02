import { fetchScreener } from '../data/fmp.js';
import { loadUniverse } from '../analysis/universe.js';
import type { Config } from '../config/schema.js';
import type { FMPScreenerResult } from '../data/fmp.js';

// ── Types ───────────────────────────────────────────────────────────

export interface DiscoveryCandidate {
  readonly ticker: string;
  readonly name: string;
  readonly sector: string;
  readonly marketCapBln: number;
  readonly avgVolume: number;
  readonly exchange: string;
}

export interface DiscoveryResult {
  readonly candidates: readonly DiscoveryCandidate[];
  readonly totalScanned: number;
  readonly filtered: number;
}

// ── Exchange Filtering ──────────────────────────────────────────────

const ALLOWED_EXCHANGES: ReadonlySet<string> = new Set([
  'NYSE',
  'NASDAQ',
  'XETRA',
  'EURONEXT',
  'SIX',
]);

const FMP_EXCHANGE_MAP: Readonly<Record<string, string>> = {
  ETR: 'XETRA',
  EPA: 'EURONEXT',
  SWX: 'SIX',
};

function normalizeExchange(raw: string): string {
  const upper = raw.toUpperCase();
  return FMP_EXCHANGE_MAP[upper] ?? upper;
}

function isAllowedExchange(exchange: string): boolean {
  return ALLOWED_EXCHANGES.has(normalizeExchange(exchange));
}

// ── Discovery Logic ─────────────────────────────────────────────────

function toCandidate(item: FMPScreenerResult): DiscoveryCandidate {
  const exchange = item.exchangeShortName || item.exchange || '';
  return Object.freeze({
    ticker: item.symbol,
    name: item.companyName,
    sector: item.sector ?? 'Unknown',
    marketCapBln: Math.round((item.marketCap / 1e9) * 100) / 100,
    avgVolume: item.volume ?? 0,
    exchange: normalizeExchange(exchange),
  });
}

export async function discoverStocks(config: Config): Promise<DiscoveryResult> {
  const screenerResults = await fetchScreener(config, {
    marketCapMoreThan: 5_000_000_000,
    volumeMoreThan: 500_000,
    limit: 200,
  });

  const totalScanned = screenerResults.length;

  // Filter by allowed exchanges
  const exchangeFiltered = screenerResults.filter((item) => {
    const exchange = item.exchangeShortName || item.exchange || '';
    return isAllowedExchange(exchange);
  });

  // Load existing universe for deduplication
  let existingTickers: ReadonlySet<string>;
  try {
    const universe = await loadUniverse();
    const allTickers = [
      ...universe.stocks.map((s) => s.ticker.toUpperCase()),
      ...universe.wildcards.map((s) => s.ticker.toUpperCase()),
    ];
    existingTickers = new Set(allTickers);
  } catch {
    existingTickers = new Set();
  }

  // Deduplicate against existing universe
  const deduplicated = exchangeFiltered.filter(
    (item) => !existingTickers.has(item.symbol.toUpperCase()),
  );

  const filtered = totalScanned - deduplicated.length;

  // Convert to candidates and sort by market cap descending
  const candidates = deduplicated
    .map(toCandidate)
    .sort((a, b) => b.marketCapBln - a.marketCapBln);

  return Object.freeze({
    candidates: Object.freeze(candidates),
    totalScanned,
    filtered,
  });
}

// ── Formatting ──────────────────────────────────────────────────────

function padRight(str: string, len: number): string {
  return str.length >= len ? str.slice(0, len) : str + ' '.repeat(len - str.length);
}

function padLeft(str: string, len: number): string {
  return str.length >= len ? str : ' '.repeat(len - str.length) + str;
}

export function formatDiscoveryResults(result: DiscoveryResult): string {
  if (result.candidates.length === 0) {
    return `No new candidates found (scanned ${result.totalScanned}, all filtered)`;
  }

  const lines: string[] = [];

  lines.push(
    `Found ${result.candidates.length} new candidates (scanned ${result.totalScanned}, filtered ${result.filtered})`,
  );
  lines.push('');

  // Table header
  const header = [
    padRight('Ticker', 8),
    padRight('Name', 30),
    padRight('Sector', 22),
    padLeft('Mkt Cap (B)', 12),
    padLeft('Volume', 12),
    padRight('Exchange', 10),
  ].join(' ');

  const separator = '-'.repeat(header.length);

  lines.push(header);
  lines.push(separator);

  for (const c of result.candidates) {
    const row = [
      padRight(c.ticker, 8),
      padRight(c.name.slice(0, 30), 30),
      padRight(c.sector.slice(0, 22), 22),
      padLeft(c.marketCapBln.toFixed(1), 12),
      padLeft(c.avgVolume.toLocaleString('en-US'), 12),
      padRight(c.exchange, 10),
    ].join(' ');
    lines.push(row);
  }

  return lines.join('\n');
}
