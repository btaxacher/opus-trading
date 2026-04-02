import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { mkdir, rm, readFile } from 'node:fs/promises';
import path from 'node:path';
import {
  wilsonLowerBound,
  extractPatterns,
  readLearnings,
  writeLearnings,
  groupBy,
  type LearningRule,
} from '../../src/journal/learning.js';
import type { JournalEntry } from '../../src/journal/types.js';

// ── Helpers ──────────────────────────────────────────────────────────

function makeFakeEntry(overrides: Partial<JournalEntry> = {}): JournalEntry {
  return {
    id: crypto.randomUUID(),
    ticker: 'AAPL',
    sector: 'Technology',
    side: 'LONG',
    shares: 10,
    openDate: '2026-01-01T10:00:00Z',
    closeDate: '2026-01-10T10:00:00Z',
    entryPrice: 100,
    exitPrice: 110,
    stopLoss: 95,
    targetPrice: 120,
    compositeScore: 75,
    technicalScore: 70,
    fundamentalScore: 65,
    sentimentScore: 60,
    regimeScore: 80,
    regime: 'BULL_QUIET',
    setupType: 'pullback',
    thesis: 'Test thesis',
    expectedHoldingDays: 10,
    actualHoldingDays: 9,
    pnl: 100,
    pnlPct: 10,
    rMultiple: 2.0,
    slippage: 0.1,
    status: 'closed',
    ...overrides,
  };
}

function makeClosedEntries(
  count: number,
  overrides: Partial<JournalEntry> = {},
): readonly JournalEntry[] {
  const entries: JournalEntry[] = [];
  for (let i = 0; i < count; i++) {
    const isWin = i % 3 !== 0; // ~66% win rate
    entries.push(
      makeFakeEntry({
        pnl: isWin ? 100 + i : -(50 + i),
        rMultiple: isWin ? 1.5 + i * 0.1 : -(0.5 + i * 0.05),
        ...overrides,
      }),
    );
  }
  return entries;
}

// ── Tests ────────────────────────────────────────────────────────────

describe('wilsonLowerBound', () => {
  it('returns ~0.531 for 15 wins out of 20', () => {
    const result = wilsonLowerBound(15, 20);
    expect(result).toBeCloseTo(0.531, 2);
  });

  it('returns ~0.112 for 5 wins out of 20', () => {
    const result = wilsonLowerBound(5, 20);
    expect(result).toBeCloseTo(0.112, 2);
  });

  it('returns 0 for zero trades', () => {
    expect(wilsonLowerBound(0, 0)).toBe(0);
  });

  it('returns 0 for 0 wins out of 10', () => {
    const result = wilsonLowerBound(0, 10);
    expect(result).toBeGreaterThanOrEqual(0);
    expect(result).toBeLessThan(0.05);
  });
});

describe('groupBy', () => {
  it('groups items by key function', () => {
    const items = [
      { name: 'a', cat: 'x' },
      { name: 'b', cat: 'y' },
      { name: 'c', cat: 'x' },
    ];
    const result = groupBy(items, (i) => i.cat);
    expect(Object.keys(result)).toHaveLength(2);
    expect(result['x']).toHaveLength(2);
    expect(result['y']).toHaveLength(1);
  });

  it('returns empty object for empty array', () => {
    const result = groupBy([], () => 'key');
    expect(result).toEqual({});
  });
});

