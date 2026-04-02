import { mkdir } from 'node:fs/promises';
import writeFileAtomic from 'write-file-atomic';
import path from 'node:path';
import type { JournalEntry } from './types.js';

// ── Types ──────────────────────────────────────────────────────────

export interface ReviewStats {
  readonly tradeCount: number;
  readonly wins: number;
  readonly losses: number;
  readonly winRate: number;
  readonly avgRMultiple: number;
  readonly totalPnl: number;
  readonly avgHoldingDays: number;
  readonly bestTrade: JournalEntry | null;
  readonly worstTrade: JournalEntry | null;
}

interface SectorAttribution {
  readonly sector: string;
  readonly trades: number;
  readonly winRate: number;
  readonly totalPnl: number;
}

// ── Helpers ────────────────────────────────────────────────────────

/**
 * Get ISO week number for a date string.
 */
export function getWeekNumber(dateStr: string): number {
  const date = new Date(dateStr);
  const d = new Date(Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()));
  // Set to nearest Thursday: current date + 4 - current day (Mon=1..Sun=7)
  const dayNum = d.getUTCDay() || 7;
  d.setUTCDate(d.getUTCDate() + 4 - dayNum);
  const yearStart = new Date(Date.UTC(d.getUTCFullYear(), 0, 1));
  return Math.ceil(((d.getTime() - yearStart.getTime()) / 86400000 + 1) / 7);
}

/**
 * Filter entries to those closed within the given date range.
 */
export function filterClosedInRange(
  entries: readonly JournalEntry[],
  startDate: string,
  endDate: string,
): JournalEntry[] {
  const start = new Date(startDate).getTime();
  const end = new Date(endDate).getTime();

  return entries.filter((entry) => {
    if (entry.status === 'open' || entry.closeDate === null) {
      return false;
    }
    const closeTime = new Date(entry.closeDate).getTime();
    return closeTime >= start && closeTime <= end;
  });
}

/**
 * Compute aggregate review statistics from closed entries.
 *
 * Handles zero entries gracefully (returns zeroes, no division errors).
 */
export function computeReviewStats(
  entries: readonly JournalEntry[],
): ReviewStats {
  const count = entries.length;

  if (count === 0) {
    return {
      tradeCount: 0,
      wins: 0,
      losses: 0,
      winRate: 0,
      avgRMultiple: 0,
      totalPnl: 0,
      avgHoldingDays: 0,
      bestTrade: null,
      worstTrade: null,
    };
  }

  const wins = entries.filter((e) => (e.pnl ?? 0) > 0).length;
  const losses = entries.filter((e) => (e.pnl ?? 0) < 0).length;
  const winRate = (wins / count) * 100;

  const rMultiples = entries.map((e) => e.rMultiple ?? 0);
  const avgRMultiple = rMultiples.reduce((sum, r) => sum + r, 0) / count;

  const totalPnl = entries.reduce((sum, e) => sum + (e.pnl ?? 0), 0);

  const holdingDays = entries.map((e) => e.actualHoldingDays ?? 0);
  const avgHoldingDays = holdingDays.reduce((sum, d) => sum + d, 0) / count;

  // Best/worst by R-multiple
  const sorted = [...entries].sort(
    (a, b) => (b.rMultiple ?? 0) - (a.rMultiple ?? 0),
  );
  const bestTrade = sorted[0];
  const worstTrade = sorted[sorted.length - 1];

  return {
    tradeCount: count,
    wins,
    losses,
    winRate,
    avgRMultiple,
    totalPnl,
    avgHoldingDays,
    bestTrade,
    worstTrade,
  };
}

// ── Formatting Helpers ─────────────────────────────────────────────

function formatNumber(n: number, decimals: number = 2): string {
  return n.toFixed(decimals);
}

function formatPnl(pnl: number): string {
  const sign = pnl >= 0 ? '+' : '';
  return `${sign}${formatNumber(pnl)}`;
}

