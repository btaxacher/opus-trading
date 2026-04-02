import { readFile } from 'node:fs/promises';
import writeFileAtomic from 'write-file-atomic';
import path from 'node:path';
import { z } from 'zod';
import type { Scorecard } from '../decision/types.js';
import type { ScoringDecision } from '../decision/types.js';

// ── Schema ──────────────────────────────────────────────────────────

const CachedScorecardSchema = z.object({
  scorecard: z.record(z.unknown()),
  cachedAt: z.string().datetime(),
});

// ── Path ────────────────────────────────────────────────────────────

export function scorecardCachePath(
  stateDir: string,
  ticker: string,
): string {
  return path.join(stateDir, `last-scorecard-${ticker.toUpperCase()}.json`);
}

// ── Write ───────────────────────────────────────────────────────────

/**
 * Cache a scorecard to state/last-scorecard-{TICKER}.json with timestamp.
 */
export async function writeScorecardCache(
  stateDir: string,
  scorecard: Scorecard,
): Promise<void> {
  const filePath = scorecardCachePath(stateDir, scorecard.ticker);
  const data = {
    scorecard,
    cachedAt: new Date().toISOString(),
  };
  const content = JSON.stringify(data, null, 2);
  await writeFileAtomic(filePath, content);
}

// ── Read ────────────────────────────────────────────────────────────

/**
 * Read a cached scorecard if it exists and is not stale.
 *
 * Returns null if:
 * - File does not exist
 * - File fails to parse
 * - Cache is older than ttlMs (default 1 hour)
 */
export async function readScorecardCache(
  stateDir: string,
  ticker: string,
  ttlMs: number = 3_600_000,
): Promise<Scorecard | null> {
  const filePath = scorecardCachePath(stateDir, ticker);

  let raw: string;
  try {
    raw = await readFile(filePath, 'utf-8');
  } catch {
    return null;
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return null;
  }

  const result = CachedScorecardSchema.safeParse(parsed);
  if (!result.success) {
    return null;
  }

  const cachedAt = new Date(result.data.cachedAt).getTime();
  const age = Date.now() - cachedAt;
  if (age > ttlMs) {
    return null;
  }

  return result.data.scorecard as unknown as Scorecard;
}

// ── Previous Decision (no TTL) ───────────────────────────────────────

const VALID_DECISIONS: readonly string[] = ['go', 'hold', 'exit-review'];

/**
 * Read the previous scoring decision from cache without TTL restriction.
 *
 * The previous decision direction is relevant regardless of when the last
 * scoring happened -- only the direction of the last recommendation matters
 * for hysteresis. This intentionally bypasses the 1-hour TTL of readScorecardCache.
 *
 * Returns null if file missing, parse fails, or decision field invalid.
 */
export async function readPreviousDecision(
  stateDir: string,
  ticker: string,
): Promise<ScoringDecision | null> {
  const filePath = scorecardCachePath(stateDir, ticker);

  let raw: string;
  try {
    raw = await readFile(filePath, 'utf-8');
  } catch {
    return null;
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return null;
  }

  // Navigate to .scorecard.compositeScore.decision
  const scorecard = (parsed as Record<string, unknown>)?.scorecard;
  if (!scorecard || typeof scorecard !== 'object') return null;

  const compositeScore = (scorecard as Record<string, unknown>)?.compositeScore;
  if (!compositeScore || typeof compositeScore !== 'object') return null;

  const decision = (compositeScore as Record<string, unknown>)?.decision;
  if (typeof decision !== 'string' || !VALID_DECISIONS.includes(decision)) {
    return null;
  }

  return decision as ScoringDecision;
}
