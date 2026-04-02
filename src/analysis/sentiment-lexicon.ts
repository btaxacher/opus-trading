import { afinn165 } from 'afinn-165';

/**
 * Financial domain overrides for AFINN-165 lexicon.
 * These correct general-English valence scores to reflect financial context.
 * E.g., "volatile" is neutral in finance (not negative), "beat" means earnings beat (positive).
 */
export const FINANCIAL_OVERRIDES: Readonly<Record<string, number>> = {
  // Earnings-related
  beat: 3,
  beats: 3,
  miss: -3,
  missed: -3,
  earnings: 0,
  revenue: 0,
  guidance: 0,

  // Analyst ratings
  upgrade: 4,
  downgrade: -4,
  outperform: 3,
  underperform: -3,
  overweight: 2,
  underweight: -2,

  // Market descriptors (neutralize general-English negativity)
  volatile: 0,
  squeeze: 0,
  short: -1,

  // Corporate actions
  dividend: 2,
  buyback: 2,
  acquisition: 1,
  merger: 1,
  ipo: 1,
  restructuring: -1,
  layoff: -2,
  layoffs: -2,

  // Market sentiment
  bullish: 3,
  bearish: -3,
  rally: 2,
  correction: -2,
  recession: -4,
  bankruptcy: -5,
  default: -4,

  // Additional financial terms
  tank: -3,
  surge: 2,
  plunge: -3,
  soar: 3,
  crash: -4,
  writedown: -3,
  impairment: -2,
  restatement: -3,
  subpoena: -3,
  delisted: -5,
  halt: -2,
} as const;

/**
 * Builds the merged sentiment lexicon: AFINN-165 base + financial overrides.
 * Returns a frozen (immutable) record.
 */
export function buildLexicon(): Readonly<Record<string, number>> {
  return Object.freeze({ ...afinn165, ...FINANCIAL_OVERRIDES });
}

/**
 * Looks up a word's sentiment score in the lexicon.
 * Uses hasOwnProperty guard to prevent prototype pollution.
 * Returns 0 for unknown words.
 */
export function lookupWord(
  lexicon: Readonly<Record<string, number>>,
  word: string,
): number {
  if (Object.prototype.hasOwnProperty.call(lexicon, word)) {
    return lexicon[word];
  }
  return 0;
}

/**
 * Scores a headline using NLP lexicon lookup.
 * Lowercases, tokenizes on word boundaries, sums valence scores.
 * Returns raw sum (not normalized -- Plan 02 handles normalization).
 */
export function scoreHeadlineNLP(
  text: string,
  lexicon: Readonly<Record<string, number>>,
): number {
  if (text.length === 0) {
    return 0;
  }

  const tokens = text
    .toLowerCase()
    .replace(/[^a-z\s'-]/g, ' ')
    .split(/\s+/)
    .filter((t) => t.length > 0);

  let sum = 0;
  for (const token of tokens) {
    sum += lookupWord(lexicon, token);
  }
  return sum;
}
