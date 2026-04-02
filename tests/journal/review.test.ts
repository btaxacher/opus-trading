import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import type { JournalEntry } from '../../src/journal/types.js';
import {
  filterClosedInRange,
  computeReviewStats,
  generateWeeklyReview,
  generateMonthlyReview,
  writeReview,
  getWeekNumber,
} from '../../src/journal/review.js';

// ── Test Fixtures ──────────────────────────────────────────────────

function makeEntry(overrides: Partial<JournalEntry>): JournalEntry {
  return {
    id: crypto.randomUUID(),
    ticker: 'AAPL',
    sector: 'Technology',
    side: 'LONG',
    shares: 100,
    openDate: '2026-03-01T10:00:00.000Z',
    closeDate: '2026-03-10T16:00:00.000Z',
    entryPrice: 150,
    exitPrice: 160,
    stopLoss: 145,
    targetPrice: 170,
    compositeScore: 75,
    technicalScore: 80,
    fundamentalScore: 70,
    sentimentScore: 65,
    regimeScore: 85,
    regime: 'BULLISH',
    setupType: 'pullback',
    thesis: 'Composite BUY (75)',
    expectedHoldingDays: 10,
    actualHoldingDays: 9,
    pnl: 1000,
    pnlPct: 6.67,
    rMultiple: 2.0,
    slippage: 0.05,
    status: 'closed',
    ...overrides,
  };
}

const winEntry1 = makeEntry({
  ticker: 'AAPL',
  sector: 'Technology',
  closeDate: '2026-03-10T16:00:00.000Z',
  pnl: 1000,
  pnlPct: 6.67,
  rMultiple: 2.0,
  actualHoldingDays: 9,
  setupType: 'pullback',
});

const winEntry2 = makeEntry({
  ticker: 'MSFT',
  sector: 'Technology',
  closeDate: '2026-03-11T16:00:00.000Z',
  pnl: 500,
  pnlPct: 3.33,
  rMultiple: 1.5,
  actualHoldingDays: 5,
  setupType: 'breakout',
});

const lossEntry1 = makeEntry({
  ticker: 'XOM',
  sector: 'Energy',
  closeDate: '2026-03-12T16:00:00.000Z',
  pnl: -300,
  pnlPct: -2.0,
  rMultiple: -1.0,
  actualHoldingDays: 3,
  setupType: 'pullback',
});

const winEntry3 = makeEntry({
  ticker: 'CVX',
  sector: 'Energy',
  closeDate: '2026-03-08T16:00:00.000Z',
  pnl: 200,
  pnlPct: 1.5,
  rMultiple: 0.8,
  actualHoldingDays: 7,
  setupType: 'breakout',
});

const openEntry = makeEntry({
  ticker: 'GOOGL',
  sector: 'Technology',
  status: 'open',
  closeDate: null,
  exitPrice: null,
  pnl: null,
  pnlPct: null,
  rMultiple: null,
  actualHoldingDays: null,
});

// ── getWeekNumber ──────────────────────────────────────────────────

describe('getWeekNumber', () => {
  it('returns correct ISO week number', () => {
    // 2026-01-01 is a Thursday -> ISO week 1
    expect(getWeekNumber('2026-01-01')).toBe(1);
    // 2026-03-09 is a Monday -> ISO week 11
    expect(getWeekNumber('2026-03-09')).toBe(11);
  });
});

// ── filterClosedInRange ────────────────────────────────────────────

describe('filterClosedInRange', () => {
  const allEntries = [winEntry1, winEntry2, lossEntry1, winEntry3, openEntry];

  it('filters closed entries within date range', () => {
    const result = filterClosedInRange(
      allEntries,
      '2026-03-09T00:00:00.000Z',
      '2026-03-15T23:59:59.999Z',
    );
    // winEntry1 closeDate 03-10, winEntry2 03-11, lossEntry1 03-12 are in range
    // winEntry3 03-08 is before range, openEntry has no closeDate
    expect(result).toHaveLength(3);
    expect(result.map((e) => e.ticker).sort()).toEqual(['AAPL', 'MSFT', 'XOM']);
  });

  it('excludes open entries', () => {
    const result = filterClosedInRange(
      allEntries,
      '2026-01-01T00:00:00.000Z',
      '2026-12-31T23:59:59.999Z',
    );
    expect(result.every((e) => e.status === 'closed')).toBe(true);
    expect(result).toHaveLength(4);
  });

  it('returns empty array when no entries in range', () => {
    const result = filterClosedInRange(
      allEntries,
      '2025-01-01T00:00:00.000Z',
      '2025-12-31T23:59:59.999Z',
    );
    expect(result).toHaveLength(0);
  });
});

// ── computeReviewStats ─────────────────────────────────────────────

