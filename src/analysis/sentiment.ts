import type { FinnhubNews } from '../data/finnhub.js';
import { fetchCompanyNews } from '../data/finnhub.js';
import type { Config } from '../config/schema.js';
import { buildLexicon, scoreHeadlineNLP } from './sentiment-lexicon.js';
import { computeTemporalDecay, getSourceCredibility } from './sentiment-weights.js';
import { isFeatureEnabled } from '../utils/feature-flags.js';

// -- Types --

export type MaterialEventType =
  | 'earnings'
  | 'merger_acquisition'
  | 'management_change'
  | 'regulatory';

export interface MaterialEvent {
  readonly type: MaterialEventType;
  readonly headline: string;
  readonly severity: 'high' | 'medium' | 'low';
}

export interface FormattedHeadline {
  readonly date: string;
  readonly source: string;
  readonly headline: string;
  readonly sentiment: 'positive' | 'negative' | 'neutral';
}

export interface SentimentResult {
  readonly ticker: string;
  readonly score: number;
  readonly headlines: readonly FormattedHeadline[];
  readonly materialEvents: readonly MaterialEvent[];
  readonly entryVetoed: boolean;
}

// -- Keyword Lists --

const POSITIVE_KEYWORDS = [
  'beat', 'beats', 'upgrade', 'upgraded', 'growth', 'record',
  'strong', 'outperform', 'raises', 'above', 'bullish',
  'positive', 'exceeds', 'surpass',
] as const;

const NEGATIVE_KEYWORDS = [
  'miss', 'missed', 'downgrade', 'downgraded', 'decline', 'loss',
  'cut', 'below', 'warning', 'lawsuit', 'recall', 'fraud',
  'bearish', 'negative', 'layoff', 'investigation', 'default',
  'bankruptcy',
] as const;

// -- Material Event Keyword Patterns --

const EARNINGS_KEYWORDS = [
  'earnings', 'quarterly results', 'revenue report', 'eps', 'guidance',
] as const;

const MA_KEYWORDS = [
  'acquisition', 'merger', 'takeover', 'buyout', 'deal',
] as const;

const MANAGEMENT_KEYWORDS = [
  'ceo', 'cfo', 'management', 'board', 'resign', 'appoint',
] as const;

const REGULATORY_KEYWORDS = [
  'sec', 'fda', 'regulatory', 'investigation', 'compliance', 'fine', 'lawsuit',
] as const;

// -- Helpers --

function wordBoundaryRegex(keyword: string): RegExp {
  return new RegExp(`\\b${keyword}\\b`, 'i');
}

function countKeywordMatches(
  text: string,
  keywords: readonly string[],
): number {
  let count = 0;
  for (const keyword of keywords) {
    if (wordBoundaryRegex(keyword).test(text)) {
      count += 1;
    }
  }
  return count;
}

function matchesAny(text: string, keywords: readonly string[]): boolean {
  return keywords.some((kw) => wordBoundaryRegex(kw).test(text));
}

const CRITICAL_KEYWORDS = [
  'fraud', 'bankruptcy', 'default', 'investigation', 'sec', 'indictment',
] as const;

function computeSeverity(headline: string): 'high' | 'medium' | 'low' {
  const hasCritical = CRITICAL_KEYWORDS.some((kw) => wordBoundaryRegex(kw).test(headline));

  if (hasCritical) {
    return 'high';
  }

  const negCount = countKeywordMatches(headline, NEGATIVE_KEYWORDS);
  const posCount = countKeywordMatches(headline, POSITIVE_KEYWORDS);

  if (negCount >= 2) {
    return 'high';
  }
  if (negCount > posCount) {
    return 'medium';
  }
  if (posCount > 0) {
    return 'low';
  }
  return 'medium';
}

function formatUnixTimestamp(unixSeconds: number): string {
  return new Date(unixSeconds * 1000).toISOString().split('T')[0];
}

function classifyHeadlineSentiment(
  headline: string,
): 'positive' | 'negative' | 'neutral' {
  const pos = countKeywordMatches(headline, POSITIVE_KEYWORDS);
  const neg = countKeywordMatches(headline, NEGATIVE_KEYWORDS);

  if (pos > neg) {
    return 'positive';
  }
  if (neg > pos) {
    return 'negative';
  }
  return 'neutral';
}

