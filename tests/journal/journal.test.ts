import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { mkdtemp, rm, readdir } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import type { TradeRecord } from '../../src/portfolio/execution.js';
import type { Scorecard } from '../../src/decision/types.js';
import type { TechnicalResult } from '../../src/analysis/types.js';
import {
  computeRMultiple,
  createOpenEntry,
  closeEntry,
  writeJournalEntry,
  readJournalEntry,
  findOpenEntry,
  listJournalEntries,
} from '../../src/journal/journal.js';
import { JournalEntrySchema, type JournalEntry } from '../../src/journal/types.js';

// ── Helpers ────────────────────────────────────────────────────────

function makeTrade(overrides: Partial<TradeRecord> = {}): TradeRecord {
  return {
    id: '00000000-0000-0000-0000-000000000001',
    ticker: 'AAPL',
    side: 'BUY',
    shares: 10,
    price: 150,
    sector: 'Technology',
    timestamp: '2026-03-10T10:00:00Z',
    ...overrides,
  };
}

function makeScorecard(overrides: Partial<Scorecard> = {}): Scorecard {
  return {
    ticker: 'AAPL',
    sector: 'Technology',
    compositeScore: {
      total: 72,
      components: { technical: 80, fundamental: 65, sentiment: 60, regime: 70 },
      weights: { fundamental: 0.3, technical: 0.35, sentiment: 0.1, regime: 0.25 },
      decision: 'go',
    },
    technical: {
      ticker: 'AAPL',
      indicators: {
        sma20: 148,
        sma50: 145,
        sma200: 140,
        rsi: 55,
        macd: { macdLine: 1.5, signalLine: 1.0, histogram: 0.5 },
        atr: 3.0,
      },
      patterns: [
        {
          name: 'pullback-to-sma',
          confidence: 0.8,
          entry: 150,
          stopLoss: 140,
          target: 180,
          riskRewardRatio: 3.0,
        },
      ],
      score: { total: 80, trendAlignment: 85, momentum: 75, setupQuality: 80, riskReward: 80 },
      bestEntry: 150,
      bestStopLoss: 140,
      bestTarget: 180,
      bestRiskRewardRatio: 3.0,
    } as TechnicalResult,
    fundamental: null,
    sentiment: null,
    regimeScore: 70,
    entryPrice: 150,
    stopLoss: 140,
    targetPrice: 180,
    riskRewardRatio: 3.0,
    recommendedShares: 10,
    positionValue: 1500,
    riskAmount: 100,
    entryVetoed: false,
    redFlags: [],
    nextEarningsDate: null,
    ...overrides,
  };
}

// ── computeRMultiple ───────────────────────────────────────────────

describe('computeRMultiple', () => {
  it('computes positive R-multiple for winning trade', () => {
    // entry=150, exit=180, stop=140 => (180-150)/(150-140) = 30/10 = 3.0
    expect(computeRMultiple(150, 180, 140)).toBe(3.0);
  });

  it('computes negative R-multiple for losing trade', () => {
    // entry=150, exit=135, stop=140 => (135-150)/(150-140) = -15/10 = -1.5
    expect(computeRMultiple(150, 135, 140)).toBe(-1.5);
  });

  it('returns 0 when stop equals entry (zero risk guard)', () => {
    expect(computeRMultiple(150, 180, 150)).toBe(0);
  });
});

// ── createOpenEntry ────────────────────────────────────────────────

describe('createOpenEntry', () => {
  it('creates an open entry with scorecard data', () => {
    const trade = makeTrade();
    const scorecard = makeScorecard();
    const entry = createOpenEntry(trade, scorecard);

    expect(entry.status).toBe('open');
    expect(entry.ticker).toBe('AAPL');
    expect(entry.sector).toBe('Technology');
    expect(entry.entryPrice).toBe(150);
    expect(entry.shares).toBe(10);
    expect(entry.stopLoss).toBe(140);
    expect(entry.targetPrice).toBe(180);
    expect(entry.compositeScore).toBe(72);
    expect(entry.technicalScore).toBe(80);
    expect(entry.regimeScore).toBe(70);
    expect(entry.setupType).toBe('pullback-to-sma');
    expect(entry.side).toBe('LONG');

    // P&L fields should be null for open entry
    expect(entry.exitPrice).toBeNull();
    expect(entry.closeDate).toBeNull();
    expect(entry.pnl).toBeNull();
    expect(entry.pnlPct).toBeNull();
    expect(entry.rMultiple).toBeNull();
    expect(entry.actualHoldingDays).toBeNull();

    // Should be valid according to schema
    expect(() => JournalEntrySchema.parse(entry)).not.toThrow();
  });

  it('creates an open entry with null scorecard (graceful degradation)', () => {
    const trade = makeTrade();
    const entry = createOpenEntry(trade, null);

    expect(entry.status).toBe('open');
    expect(entry.ticker).toBe('AAPL');
    expect(entry.compositeScore).toBeNull();
    expect(entry.technicalScore).toBeNull();
    expect(entry.fundamentalScore).toBeNull();
    expect(entry.sentimentScore).toBeNull();
    expect(entry.regimeScore).toBeNull();
    expect(entry.stopLoss).toBeNull();
    expect(entry.targetPrice).toBeNull();
    expect(entry.setupType).toBe('manual');

    // Should still be valid
    expect(() => JournalEntrySchema.parse(entry)).not.toThrow();
  });
});

