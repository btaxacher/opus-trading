import { z } from 'zod';
import { getCached } from './cache.js';
import type { Config } from '../config/schema.js';
import { withRetry } from '../utils/retry.js';
import { createLogger } from '../utils/logger.js';

const logger = createLogger('fred');

// ── Zod Schemas ─────────────────────────────────────────────────────

const FredObservationSchema = z.object({
  date: z.string(),
  value: z.string(),
});

const FredResponseSchema = z.object({
  observations: z.array(FredObservationSchema),
});

// ── Types ───────────────────────────────────────────────────────────

export interface FredObservation {
  readonly date: string;
  readonly value: number;
}

// ── Constants ───────────────────────────────────────────────────────

const FRED_BASE_URL = 'https://api.stlouisfed.org/fred/series/observations';
const MACRO_TTL_DEFAULT = 4 * 60 * 60 * 1000; // 4 hours

// ── Helpers ─────────────────────────────────────────────────────────

function requireFredApiKey(config: Config): string {
  const key = config.api.fredApiKey;
  if (!key) {
    throw new Error('FRED_API_KEY not configured');
  }
  return key;
}

function getMacroTtl(config: Config): number {
  return config.api.cacheTtl.macroMs ?? MACRO_TTL_DEFAULT;
}

// ── Generic Fetch ───────────────────────────────────────────────────

/**
 * Fetch observations for a FRED series.
 * Filters out missing values (FRED uses "." for unavailable data).
 * Returns newest-first (sort_order=desc).
 */
export async function fetchFredSeries(
  seriesId: string,
  config: Config,
  limit: number = 10,
): Promise<readonly FredObservation[]> {
  const cacheDir = config.paths.cache;
  const cacheKey = `fred-${seriesId}`;

  return getCached(cacheDir, cacheKey, getMacroTtl(config), async () => {
    const apiKey = requireFredApiKey(config);
    const url = `${FRED_BASE_URL}?series_id=${seriesId}&api_key=${apiKey}&file_type=json&sort_order=desc&limit=${limit}`;

    const res = await fetch(url);
    if (!res.ok) {
      throw new Error(`FRED API error: ${res.status} for series ${seriesId}`);
    }

    const raw = await res.json();
    const parsed = FredResponseSchema.parse(raw);

    return parsed.observations
      .filter((obs) => obs.value !== '.')
      .map((obs) => ({
        date: obs.date,
        value: parseFloat(obs.value),
      }));
  });
}

// ── Convenience Functions ───────────────────────────────────────────

/**
 * Fetch High Yield OAS (Option-Adjusted Spread).
 * Returns latest value in percentage points, or null on failure.
 * Bullish when < 4.0, extreme stress when > 6.0.
 */
export async function fetchCreditSpread(config: Config): Promise<number | null> {
  try {
    const observations = await withRetry(
      () => fetchFredSeries('BAMLH0A0HYM2', config, 5),
      { retries: 1, delayMs: 2000, label: 'FRED credit spread' },
    );
    if (observations.length === 0) return null;
    return observations[0].value;
  } catch (error: unknown) {
    const msg = error instanceof Error ? error.message : String(error);
    logger.warn({ series: 'BAMLH0A0HYM2', error: msg }, 'Credit spread fetch failed — regime will use 4-signal fallback');
    return null;
  }
}

/**
 * Fetch 10Y-2Y Treasury Yield Spread.
 * Returns latest value in percentage points, or null on failure.
 * Positive = normal curve (bullish), negative = inverted (recession signal).
 */
export async function fetchYieldSpread10Y2Y(config: Config): Promise<number | null> {
  try {
    const observations = await withRetry(
      () => fetchFredSeries('T10Y2Y', config, 5),
      { retries: 1, delayMs: 2000, label: 'FRED yield spread' },
    );
    if (observations.length === 0) return null;
    return observations[0].value;
  } catch (error: unknown) {
    const msg = error instanceof Error ? error.message : String(error);
    logger.warn({ series: 'T10Y2Y', error: msg }, 'Yield spread fetch failed — regime will use fallback');
    return null;
  }
}

/**
 * Fetch Federal Funds Effective Rate.
 * Returns latest value in percent, or null on failure.
 */
export async function fetchFedFundsRate(config: Config): Promise<number | null> {
  try {
    const observations = await withRetry(
      () => fetchFredSeries('DFF', config, 5),
      { retries: 1, delayMs: 2000, label: 'FRED fed funds rate' },
    );
    if (observations.length === 0) return null;
    return observations[0].value;
  } catch (error: unknown) {
    const msg = error instanceof Error ? error.message : String(error);
    logger.warn({ series: 'DFF', error: msg }, 'Fed funds rate fetch failed');
    return null;
  }
}
