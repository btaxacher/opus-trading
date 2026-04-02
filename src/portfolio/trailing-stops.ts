/**
 * Chandelier Exit trailing stop computation and persistence.
 *
 * Pure functions implementing RISK-01: adaptive trailing stops
 * that ratchet up only, never down.
 *
 * Formula: stopLevel = highestHigh - ATR * multiplier (default 3.0)
 */

import path from 'node:path';
import type { TrailingStopEntry, TrailingStopState } from './types.js';
import { TrailingStopStateSchema } from './types.js';
import type { RiskCheckResult } from './risk.js';
import { readJsonFile, writeJsonFile } from '../utils/fs.js';

const TRAILING_STOPS_FILE = 'trailing-stops.json';

// ── Pure Computation ──────────────────────────────────────────────────

/**
 * Compute Chandelier Exit stop level.
 * @param highestHigh - Highest high since entry
 * @param atr - Current ATR value
 * @param multiplier - ATR multiplier (default 3.0)
 * @returns Stop level = highestHigh - atr * multiplier
 */
export function computeChandelierStop(
  highestHigh: number,
  atr: number,
  multiplier: number = 3.0,
): number {
  return highestHigh - atr * multiplier;
}

/**
 * Update an existing trailing stop with new market data.
 * Ratchet-up only: stop level never decreases.
 * Returns a new immutable TrailingStopEntry.
 */
export function updateTrailingStop(
  existing: Readonly<TrailingStopEntry>,
  currentClose: number,
  currentATR: number,
  date: string,
): TrailingStopEntry {
  const newHighestHigh = Math.max(existing.highestHigh, currentClose);
  const newStopLevel = computeChandelierStop(newHighestHigh, currentATR);
  const finalStop = Math.max(existing.stopLevel, newStopLevel);

  return {
    ticker: existing.ticker,
    highestHigh: newHighestHigh,
    atr: currentATR,
    stopLevel: finalStop,
    entryDate: existing.entryDate,
    lastUpdated: date,
  };
}

/**
 * Initialize a trailing stop for a new position.
 * Uses the highest close since entry and current ATR.
 */
export function initializeTrailingStop(
  ticker: string,
  closes: readonly number[],
  atr: number,
  entryDate: string,
  date: string,
): TrailingStopEntry {
  const highestHigh = Math.max(...closes);
  const stopLevel = computeChandelierStop(highestHigh, atr);

  return {
    ticker,
    highestHigh,
    atr,
    stopLevel,
    entryDate,
    lastUpdated: date,
  };
}

/**
 * Check whether current close has breached the trailing stop.
 * Pure function returning a RiskCheckResult.
 * passed = currentClose > trailingStopLevel (strict greater than).
 */
export function checkTrailingStop(
  ticker: string,
  currentClose: number,
  trailingStopLevel: number,
): RiskCheckResult {
  const passed = currentClose > trailingStopLevel;

  return {
    rule: 'trailingStop',
    passed,
    currentValue: currentClose,
    limit: trailingStopLevel,
    description: passed
      ? `${ticker} close ${currentClose.toFixed(2)} above trailing stop ${trailingStopLevel.toFixed(2)}`
      : `${ticker} TRAILING STOP HIT: close ${currentClose.toFixed(2)} <= stop ${trailingStopLevel.toFixed(2)}`,
    severity: 'critical',
  };
}

// ── Persistence ───────────────────────────────────────────────────────

/**
 * Read trailing stop state from disk.
 * Returns empty state if file does not exist.
 */
export async function readTrailingStops(
  stateDir: string,
): Promise<TrailingStopState> {
  const filePath = path.join(stateDir, TRAILING_STOPS_FILE);
  try {
    return await readJsonFile(filePath, TrailingStopStateSchema);
  } catch (error: unknown) {
    if (
      error instanceof Error &&
      'code' in error &&
      (error as NodeJS.ErrnoException).code === 'ENOENT'
    ) {
      return { stops: [], lastUpdated: '' };
    }
    throw error;
  }
}

/**
 * Write trailing stop state to disk atomically.
 */
export async function writeTrailingStops(
  stateDir: string,
  state: Readonly<TrailingStopState>,
): Promise<void> {
  const filePath = path.join(stateDir, TRAILING_STOPS_FILE);
  await writeJsonFile(filePath, state);
}
