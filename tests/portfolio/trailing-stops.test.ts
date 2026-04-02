/**
 * Unit tests for Chandelier Exit trailing stop computation and persistence.
 */
import { describe, it, expect } from 'vitest';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import {
  computeChandelierStop,
  updateTrailingStop,
  initializeTrailingStop,
  checkTrailingStop,
  readTrailingStops,
  writeTrailingStops,
} from '../../src/portfolio/trailing-stops.js';
import type { TrailingStopEntry } from '../../src/portfolio/types.js';

// ── computeChandelierStop ─────────────────────────────────────────────

describe('computeChandelierStop', () => {
  it('computes HighestHigh - ATR * 3.0 with default multiplier', () => {
    expect(computeChandelierStop(100, 5)).toBe(85.0);
  });

  it('computes HighestHigh - ATR * 3.0 with explicit multiplier', () => {
    expect(computeChandelierStop(100, 5, 3.0)).toBe(85.0);
  });

  it('computes correctly with different values', () => {
    expect(computeChandelierStop(200, 10, 3.0)).toBe(170.0);
  });

  it('accepts custom multiplier', () => {
    expect(computeChandelierStop(100, 5, 2.0)).toBe(90.0);
  });
});

// ── updateTrailingStop ────────────────────────────────────────────────

describe('updateTrailingStop', () => {
  const baseEntry: TrailingStopEntry = {
    ticker: 'AAPL',
    highestHigh: 190,
    atr: 5,
    stopLevel: 175, // 190 - 5*3
    entryDate: '2026-03-01',
    lastUpdated: '2026-03-10',
  };

  it('ratchets stopLevel UP when new close makes higher high', () => {
    const updated = updateTrailingStop(baseEntry, 195, 5, '2026-03-11');
    // newHighestHigh = max(190, 195) = 195
    // newStopLevel = 195 - 5*3 = 180
    // finalStop = max(175, 180) = 180
    expect(updated.highestHigh).toBe(195);
    expect(updated.stopLevel).toBe(180);
    expect(updated.lastUpdated).toBe('2026-03-11');
  });

  it('does NOT lower stopLevel when close is below previous high', () => {
    const updated = updateTrailingStop(baseEntry, 185, 5, '2026-03-11');
    // newHighestHigh = max(190, 185) = 190
    // newStopLevel = 190 - 5*3 = 175
    // finalStop = max(175, 175) = 175 (unchanged)
    expect(updated.highestHigh).toBe(190);
    expect(updated.stopLevel).toBe(175);
  });

  it('does NOT lower stopLevel even if ATR increases', () => {
    const updated = updateTrailingStop(baseEntry, 192, 8, '2026-03-11');
    // newHighestHigh = max(190, 192) = 192
    // newStopLevel = 192 - 8*3 = 168
    // finalStop = max(175, 168) = 175 (ratchet prevents lowering)
    expect(updated.highestHigh).toBe(192);
    expect(updated.stopLevel).toBe(175);
  });

  it('returns immutable new entry (does not mutate existing)', () => {
    const updated = updateTrailingStop(baseEntry, 200, 5, '2026-03-11');
    expect(updated).not.toBe(baseEntry);
    expect(baseEntry.highestHigh).toBe(190); // unchanged
    expect(baseEntry.stopLevel).toBe(175); // unchanged
  });
});

// ── initializeTrailingStop ────────────────────────────────────────────

describe('initializeTrailingStop', () => {
  it('creates entry from position data with correct highestHigh from price history', () => {
    const closes = [180, 185, 190, 188, 192];
    const entry = initializeTrailingStop('AAPL', closes, 5, '2026-03-01', '2026-03-10');
    expect(entry.ticker).toBe('AAPL');
    expect(entry.highestHigh).toBe(192); // max of closes
    expect(entry.atr).toBe(5);
    expect(entry.stopLevel).toBe(177); // 192 - 5*3
    expect(entry.entryDate).toBe('2026-03-01');
    expect(entry.lastUpdated).toBe('2026-03-10');
  });
});

// ── checkTrailingStop ─────────────────────────────────────────────────

describe('checkTrailingStop', () => {
  it('returns passed=true when close > stopLevel', () => {
    const result = checkTrailingStop('AAPL', 180, 175);
    expect(result.passed).toBe(true);
    expect(result.rule).toBe('trailingStop');
    expect(result.severity).toBe('critical');
  });

  it('returns passed=false with severity critical when close <= stopLevel', () => {
    const result = checkTrailingStop('AAPL', 175, 175);
    expect(result.passed).toBe(false);
    expect(result.rule).toBe('trailingStop');
    expect(result.severity).toBe('critical');
  });

  it('returns passed=false when close < stopLevel', () => {
    const result = checkTrailingStop('AAPL', 170, 175);
    expect(result.passed).toBe(false);
  });
});

// ── Persistence (readTrailingStops / writeTrailingStops) ──────────────

describe('trailing stop persistence', () => {
  let tmpDir: string;

  it('readTrailingStops returns empty state when file does not exist', async () => {
    tmpDir = await mkdtemp(path.join(tmpdir(), 'trailing-stops-'));
    const state = await readTrailingStops(tmpDir);
    expect(state).toEqual({ stops: [], lastUpdated: '' });
  });

  it('writeTrailingStops then readTrailingStops round-trips correctly', async () => {
    tmpDir = await mkdtemp(path.join(tmpdir(), 'trailing-stops-'));
    const state = {
      stops: [
        {
          ticker: 'AAPL',
          highestHigh: 195,
          atr: 5,
          stopLevel: 180,
          entryDate: '2026-03-01',
          lastUpdated: '2026-03-11',
        },
      ],
      lastUpdated: '2026-03-11',
    };
    await writeTrailingStops(tmpDir, state);
    const loaded = await readTrailingStops(tmpDir);
    expect(loaded).toEqual(state);
    await rm(tmpDir, { recursive: true });
  });
});