describe('extractPatterns', () => {
  it('produces rules for setupType with 25 closed trades', () => {
    const entries = makeClosedEntries(25, { setupType: 'pullback' });
    const rules = extractPatterns(entries);

    const setupRules = rules.filter(
      (r) => r.category === 'setup_type' && r.key === 'pullback',
    );
    expect(setupRules.length).toBeGreaterThanOrEqual(2); // win_rate + avg_r_multiple
    expect(setupRules.some((r) => r.metric === 'win_rate')).toBe(true);
    expect(setupRules.some((r) => r.metric === 'avg_r_multiple')).toBe(true);
  });

  it('skips setupType with only 15 trades (below 20 minimum)', () => {
    const entries = makeClosedEntries(15, { setupType: 'breakout' });
    const rules = extractPatterns(entries);

    const breakoutRules = rules.filter(
      (r) => r.category === 'setup_type' && r.key === 'breakout',
    );
    expect(breakoutRules).toHaveLength(0);
  });

  it('groups by setup_type, regime, and sector independently', () => {
    const entries = makeClosedEntries(25, {
      setupType: 'pullback',
      regime: 'BULL_QUIET',
      sector: 'Technology',
    });
    const rules = extractPatterns(entries);

    const categories = [...new Set(rules.map((r) => r.category))];
    expect(categories).toContain('setup_type');
    expect(categories).toContain('regime');
    expect(categories).toContain('sector');
  });

  it('assigns high confidence when Wilson lower bound > 0.5', () => {
    // 40 entries with 80% win rate -> Wilson LB should be > 0.5
    const entries: JournalEntry[] = [];
    for (let i = 0; i < 40; i++) {
      const isWin = i % 5 !== 0; // 80% win rate (32/40)
      entries.push(
        makeFakeEntry({
          setupType: 'pullback',
          pnl: isWin ? 100 : -50,
          rMultiple: isWin ? 1.5 : -0.5,
        }),
      );
    }
    const rules = extractPatterns(entries);

    const winRateRule = rules.find(
      (r) => r.category === 'setup_type' && r.key === 'pullback' && r.metric === 'win_rate',
    );
    expect(winRateRule).toBeDefined();
    // With 80% win rate and 40 samples, Wilson LB > 0.5
    expect(winRateRule!.confidence).toBe('high');
  });

  it('assigns medium confidence for 30+ trades below significance', () => {
    // 35 entries with ~33% win rate -> Wilson LB < 0.5 but sample >= 30
    const entries: JournalEntry[] = [];
    for (let i = 0; i < 35; i++) {
      const isWin = i % 3 === 0; // ~33% win rate
      entries.push(
        makeFakeEntry({
          setupType: 'value-dip',
          pnl: isWin ? 50 : -30,
          rMultiple: isWin ? 1.0 : -0.5,
        }),
      );
    }
    const rules = extractPatterns(entries);

    const winRateRule = rules.find(
      (r) =>
        r.category === 'setup_type' &&
        r.key === 'value-dip' &&
        r.metric === 'win_rate',
    );
    expect(winRateRule).toBeDefined();
    expect(winRateRule!.confidence).toBe('medium');
  });

  it('assigns low confidence for < 30 trades below significance', () => {
    // 22 entries with ~33% win rate -> Wilson LB < 0.5 and sample < 30
    const entries: JournalEntry[] = [];
    for (let i = 0; i < 22; i++) {
      const isWin = i % 3 === 0; // ~33% win rate
      entries.push(
        makeFakeEntry({
          setupType: 'momentum',
          pnl: isWin ? 50 : -30,
          rMultiple: isWin ? 1.0 : -0.5,
        }),
      );
    }
    const rules = extractPatterns(entries);

    const winRateRule = rules.find(
      (r) =>
        r.category === 'setup_type' &&
        r.key === 'momentum' &&
        r.metric === 'win_rate',
    );
    expect(winRateRule).toBeDefined();
    expect(winRateRule!.confidence).toBe('low');
  });

  it('flags low-confidence rules with "(low confidence)" in description', () => {
    const entries: JournalEntry[] = [];
    for (let i = 0; i < 22; i++) {
      const isWin = i % 3 === 0;
      entries.push(
        makeFakeEntry({
          setupType: 'momentum',
          pnl: isWin ? 50 : -30,
          rMultiple: isWin ? 1.0 : -0.5,
        }),
      );
    }
    const rules = extractPatterns(entries);

    const lowConfRules = rules.filter((r) => r.confidence === 'low');
    expect(lowConfRules.length).toBeGreaterThan(0);
    for (const rule of lowConfRules) {
      expect(rule.description).toContain('(low confidence)');
    }
  });

  it('filters out non-closed entries', () => {
    const closedEntries = makeClosedEntries(20, { setupType: 'pullback' });
    const openEntries = makeClosedEntries(10, {
      setupType: 'pullback',
      status: 'open',
    });
    const rules = extractPatterns([...closedEntries, ...openEntries]);

    // Should only count 20 closed entries -> produces rules
    const setupRules = rules.filter(
      (r) => r.category === 'setup_type' && r.key === 'pullback',
    );
    expect(setupRules.length).toBeGreaterThanOrEqual(2);
  });

  it('skips entries with null regime', () => {
    const entries = makeClosedEntries(25, {
      setupType: 'pullback',
      regime: null,
    });
    const rules = extractPatterns(entries);

    const regimeRules = rules.filter((r) => r.category === 'regime');
    expect(regimeRules).toHaveLength(0);
  });
});

describe('readLearnings / writeLearnings', () => {
  const tmpDir = path.join(process.cwd(), 'tmp-test-learnings');
  const learningsPath = path.join(tmpDir, 'learnings.json');

  beforeEach(async () => {
    await mkdir(tmpDir, { recursive: true });
  });

  afterEach(async () => {
    await rm(tmpDir, { recursive: true, force: true });
  });

  it('readLearnings returns empty array for non-existent file', async () => {
    const result = await readLearnings(
      path.join(tmpDir, 'nonexistent.json'),
    );
    expect(result).toEqual([]);
  });

  it('writeLearnings validates with Zod and writes to disk', async () => {
    const entries = makeClosedEntries(25, { setupType: 'pullback' });
    const rules = extractPatterns(entries);

    await writeLearnings(learningsPath, rules);

    const raw = await readFile(learningsPath, 'utf-8');
    const parsed = JSON.parse(raw);
    expect(Array.isArray(parsed)).toBe(true);
    expect(parsed.length).toBe(rules.length);
  });

  it('writeLearnings round-trips through readLearnings', async () => {
    const entries = makeClosedEntries(25, { setupType: 'pullback' });
    const rules = extractPatterns(entries);

    await writeLearnings(learningsPath, rules);
    const loaded = await readLearnings(learningsPath);

    expect(loaded).toHaveLength(rules.length);
    expect(loaded[0].category).toBeDefined();
    expect(loaded[0].metric).toBeDefined();
  });
});