// -- Public Functions --

export function scoreSentiment(headlines: readonly string[]): number {
  if (headlines.length === 0) {
    return 0;
  }

  let positiveCount = 0;
  let negativeCount = 0;

  for (const headline of headlines) {
    positiveCount += countKeywordMatches(headline, POSITIVE_KEYWORDS);
    negativeCount += countKeywordMatches(headline, NEGATIVE_KEYWORDS);
  }

  const rawScore = (positiveCount - negativeCount) * 10;
  return Math.max(-100, Math.min(100, rawScore));
}

export function detectMaterialEvents(
  news: readonly FinnhubNews[],
): readonly MaterialEvent[] {
  const events: MaterialEvent[] = [];

  for (const item of news) {
    const text = `${item.headline} ${item.category}`;

    if (matchesAny(text, EARNINGS_KEYWORDS)) {
      events.push({
        type: 'earnings',
        headline: item.headline,
        severity: computeSeverity(item.headline),
      });
    } else if (matchesAny(text, MA_KEYWORDS)) {
      events.push({
        type: 'merger_acquisition',
        headline: item.headline,
        severity: computeSeverity(item.headline),
      });
    } else if (matchesAny(text, MANAGEMENT_KEYWORDS)) {
      events.push({
        type: 'management_change',
        headline: item.headline,
        severity: computeSeverity(item.headline),
      });
    } else if (matchesAny(text, REGULATORY_KEYWORDS)) {
      events.push({
        type: 'regulatory',
        headline: item.headline,
        severity: computeSeverity(item.headline),
      });
    }
  }

  return events;
}

export function computeEntryVeto(
  events: readonly MaterialEvent[],
  sentimentScore: number,
): boolean {
  if (events.length === 0) {
    return false;
  }

  // Only veto on high-severity regulatory or M&A events with negative sentiment
  const vetoTypes: readonly MaterialEventType[] = ['regulatory', 'merger_acquisition'];

  return events.some(
    (event) =>
      event.severity === 'high' &&
      vetoTypes.includes(event.type) &&
      sentimentScore < 0,
  );
}

export function formatHeadlines(
  news: readonly FinnhubNews[],
): readonly FormattedHeadline[] {
  return news.map((item) => ({
    date: formatUnixTimestamp(item.datetime),
    source: item.source,
    headline: item.headline,
    sentiment: classifyHeadlineSentiment(item.headline),
  }));
}

// -- NLP Lexicon (computed once, frozen, reused) --

const nlpLexicon = buildLexicon();

export function scoreSentimentNLP(
  news: readonly FinnhubNews[],
  lexicon: Readonly<Record<string, number>>,
  referenceDate: Date = new Date(),
): number {
  if (news.length === 0) {
    return 0;
  }

  let weightedSum = 0;
  let totalWeight = 0;

  for (const item of news) {
    const rawValence = scoreHeadlineNLP(item.headline, lexicon);
    const decay = computeTemporalDecay(item.datetime, referenceDate);
    const credibility = getSourceCredibility(item.source);
    const weight = decay * credibility;

    weightedSum += rawValence * weight;
    totalWeight += weight;
  }

  if (totalWeight === 0) {
    return 0;
  }

  const avgValence = weightedSum / totalWeight;
  return Math.max(-100, Math.min(100, Math.round(avgValence * 10)));
}

export async function analyzeSentiment(
  ticker: string,
  config: Config,
): Promise<SentimentResult> {
  const news = await fetchCompanyNews(ticker, config);

  const score = isFeatureEnabled(config, 'v2_sentiment_nlp')
    ? scoreSentimentNLP(news, nlpLexicon)
    : scoreSentiment(news.map((n) => n.headline));

  const materialEvents = detectMaterialEvents(news);
  const entryVetoed = computeEntryVeto(materialEvents, score);
  const headlines = formatHeadlines(news);

  return Object.freeze({
    ticker,
    score,
    headlines,
    materialEvents,
    entryVetoed,
  });
}