describe('computeReviewStats', () => {
  it('computes stats for mixed wins and losses', () => {
    const entries = [winEntry1, winEntry2, lossEntry1];
    const stats = computeReviewStats(entries);

    expect(stats.tradeCount).toBe(3);
    expect(stats.wins).toBe(2);
    expect(stats.losses).toBe(1);
    expect(stats.winRate).toBeCloseTo(66.67, 1);
    expect(stats.avgRMultiple).toBeCloseTo((2.0 + 1.5 - 1.0) / 3, 2);
    expect(stats.totalPnl).toBeCloseTo(1200, 0);
    expect(stats.avgHoldingDays).toBeCloseTo((9 + 5 + 3) / 3, 1);
    expect(stats.bestTrade?.ticker).toBe('AAPL');
    expect(stats.worstTrade?.ticker).toBe('XOM');
  });

  it('handles empty entries without division errors', () => {
    const stats = computeReviewStats([]);

    expect(stats.tradeCount).toBe(0);
    expect(stats.wins).toBe(0);
    expect(stats.losses).toBe(0);
    expect(stats.winRate).toBe(0);
    expect(stats.avgRMultiple).toBe(0);
    expect(stats.totalPnl).toBe(0);
    expect(stats.avgHoldingDays).toBe(0);
    expect(stats.bestTrade).toBeNull();
    expect(stats.worstTrade).toBeNull();
  });

  it('handles all wins correctly', () => {
    const stats = computeReviewStats([winEntry1, winEntry2]);
    expect(stats.winRate).toBeCloseTo(100, 0);
    expect(stats.losses).toBe(0);
  });
});

// ── generateWeeklyReview ───────────────────────────────────────────

describe('generateWeeklyReview', () => {
  it('generates Markdown with stats for closed entries', () => {
    const entries = [winEntry1, winEntry2, lossEntry1, openEntry];
    const md = generateWeeklyReview(
      entries,
      '2026-03-09T00:00:00.000Z',
      '2026-03-15T23:59:59.999Z',
    );

    expect(md).toContain('Weekly Review');
    expect(md).toContain('Win Rate: 66.7%');
    expect(md).toContain('AAPL');
    expect(md).toContain('MSFT');
    expect(md).toContain('XOM');
    // Avg R-multiple
    expect(md).toContain('Avg R-Multiple');
    // Total P&L
    expect(md).toContain('Total P&L');
    // Per-trade table headers
    expect(md).toContain('Ticker');
    expect(md).toContain('P&L');
  });

  it('handles zero closed entries', () => {
    const md = generateWeeklyReview(
      [openEntry],
      '2026-03-09T00:00:00.000Z',
      '2026-03-15T23:59:59.999Z',
    );

    expect(md).toContain('No trades closed this week');
  });
});

// ── generateMonthlyReview ──────────────────────────────────────────

describe('generateMonthlyReview', () => {
  it('generates Markdown with sector attribution for 2 sectors', () => {
    const entries = [winEntry1, winEntry2, lossEntry1, winEntry3, openEntry];
    const md = generateMonthlyReview(entries, 2026, 3);

    expect(md).toContain('Monthly Review');
    expect(md).toContain('Technology');
    expect(md).toContain('Energy');
    // Sector attribution table
    expect(md).toContain('Sector');
    expect(md).toContain('Trades');
    // Best/worst trade
    expect(md).toContain('Best Trade');
    expect(md).toContain('Worst Trade');
    // Avg holding days
    expect(md).toContain('Avg Holding Days');
    // Setup type breakdown
    expect(md).toContain('pullback');
    expect(md).toContain('breakout');
  });

  it('handles zero trades in month gracefully', () => {
    const md = generateMonthlyReview([openEntry], 2026, 3);
    expect(md).toContain('No trades closed');
  });
});

// ── writeReview ────────────────────────────────────────────────────

describe('writeReview', () => {
  // Use dynamic import to mock fs
  vi.mock('write-file-atomic', () => ({
    default: vi.fn().mockResolvedValue(undefined),
  }));

  vi.mock('node:fs/promises', async () => {
    const actual = await vi.importActual('node:fs/promises');
    return {
      ...actual,
      mkdir: vi.fn().mockResolvedValue(undefined),
    };
  });

  it('writes review file to reviews directory', async () => {
    const { default: writeFileAtomic } = await import('write-file-atomic');
    const { mkdir } = await import('node:fs/promises');

    await writeReview('journal', 'weekly-2026-W12.md', '# Review');

    expect(mkdir).toHaveBeenCalledWith(
      expect.stringContaining('reviews'),
      { recursive: true },
    );
    expect(writeFileAtomic).toHaveBeenCalledWith(
      expect.stringContaining('weekly-2026-W12.md'),
      '# Review',
    );
  });
});
