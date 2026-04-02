import { readFile, readdir, mkdir } from 'node:fs/promises';
import writeFileAtomic from 'write-file-atomic';
import path from 'node:path';
import { JournalEntrySchema, type JournalEntry } from './types.js';
import type { TradeRecord } from '../portfolio/execution.js';
import type { Scorecard } from '../decision/types.js';

// ── R-Multiple ──────────────────────────────────────────────────────

/**
 * Compute R-multiple: (exit - entry) / (entry - stop).
 *
 * Returns 0 when risk is zero (stop === entry) to avoid division by zero.
 */
export function computeRMultiple(
  entry: number,
  exit: number,
  stop: number,
): number {
  const risk = entry - stop;
  if (risk === 0) {
    return 0;
  }
  return (exit - entry) / risk;
}

// ── Create Open Entry ───────────────────────────────────────────────

/**
 * Create an open journal entry from a BUY trade and optional scorecard.
 *
 * When scorecard is null, all score fields degrade to null and
 * setupType defaults to 'manual'.
 */
export function createOpenEntry(
  trade: TradeRecord,
  scorecard: Scorecard | null,
): JournalEntry {
  const hasScorecard = scorecard !== null;

  const setupType = hasScorecard && scorecard.technical.patterns.length > 0
    ? scorecard.technical.patterns[0].name
    : 'manual';

  const thesis = hasScorecard
    ? `Composite ${scorecard.compositeScore.decision} (${scorecard.compositeScore.total})`
    : null;

  return {
    id: crypto.randomUUID(),
    ticker: trade.ticker,
    sector: trade.sector,
    side: 'LONG',
    shares: trade.shares,
    openDate: trade.timestamp,
    closeDate: null,
    entryPrice: trade.price,
    exitPrice: null,
    stopLoss: hasScorecard ? scorecard.stopLoss : null,
    targetPrice: hasScorecard ? scorecard.targetPrice : null,

    compositeScore: hasScorecard ? scorecard.compositeScore.total : null,
    technicalScore: hasScorecard ? scorecard.technical.score.total : null,
    fundamentalScore: hasScorecard && scorecard.fundamental
      ? scorecard.fundamental.score.total
      : null,
    sentimentScore: hasScorecard && scorecard.sentiment
      ? scorecard.sentiment.score
      : null,
    regimeScore: hasScorecard ? scorecard.regimeScore : null,

    regime: null,
    setupType,
    thesis,
    expectedHoldingDays: hasScorecard ? 10 : null,
    actualHoldingDays: null,

    pnl: null,
    pnlPct: null,
    rMultiple: null,
    slippage: trade.slippage ?? null,

    status: 'open',
  };
}

// ── Close Entry ─────────────────────────────────────────────────────

/**
 * Close (or partial-close) a journal entry with a SELL trade.
 *
 * Full close: sellTrade.shares === openEntry.shares -> status 'closed'
 * Partial close: sellTrade.shares < openEntry.shares -> status 'partial-close'
 *
 * Computes P&L, pnlPct, R-multiple, and actual holding days.
 */
export function closeEntry(
  openEntry: Readonly<JournalEntry>,
  sellTrade: TradeRecord,
): JournalEntry {
  const isPartial = sellTrade.shares < openEntry.shares;
  const sharesSold = sellTrade.shares;

  const pnl = (sellTrade.price - openEntry.entryPrice) * sharesSold;
  const pnlPct = ((sellTrade.price - openEntry.entryPrice) / openEntry.entryPrice) * 100;

  const rMultiple = openEntry.stopLoss !== null
    ? computeRMultiple(openEntry.entryPrice, sellTrade.price, openEntry.stopLoss)
    : null;

  const openDate = new Date(openEntry.openDate);
  const closeDate = new Date(sellTrade.timestamp);
  const actualHoldingDays = Math.round(
    (closeDate.getTime() - openDate.getTime()) / (1000 * 60 * 60 * 24),
  );

  return {
    ...openEntry,
    shares: sharesSold,
    closeDate: sellTrade.timestamp,
    exitPrice: sellTrade.price,
    pnl,
    pnlPct,
    rMultiple,
    actualHoldingDays,
    slippage: sellTrade.slippage ?? openEntry.slippage,
    status: isPartial ? 'partial-close' : 'closed',
  };
}

// ── File I/O ────────────────────────────────────────────────────────

const TRADES_DIR = 'trades';

/**
 * Write a journal entry as individual JSON file.
 *
 * Creates journal/trades/ directory if it does not exist.
 */
export async function writeJournalEntry(
  journalDir: string,
  entry: JournalEntry,
): Promise<void> {
  const tradesDir = path.join(journalDir, TRADES_DIR);
  await mkdir(tradesDir, { recursive: true });

  const filePath = path.join(tradesDir, `${entry.id}.json`);
  const content = JSON.stringify(entry, null, 2);
  await writeFileAtomic(filePath, content);
}

/**
 * Read a journal entry from a JSON file and validate with Zod.
 */
export async function readJournalEntry(
  filePath: string,
): Promise<JournalEntry> {
  const raw = await readFile(filePath, 'utf-8');
  const parsed: unknown = JSON.parse(raw);
  return JournalEntrySchema.parse(parsed);
}

/**
 * Find the first open journal entry for a given ticker.
 *
 * Returns null if no open entry exists or directory is empty/missing.
 */
export async function findOpenEntry(
  journalDir: string,
  ticker: string,
): Promise<JournalEntry | null> {
  const tradesDir = path.join(journalDir, TRADES_DIR);

  let files: string[];
  try {
    files = await readdir(tradesDir);
  } catch (error: unknown) {
    if (
      error instanceof Error &&
      'code' in error &&
      (error as NodeJS.ErrnoException).code === 'ENOENT'
    ) {
      return null;
    }
    throw error;
  }

  const jsonFiles = files.filter((f) => f.endsWith('.json'));

  for (const file of jsonFiles) {
    const filePath = path.join(tradesDir, file);
    try {
      const entry = await readJournalEntry(filePath);
      if (entry.ticker === ticker && entry.status === 'open') {
        return entry;
      }
    } catch {
      // Skip invalid files
      continue;
    }
  }

  return null;
}

/**
 * List all journal entries sorted by openDate descending.
 *
 * Returns empty array if directory does not exist.
 */
export async function listJournalEntries(
  journalDir: string,
): Promise<JournalEntry[]> {
  const tradesDir = path.join(journalDir, TRADES_DIR);

  let files: string[];
  try {
    files = await readdir(tradesDir);
  } catch (error: unknown) {
    if (
      error instanceof Error &&
      'code' in error &&
      (error as NodeJS.ErrnoException).code === 'ENOENT'
    ) {
      return [];
    }
    throw error;
  }

  const jsonFiles = files.filter((f) => f.endsWith('.json'));

  const entries = await Promise.all(
    jsonFiles.map(async (file) => {
      const filePath = path.join(tradesDir, file);
      try {
        return await readJournalEntry(filePath);
      } catch {
        return null;
      }
    }),
  );

  const validEntries = entries.filter(
    (e): e is JournalEntry => e !== null,
  );

  // Sort by openDate descending
  return validEntries.sort(
    (a, b) => new Date(b.openDate).getTime() - new Date(a.openDate).getTime(),
  );
}