function buildTradeTable(entries: readonly JournalEntry[]): string {
  const header = '| Ticker | Side | Entry | Exit | P&L | R-Multiple | Holding Days |';
  const separator = '|--------|------|-------|------|-----|------------|--------------|';

  const rows = entries.map((e) => {
    const exit = e.exitPrice !== null ? formatNumber(e.exitPrice) : '-';
    const pnl = e.pnl !== null ? formatPnl(e.pnl) : '-';
    const rMult = e.rMultiple !== null ? formatNumber(e.rMultiple) : '-';
    const days = e.actualHoldingDays !== null ? String(e.actualHoldingDays) : '-';
    return `| ${e.ticker} | ${e.side} | ${formatNumber(e.entryPrice)} | ${exit} | ${pnl} | ${rMult} | ${days} |`;
  });

  return [header, separator, ...rows].join('\n');
}

function buildSectorTable(attributions: readonly SectorAttribution[]): string {
  const header = '| Sector | Trades | Win Rate | P&L |';
  const separator = '|--------|--------|----------|-----|';

  const rows = attributions.map((a) =>
    `| ${a.sector} | ${a.trades} | ${formatNumber(a.winRate, 1)}% | ${formatPnl(a.totalPnl)} |`,
  );

  return [header, separator, ...rows].join('\n');
}

function computeSectorAttribution(
  entries: readonly JournalEntry[],
): SectorAttribution[] {
  const bySector = new Map<string, JournalEntry[]>();

  for (const entry of entries) {
    const sector = entry.sector || 'Unknown';
    const existing = bySector.get(sector) ?? [];
    bySector.set(sector, [...existing, entry]);
  }

  return Array.from(bySector.entries())
    .map(([sector, sectorEntries]) => {
      const wins = sectorEntries.filter((e) => (e.pnl ?? 0) > 0).length;
      const winRate = sectorEntries.length > 0
        ? (wins / sectorEntries.length) * 100
        : 0;
      const totalPnl = sectorEntries.reduce((sum, e) => sum + (e.pnl ?? 0), 0);

      return {
        sector,
        trades: sectorEntries.length,
        winRate,
        totalPnl,
      };
    })
    .sort((a, b) => b.totalPnl - a.totalPnl);
}

function computeSetupBreakdown(
  entries: readonly JournalEntry[],
): Array<{ setupType: string; trades: number; winRate: number; avgR: number }> {
  const bySetup = new Map<string, JournalEntry[]>();

  for (const entry of entries) {
    const setup = entry.setupType || 'unknown';
    const existing = bySetup.get(setup) ?? [];
    bySetup.set(setup, [...existing, entry]);
  }

  return Array.from(bySetup.entries())
    .map(([setupType, setupEntries]) => {
      const wins = setupEntries.filter((e) => (e.pnl ?? 0) > 0).length;
      const winRate = setupEntries.length > 0
        ? (wins / setupEntries.length) * 100
        : 0;
      const avgR = setupEntries.length > 0
        ? setupEntries.reduce((sum, e) => sum + (e.rMultiple ?? 0), 0) / setupEntries.length
        : 0;

      return { setupType, trades: setupEntries.length, winRate, avgR };
    })
    .sort((a, b) => b.trades - a.trades);
}

// ── Review Generators ──────────────────────────────────────────────

/**
 * Generate a weekly performance review as Markdown.
 *
 * Filters entries to those closed within [weekStart, weekEnd].
 * Returns "No trades closed this week" if none found.
 */
