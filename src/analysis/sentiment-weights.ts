/**
 * Temporal decay and source credibility weighting for sentiment analysis.
 * Used by the sentiment pipeline to weight news items by recency and source quality.
 */

/** Half-life in trading days for temporal decay calculation. */
export const HALF_LIFE_TRADING_DAYS = 10;

/** Default weight for unrecognized news sources. */
export const DEFAULT_SOURCE_WEIGHT = 0.5;

/**
 * Source credibility tiers.
 * Each tier maps source name substrings (lowercase) to a credibility multiplier.
 */
const SOURCE_TIERS: readonly { readonly sources: readonly string[]; readonly weight: number }[] = [
  {
    sources: ['reuters', 'bloomberg'],
    weight: 1.5,
  },
  {
    sources: ['cnbc', 'marketwatch', 'wall street journal', 'wsj', 'financial times', 'ft'],
    weight: 1.0,
  },
  {
    sources: ['seekingalpha', 'benzinga', 'motley fool', 'blog'],
    weight: 0.5,
  },
] as const;

/**
 * Computes temporal decay weight for a news item.
 * Weight halves every HALF_LIFE_TRADING_DAYS trading days.
 *
 * Trading days are approximated as calendarDays * 5/7.
 * Future news is clamped to weight 1.0.
 *
 * @param newsUnixSeconds - Unix timestamp in seconds for the news item
 * @param referenceDate - Reference date for computing age (defaults to now)
 * @returns Decay weight in range (0, 1.0]
 */
export function computeTemporalDecay(
  newsUnixSeconds: number,
  referenceDate: Date = new Date(),
): number {
  const newsDate = new Date(newsUnixSeconds * 1000);
  const calendarDaysMs = referenceDate.getTime() - newsDate.getTime();
  const calendarDays = calendarDaysMs / (1000 * 60 * 60 * 24);

  // Clamp to >= 0 (future news gets weight 1.0)
  const tradingDays = Math.max(0, calendarDays * 5 / 7);

  return Math.pow(0.5, tradingDays / HALF_LIFE_TRADING_DAYS);
}

/**
 * Returns the credibility multiplier for a news source.
 * Matches source string (case-insensitive) against known tiers.
 * Returns DEFAULT_SOURCE_WEIGHT (0.5) for unrecognized sources.
 *
 * @param source - News source name from FinnhubNews.source
 * @returns Credibility multiplier (0.5, 1.0, or 1.5)
 */
export function getSourceCredibility(source: string): number {
  if (source.length === 0) {
    return DEFAULT_SOURCE_WEIGHT;
  }

  const lowerSource = source.toLowerCase();

  for (const tier of SOURCE_TIERS) {
    for (const name of tier.sources) {
      if (lowerSource.includes(name)) {
        return tier.weight;
      }
    }
  }

  return DEFAULT_SOURCE_WEIGHT;
}
