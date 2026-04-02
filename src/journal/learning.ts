import { readFile } from 'node:fs/promises';
import writeFileAtomic from 'write-file-atomic';
import { z } from 'zod';
import type { JournalEntry } from './types.js';

// ── Learning Rule Schema ─────────────────────────────────────────────

export const LearningRuleSchema = z.object({
  id: z.string().uuid(),
  category: z.enum(['setup_type', 'regime', 'sector']),
  key: z.string(),
  metric: z.enum(['win_rate', 'avg_r_multiple']),
  value: z.number(),
  sampleSize: z.number().int().nonnegative(),
  confidence: z.enum(['high', 'medium', 'low']),
  description: z.string(),
  updatedAt: z.string().datetime(),
});

export type LearningRule = z.infer<typeof LearningRuleSchema>;

const LearningRulesArraySchema = z.array(LearningRuleSchema);

// ── Wilson Score Interval ────────────────────────────────────────────

/**
 * Wilson score interval lower bound for a binomial proportion.
 *
 * Returns the lower bound of the confidence interval for the observed
 * win rate, accounting for sample size. Used to determine statistical
 * significance of trading patterns.
 *
 * Returns 0 for zero trades (division-by-zero guard).
 */
export function wilsonLowerBound(
  wins: number,
  total: number,
  zScore: number = 1.96,
): number {
  if (total === 0) {
    return 0;
  }

  const phat = wins / total;
  const z2 = zScore * zScore;

  const numerator =
    phat +
    z2 / (2 * total) -
    zScore * Math.sqrt((phat * (1 - phat) + z2 / (4 * total)) / total);

  const denominator = 1 + z2 / total;

  return Math.max(0, numerator / denominator);
}

// ── Group By Utility ─────────────────────────────────────────────────

/**
 * Group an array of items by a key function.
 */
export function groupBy<T>(
  items: readonly T[],
  keyFn: (item: T) => string,
): Record<string, T[]> {
  const result: Record<string, T[]> = {};

  for (const item of items) {
    const key = keyFn(item);
    if (result[key] === undefined) {
      result[key] = [];
    }
    result[key].push(item);
  }

  return result;
}

// ── Pattern Extraction ───────────────────────────────────────────────

type CategoryDef = {
  readonly category: LearningRule['category'];
  readonly keyFn: (entry: JournalEntry) => string | null;
};

const CATEGORY_DEFS: readonly CategoryDef[] = [
  { category: 'setup_type', keyFn: (e) => e.setupType },
  { category: 'regime', keyFn: (e) => e.regime },
  { category: 'sector', keyFn: (e) => e.sector },
];

function determineConfidence(
  sampleSize: number,
  wilsonLB: number,
): LearningRule['confidence'] {
  if (wilsonLB > 0.5) {
    return 'high';
  }
  if (sampleSize >= 30) {
    return 'medium';
  }
  return 'low';
}

function buildDescription(
  category: string,
  key: string,
  metric: string,
  value: number,
  sampleSize: number,
  confidence: LearningRule['confidence'],
): string {
  const metricLabel = metric === 'win_rate' ? 'Win rate' : 'Avg R-multiple';
  const formattedValue =
    metric === 'win_rate'
      ? `${(value * 100).toFixed(1)}%`
      : value.toFixed(2);

  const base = `${metricLabel} for ${category}="${key}": ${formattedValue} (n=${sampleSize})`;

  return confidence === 'low' ? `${base} (low confidence)` : base;
}

/**
 * Extract trading patterns from closed journal entries.
 *
 * Groups by setup_type, regime, and sector independently.
 * Only produces rules for categories with >= minSampleSize trades.
 * Each qualifying group produces two rules: win_rate and avg_r_multiple.
 */
export function extractPatterns(
  entries: readonly JournalEntry[],
  minSampleSize: number = 20,
): readonly LearningRule[] {
  const closedEntries = entries.filter((e) => e.status === 'closed');
  const now = new Date().toISOString();
  const rules: LearningRule[] = [];

  for (const { category, keyFn } of CATEGORY_DEFS) {
    // Filter out null keys before grouping
    const validEntries = closedEntries.filter((e) => keyFn(e) !== null);
    const groups = groupBy(validEntries, (e) => keyFn(e) as string);

    for (const [key, group] of Object.entries(groups)) {
      if (group.length < minSampleSize) {
        continue;
      }

      const wins = group.filter((e) => e.pnl !== null && e.pnl > 0).length;
      const total = group.length;
      const winRate = wins / total;
      const wilsonLB = wilsonLowerBound(wins, total);

      const rMultiples = group
        .map((e) => e.rMultiple)
        .filter((r): r is number => r !== null);
      const avgRMultiple =
        rMultiples.length > 0
          ? rMultiples.reduce((sum, r) => sum + r, 0) / rMultiples.length
          : 0;

      const confidence = determineConfidence(total, wilsonLB);

      // Win rate rule
      rules.push({
        id: crypto.randomUUID(),
        category,
        key,
        metric: 'win_rate',
        value: winRate,
        sampleSize: total,
        confidence,
        description: buildDescription(
          category,
          key,
          'win_rate',
          winRate,
          total,
          confidence,
        ),
        updatedAt: now,
      });

      // Avg R-multiple rule
      rules.push({
        id: crypto.randomUUID(),
        category,
        key,
        metric: 'avg_r_multiple',
        value: avgRMultiple,
        sampleSize: total,
        confidence,
        description: buildDescription(
          category,
          key,
          'avg_r_multiple',
          avgRMultiple,
          total,
          confidence,
        ),
        updatedAt: now,
      });
    }
  }

  return rules;
}

// ── File I/O ─────────────────────────────────────────────────────────

/**
 * Read learning rules from a JSON file.
 *
 * Returns empty array if file does not exist (ENOENT).
 */
export async function readLearnings(
  filePath: string,
): Promise<readonly LearningRule[]> {
  let raw: string;
  try {
    raw = await readFile(filePath, 'utf-8');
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

  const parsed: unknown = JSON.parse(raw);
  return LearningRulesArraySchema.parse(parsed);
}

/**
 * Write learning rules to a JSON file with Zod validation.
 *
 * Validates all rules before writing to ensure data integrity.
 * Uses atomic write to prevent corruption.
 */
export async function writeLearnings(
  filePath: string,
  rules: readonly LearningRule[],
): Promise<void> {
  // Validate before writing (fail-fast)
  const validated = LearningRulesArraySchema.parse(rules);

  const content = JSON.stringify(validated, null, 2);
  await writeFileAtomic(filePath, content);
}