export function generateWeeklyReview(
  entries: readonly JournalEntry[],
  weekStart: string,
  weekEnd: string,
): string {
  const closed = filterClosedInRange(entries, weekStart, weekEnd);
  const weekNum = getWeekNumber(weekStart);
  const startDate = weekStart.slice(0, 10);
  const endDate = weekEnd.slice(0, 10);

  const lines: string[] = [
    `# Weekly Review W${weekNum} (${startDate} to ${endDate})`,
    '',
  ];

  if (closed.length === 0) {
    lines.push('No trades closed this week.');
    return lines.join('\n');
  }

  const stats = computeReviewStats(closed);

  lines.push(
    '## Summary',
    '',
    `| Metric | Value |`,
    `|--------|-------|`,
    `| Trades Closed | ${stats.tradeCount} |`,
    `| Win Rate: ${formatNumber(stats.winRate, 1)}% | ${stats.wins}W / ${stats.losses}L |`,
    `| Avg R-Multiple | ${formatNumber(stats.avgRMultiple)} |`,
    `| Total P&L | ${formatPnl(stats.totalPnl)} |`,
    `| Avg Holding Days | ${formatNumber(stats.avgHoldingDays, 1)} |`,
    '',
    '## Trades',
    '',
    buildTradeTable(closed),
    '',
  );

  return lines.join('\n');
}

/**
 * Generate a monthly performance review as Markdown.
 *
 * Filters entries to those closed within the given month.
 * Includes sector attribution, setup type breakdown, best/worst trades.
 */
export function generateMonthlyReview(
  entries: readonly JournalEntry[],
  year: number,
  month: number,
): string {
  const monthStr = String(month).padStart(2, '0');
  const startDate = `${year}-${monthStr}-01T00:00:00.000Z`;

  // Last day of month
  const nextMonth = new Date(Date.UTC(year, month, 1));
  const lastDay = new Date(nextMonth.getTime() - 1);
  const endDate = lastDay.toISOString();

  const closed = filterClosedInRange(entries, startDate, endDate);

  const lines: string[] = [
    `# Monthly Review ${year}-${monthStr}`,
    '',
  ];

  if (closed.length === 0) {
    lines.push('No trades closed this month.');
    return lines.join('\n');
  }

  const stats = computeReviewStats(closed);

  lines.push(
    '## Summary',
    '',
    `| Metric | Value |`,
    `|--------|-------|`,
    `| Trades Closed | ${stats.tradeCount} |`,
    `| Win Rate | ${formatNumber(stats.winRate, 1)}% |`,
    `| Avg R-Multiple | ${formatNumber(stats.avgRMultiple)} |`,
    `| Total P&L | ${formatPnl(stats.totalPnl)} |`,
    `| Avg Holding Days | ${formatNumber(stats.avgHoldingDays, 1)} |`,
    `| Best Trade | ${stats.bestTrade ? `${stats.bestTrade.ticker} (R: ${formatNumber(stats.bestTrade.rMultiple ?? 0)})` : '-'} |`,
    `| Worst Trade | ${stats.worstTrade ? `${stats.worstTrade.ticker} (R: ${formatNumber(stats.worstTrade.rMultiple ?? 0)})` : '-'} |`,
    '',
  );

  // Sector attribution
  const sectorAttrs = computeSectorAttribution(closed);
  lines.push(
    '## Sector Attribution',
    '',
    buildSectorTable(sectorAttrs),
    '',
  );

  // Setup type breakdown
  const setupBreakdown = computeSetupBreakdown(closed);
  lines.push(
    '## Setup Type Breakdown',
    '',
    '| Setup | Trades | Win Rate | Avg R |',
    '|-------|--------|----------|-------|',
    ...setupBreakdown.map((s) =>
      `| ${s.setupType} | ${s.trades} | ${formatNumber(s.winRate, 1)}% | ${formatNumber(s.avgR)} |`,
    ),
    '',
  );

  // Per-trade details
  lines.push(
    '## Trades',
    '',
    buildTradeTable(closed),
    '',
  );

  return lines.join('\n');
}

// ── File I/O ───────────────────────────────────────────────────────

/**
 * Write a review Markdown file to {journalDir}/reviews/{filename}.
 *
 * Creates the reviews directory if it does not exist.
 */
export async function writeReview(
  journalDir: string,
  filename: string,
  content: string,
): Promise<void> {
  const reviewsDir = path.join(journalDir, 'reviews');
  await mkdir(reviewsDir, { recursive: true });

  const filePath = path.join(reviewsDir, filename);
  await writeFileAtomic(filePath, content);
}