// ── closeEntry ─────────────────────────────────────────────────────

describe('closeEntry', () => {
  it('closes an open entry with P&L and R-multiple', () => {
    const trade = makeTrade();
    const scorecard = makeScorecard();
    const openEntry = createOpenEntry(trade, scorecard);

    const sellTrade = makeTrade({
      id: '00000000-0000-0000-0000-000000000002',
      side: 'SELL',
      price: 180,
      shares: 10,
      timestamp: '2026-03-20T10:00:00Z',
    });

    const closed = closeEntry(openEntry, sellTrade);

    expect(closed.status).toBe('closed');
    expect(closed.exitPrice).toBe(180);
    expect(closed.pnl).toBe(300); // (180 - 150) * 10
    expect(closed.pnlPct).toBeCloseTo(20); // (180-150)/150 * 100
    expect(closed.rMultiple).toBe(3.0); // (180-150)/(150-140)
    expect(closed.actualHoldingDays).toBe(10); // March 10 to March 20
    expect(closed.closeDate).toBe('2026-03-20T10:00:00Z');

    expect(() => JournalEntrySchema.parse(closed)).not.toThrow();
  });

  it('handles partial sell with proportional P&L', () => {
    const trade = makeTrade({ shares: 20 });
    const scorecard = makeScorecard();
    const openEntry = createOpenEntry(trade, scorecard);

    const sellTrade = makeTrade({
      id: '00000000-0000-0000-0000-000000000003',
      side: 'SELL',
      price: 170,
      shares: 10, // selling half
      timestamp: '2026-03-15T10:00:00Z',
    });

    const partialClose = closeEntry(openEntry, sellTrade);

    expect(partialClose.status).toBe('partial-close');
    expect(partialClose.shares).toBe(10); // shares sold
    expect(partialClose.pnl).toBe(200); // (170 - 150) * 10
    expect(partialClose.pnlPct).toBeCloseTo(13.333, 2); // (170-150)/150 * 100
  });

  it('closes entry with null stopLoss (zero risk guard on R-multiple)', () => {
    const trade = makeTrade();
    const openEntry = createOpenEntry(trade, null); // null scorecard => null stopLoss

    const sellTrade = makeTrade({
      id: '00000000-0000-0000-0000-000000000004',
      side: 'SELL',
      price: 170,
      shares: 10,
      timestamp: '2026-03-15T10:00:00Z',
    });

    const closed = closeEntry(openEntry, sellTrade);
    expect(closed.rMultiple).toBeNull(); // can't compute without stopLoss
  });
});

// ── File I/O ───────────────────────────────────────────────────────

describe('File I/O', () => {
  let tmpDir: string;

  beforeEach(async () => {
    tmpDir = await mkdtemp(path.join(tmpdir(), 'journal-test-'));
  });

  afterEach(async () => {
    await rm(tmpDir, { recursive: true, force: true });
  });

  it('writeJournalEntry writes and readJournalEntry reads back', async () => {
    const trade = makeTrade();
    const entry = createOpenEntry(trade, makeScorecard());

    await writeJournalEntry(tmpDir, entry);
    const read = await readJournalEntry(path.join(tmpDir, 'trades', `${entry.id}.json`));

    expect(read).toEqual(entry);
  });

  it('findOpenEntry returns matching open entry', async () => {
    const trade = makeTrade();
    const entry = createOpenEntry(trade, makeScorecard());
    await writeJournalEntry(tmpDir, entry);

    const found = await findOpenEntry(tmpDir, 'AAPL');
    expect(found).not.toBeNull();
    expect(found!.ticker).toBe('AAPL');
    expect(found!.status).toBe('open');
  });

  it('findOpenEntry returns null for non-existing ticker', async () => {
    const trade = makeTrade();
    const entry = createOpenEntry(trade, makeScorecard());
    await writeJournalEntry(tmpDir, entry);

    const found = await findOpenEntry(tmpDir, 'MSFT');
    expect(found).toBeNull();
  });

  it('findOpenEntry returns null for empty directory', async () => {
    const found = await findOpenEntry(tmpDir, 'AAPL');
    expect(found).toBeNull();
  });

  it('listJournalEntries returns all entries sorted by openDate desc', async () => {
    const entry1 = createOpenEntry(
      makeTrade({ timestamp: '2026-03-01T10:00:00Z' }),
      makeScorecard(),
    );
    const entry2 = createOpenEntry(
      makeTrade({
        id: '00000000-0000-0000-0000-000000000005',
        ticker: 'MSFT',
        timestamp: '2026-03-10T10:00:00Z',
      }),
      makeScorecard({ ticker: 'MSFT' }),
    );

    await writeJournalEntry(tmpDir, entry1);
    await writeJournalEntry(tmpDir, entry2);

    const entries = await listJournalEntries(tmpDir);
    expect(entries).toHaveLength(2);
    // Most recent first
    expect(entries[0].openDate >= entries[1].openDate).toBe(true);
  });

  it('listJournalEntries returns empty array for missing directory', async () => {
    const entries = await listJournalEntries(path.join(tmpDir, 'nonexistent'));
    expect(entries).toEqual([]);
  });
});
