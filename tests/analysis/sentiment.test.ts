import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import type { FinnhubNews } from '../../src/data/finnhub.js';
import { buildLexicon } from '../../src/analysis/sentiment-lexicon.js';

describe('sentiment', () => {
  describe('scoreSentiment', () => {
    it('should return positive score for positive headlines', async () => {
      const { scoreSentiment } = await import('../../src/analysis/sentiment.js');

      const score = scoreSentiment([
        'Company beats earnings expectations',
        'Strong growth reported this quarter',
        'Analyst upgrade to buy rating',
      ]);

      expect(score).toBeGreaterThan(0);
    });

    it('should return negative score for negative headlines', async () => {
      const { scoreSentiment } = await import('../../src/analysis/sentiment.js');

      const score = scoreSentiment([
        'Company misses revenue target',
        'Fraud investigation announced',
        'Lawsuit filed against company',
      ]);

      expect(score).toBeLessThan(0);
    });

    it('should return balanced score for mixed headlines', async () => {
      const { scoreSentiment } = await import('../../src/analysis/sentiment.js');

      const score = scoreSentiment([
        'Company beats earnings expectations',
        'CEO resigns amid investigation',
      ]);

      expect(score).toBeGreaterThanOrEqual(-100);
      expect(score).toBeLessThanOrEqual(100);
    });

    it('should return 0 for empty headlines', async () => {
      const { scoreSentiment } = await import('../../src/analysis/sentiment.js');

      const score = scoreSentiment([]);

      expect(score).toBe(0);
    });

    it('should clamp score to [-100, +100]', async () => {
      const { scoreSentiment } = await import('../../src/analysis/sentiment.js');

      const manyPositive = Array.from({ length: 50 }, () =>
        'beats record growth strong upgrade raises above',
      );
      const score = scoreSentiment(manyPositive);

      expect(score).toBeLessThanOrEqual(100);
      expect(score).toBeGreaterThanOrEqual(-100);
    });

    it('should be case-insensitive', async () => {
      const { scoreSentiment } = await import('../../src/analysis/sentiment.js');

      const score1 = scoreSentiment(['BEATS expectations']);
      const score2 = scoreSentiment(['beats expectations']);

      expect(score1).toBe(score2);
    });
  });

  describe('detectMaterialEvents', () => {
    function makeNews(headline: string, category = 'company'): FinnhubNews {
      return {
        category,
        datetime: 1710000000,
        headline,
        id: 1,
        image: '',
        related: 'AAPL',
        source: 'Reuters',
        summary: '',
        url: 'https://example.com',
      };
    }

    it('should detect earnings headline', async () => {
      const { detectMaterialEvents } = await import('../../src/analysis/sentiment.js');

      const events = detectMaterialEvents([
        makeNews('Apple Q4 earnings beat expectations with record revenue'),
      ]);

      expect(events.length).toBeGreaterThan(0);
      expect(events[0].type).toBe('earnings');
    });

    it('should detect M&A headline', async () => {
      const { detectMaterialEvents } = await import('../../src/analysis/sentiment.js');

      const events = detectMaterialEvents([
        makeNews('Company announces acquisition of rival firm'),
      ]);

      expect(events.length).toBeGreaterThan(0);
      expect(events[0].type).toBe('merger_acquisition');
    });

    it('should detect management change headline', async () => {
      const { detectMaterialEvents } = await import('../../src/analysis/sentiment.js');

      const events = detectMaterialEvents([
        makeNews('CEO announces resignation effective immediately'),
      ]);

      expect(events.length).toBeGreaterThan(0);
      expect(events[0].type).toBe('management_change');
    });

    it('should detect regulatory headline', async () => {
      const { detectMaterialEvents } = await import('../../src/analysis/sentiment.js');

      const events = detectMaterialEvents([
        makeNews('SEC launches investigation into accounting practices'),
      ]);

      expect(events.length).toBeGreaterThan(0);
      expect(events[0].type).toBe('regulatory');
    });

    it('should return empty for non-material headline', async () => {
      const { detectMaterialEvents } = await import('../../src/analysis/sentiment.js');

      const events = detectMaterialEvents([
        makeNews('New product color options available'),
      ]);

      expect(events).toHaveLength(0);
    });

    it('should return empty for empty input', async () => {
      const { detectMaterialEvents } = await import('../../src/analysis/sentiment.js');

      const events = detectMaterialEvents([]);

      expect(events).toHaveLength(0);
    });
  });

  describe('computeEntryVeto', () => {
    it('should veto on high-severity event with negative score', async () => {
      const { computeEntryVeto } = await import('../../src/analysis/sentiment.js');

      const result = computeEntryVeto(
        [{ type: 'regulatory', headline: 'SEC investigation', severity: 'high' }],
        -30,
      );

      expect(result).toBe(true);
    });

    it('should not veto on high-severity event with positive score', async () => {
      const { computeEntryVeto } = await import('../../src/analysis/sentiment.js');

      const result = computeEntryVeto(
        [{ type: 'earnings', headline: 'Earnings beat', severity: 'high' }],
        40,
      );

      expect(result).toBe(false);
    });

    it('should not veto on medium-severity event with negative score', async () => {
      const { computeEntryVeto } = await import('../../src/analysis/sentiment.js');

      const result = computeEntryVeto(
        [{ type: 'earnings', headline: 'Quarterly results', severity: 'medium' }],
        -20,
      );

      expect(result).toBe(false);
    });

    it('should not veto when no events', async () => {
      const { computeEntryVeto } = await import('../../src/analysis/sentiment.js');

      const result = computeEntryVeto([], -50);

      expect(result).toBe(false);
    });
  });

  describe('analyzeSentiment', () => {
    const originalFetch = globalThis.fetch;

    beforeEach(() => {
      vi.stubGlobal('fetch', vi.fn());
    });

    afterEach(() => {
      globalThis.fetch = originalFetch;
      vi.restoreAllMocks();
    });

    it('should orchestrate fetch, score, events, and veto', async () => {
      const mockNews = [
        {
          category: 'company',
          datetime: 1710000000,
          headline: 'SEC launches fraud investigation into company',
          id: 1,
          image: '',
          related: 'AAPL',
          source: 'Reuters',
          summary: 'Regulatory probe announced.',
          url: 'https://example.com',
        },
      ];

      vi.mocked(globalThis.fetch).mockResolvedValue({
        ok: true,
        json: async () => mockNews,
      } as Response);

      const { ConfigSchema } = await import('../../src/config/schema.js');
      const { analyzeSentiment } = await import('../../src/analysis/sentiment.js');

      const config = ConfigSchema.parse({
        paths: { cache: 'data/cache' },
        api: { finnhubApiKey: 'test-key' },
      });

      const result = await analyzeSentiment('AAPL', config);

      expect(result.ticker).toBe('AAPL');
      expect(result.score).toBeLessThan(0);
      expect(result.materialEvents.length).toBeGreaterThan(0);
      expect(result.headlines.length).toBeGreaterThan(0);
      expect(typeof result.entryVetoed).toBe('boolean');
      // Result should be frozen
      expect(Object.isFrozen(result)).toBe(true);
    });
  });

  describe('scoreSentimentNLP', () => {
    function makeNewsItem(
      headline: string,
      source: string,
      datetimeUnix: number,
    ): FinnhubNews {
      return {
        category: 'company',
        datetime: datetimeUnix,
        headline,
        id: 1,
        image: '',
        related: 'AAPL',
        source,
        summary: '',
        url: 'https://example.com',
      };
    }

    it('should return positive score for positive Reuters headlines', async () => {
      const { scoreSentimentNLP } = await import('../../src/analysis/sentiment.js');
      const lexicon = buildLexicon();
      const now = new Date('2026-03-17T12:00:00Z');
      const recentTimestamp = Math.floor(now.getTime() / 1000) - 3600; // 1 hour ago

      const news: FinnhubNews[] = [
        makeNewsItem('Company beats earnings with strong growth and record revenue', 'Reuters', recentTimestamp),
        makeNewsItem('Analyst upgrade to outperform with bullish outlook', 'Reuters', recentTimestamp),
        makeNewsItem('Dividend increase and share buyback announced', 'Reuters', recentTimestamp),
      ];

      const score = scoreSentimentNLP(news, lexicon, now);
      expect(score).toBeGreaterThan(0);
    });

    it('should return negative score for negative blog headlines (lower magnitude due to 0.5x)', async () => {
      const { scoreSentimentNLP } = await import('../../src/analysis/sentiment.js');
      const lexicon = buildLexicon();
      const now = new Date('2026-03-17T12:00:00Z');
      const recentTimestamp = Math.floor(now.getTime() / 1000) - 3600;

      const news: FinnhubNews[] = [
        makeNewsItem('Company faces bankruptcy and default risk', 'blog', recentTimestamp),
        makeNewsItem('Bearish downgrade after fraud investigation', 'blog', recentTimestamp),
        makeNewsItem('Stock crash and plunge amid recession fears', 'blog', recentTimestamp),
      ];

      const score = scoreSentimentNLP(news, lexicon, now);
      expect(score).toBeLessThan(0);
    });

    it('should return 0 for empty news array', async () => {
      const { scoreSentimentNLP } = await import('../../src/analysis/sentiment.js');
      const lexicon = buildLexicon();

      const score = scoreSentimentNLP([], lexicon);
      expect(score).toBe(0);
    });

    it('should clamp score to [-100, +100] range', async () => {
      const { scoreSentimentNLP } = await import('../../src/analysis/sentiment.js');
      const lexicon = buildLexicon();
      const now = new Date('2026-03-17T12:00:00Z');
      const recentTimestamp = Math.floor(now.getTime() / 1000) - 60;

      // Many extremely positive headlines
      const news: FinnhubNews[] = Array.from({ length: 50 }, (_, i) =>
        makeNewsItem(
          'beats record growth strong upgrade outperform bullish soar surge rally dividend',
          'Reuters',
          recentTimestamp + i,
        ),
      );

      const score = scoreSentimentNLP(news, lexicon, now);
      expect(score).toBeLessThanOrEqual(100);
      expect(score).toBeGreaterThanOrEqual(-100);
    });

    it('should apply temporal decay: older news contributes less', async () => {
      const { scoreSentimentNLP } = await import('../../src/analysis/sentiment.js');
      const lexicon = buildLexicon();
      const now = new Date('2026-03-17T12:00:00Z');
      const recentTimestamp = Math.floor(now.getTime() / 1000) - 3600; // 1h ago
      const oldTimestamp = recentTimestamp - 14 * 24 * 3600; // 14 days ago

      // Use 2 items: one recent positive, one old negative (neutral baseline)
      // vs 2 items: one old positive, one recent negative
      // The recent item should dominate, so the mix should differ
      const mixRecentPositive: FinnhubNews[] = [
        makeNewsItem('Company beats earnings with strong growth', 'Reuters', recentTimestamp),
        makeNewsItem('Stock crash and plunge', 'Reuters', oldTimestamp),
      ];
      const mixRecentNegative: FinnhubNews[] = [
        makeNewsItem('Stock crash and plunge', 'Reuters', recentTimestamp),
        makeNewsItem('Company beats earnings with strong growth', 'Reuters', oldTimestamp),
      ];

      const scoreRecentPos = scoreSentimentNLP(mixRecentPositive, lexicon, now);
      const scoreRecentNeg = scoreSentimentNLP(mixRecentNegative, lexicon, now);

      // With recent positive dominating, score should be higher than when recent is negative
      expect(scoreRecentPos).toBeGreaterThan(scoreRecentNeg);
    });
  });

  describe('feature flag integration', () => {
    const originalFetch = globalThis.fetch;

    beforeEach(() => {
      vi.stubGlobal('fetch', vi.fn());
    });

    afterEach(() => {
      globalThis.fetch = originalFetch;
      vi.restoreAllMocks();
    });

    function makeMockNews(): FinnhubNews[] {
      const ts = Math.floor(new Date('2026-03-17T10:00:00Z').getTime() / 1000);
      return [
        {
          category: 'company',
          datetime: ts,
          headline: 'Strong upgrade and bullish outlook for the company',
          id: 1,
          image: '',
          related: 'AAPL',
          source: 'Reuters',
          summary: '',
          url: 'https://example.com',
        },
        {
          category: 'company',
          datetime: ts - 3600,
          headline: 'Growth beats expectations with record results',
          id: 2,
          image: '',
          related: 'AAPL',
          source: 'CNBC',
          summary: '',
          url: 'https://example.com',
        },
      ];
    }

    it('should use NLP path when v2_sentiment_nlp=true', async () => {
      const mockNews = makeMockNews();
      vi.mocked(globalThis.fetch).mockResolvedValue({
        ok: true,
        json: async () => mockNews,
      } as Response);

      const { ConfigSchema } = await import('../../src/config/schema.js');
      const { analyzeSentiment } = await import('../../src/analysis/sentiment.js');

      const config = ConfigSchema.parse({
        paths: { cache: 'data/cache' },
        api: { finnhubApiKey: 'test-key' },
        featureFlags: { v2_sentiment_nlp: true },
      });

      // Use unique ticker to avoid cache collision with other tests
      const result = await analyzeSentiment('NLPTEST', config);

      expect(result.ticker).toBe('NLPTEST');
      expect(typeof result.score).toBe('number');
      expect(result.score).toBeGreaterThanOrEqual(-100);
      expect(result.score).toBeLessThanOrEqual(100);
      expect(result.headlines.length).toBe(2);
      expect(result.materialEvents).toBeDefined();
      expect(typeof result.entryVetoed).toBe('boolean');
      expect(Object.isFrozen(result)).toBe(true);
    });

    it('should use legacy path when v2_sentiment_nlp=false', async () => {
      const mockNews = makeMockNews();
      vi.mocked(globalThis.fetch).mockResolvedValue({
        ok: true,
        json: async () => mockNews,
      } as Response);

      const { ConfigSchema } = await import('../../src/config/schema.js');
      const { analyzeSentiment, scoreSentiment } = await import('../../src/analysis/sentiment.js');

      const config = ConfigSchema.parse({
        paths: { cache: 'data/cache' },
        api: { finnhubApiKey: 'test-key' },
        featureFlags: { v2_sentiment_nlp: false },
      });

      // Use unique ticker to avoid cache collision
      const result = await analyzeSentiment('LEGTEST1', config);

      // Legacy path should produce same score as direct scoreSentiment call
      const legacyScore = scoreSentiment(mockNews.map((n) => n.headline));
      expect(result.score).toBe(legacyScore);
      expect(result.ticker).toBe('LEGTEST1');
      expect(Object.isFrozen(result)).toBe(true);
    });

    it('should use legacy path when featureFlags is missing', async () => {
      const mockNews = makeMockNews();
      vi.mocked(globalThis.fetch).mockResolvedValue({
        ok: true,
        json: async () => mockNews,
      } as Response);

      const { ConfigSchema } = await import('../../src/config/schema.js');
      const { analyzeSentiment, scoreSentiment } = await import('../../src/analysis/sentiment.js');

      const config = ConfigSchema.parse({
        paths: { cache: 'data/cache' },
        api: { finnhubApiKey: 'test-key' },
      });

      // Use unique ticker to avoid cache collision
      const result = await analyzeSentiment('LEGTEST2', config);

      const legacyScore = scoreSentiment(mockNews.map((n) => n.headline));
      expect(result.score).toBe(legacyScore);
    });

    it('should return valid SentimentResult with all required fields from both paths', async () => {
      const mockNews = makeMockNews();
      vi.mocked(globalThis.fetch).mockResolvedValue({
        ok: true,
        json: async () => mockNews,
      } as Response);

      const { ConfigSchema } = await import('../../src/config/schema.js');
      const { analyzeSentiment } = await import('../../src/analysis/sentiment.js');

      const configNlp = ConfigSchema.parse({
        paths: { cache: 'data/cache' },
        api: { finnhubApiKey: 'test-key' },
        featureFlags: { v2_sentiment_nlp: true },
      });
      const configLegacy = ConfigSchema.parse({
        paths: { cache: 'data/cache' },
        api: { finnhubApiKey: 'test-key' },
        featureFlags: { v2_sentiment_nlp: false },
      });

      // Use unique tickers to avoid cache collision
      const nlpResult = await analyzeSentiment('BOTHTEST1', configNlp);
      const legacyResult = await analyzeSentiment('BOTHTEST2', configLegacy);

      // Both must have all 5 required fields
      for (const result of [nlpResult, legacyResult]) {
        expect(result).toHaveProperty('ticker');
        expect(result).toHaveProperty('score');
        expect(result).toHaveProperty('headlines');
        expect(result).toHaveProperty('materialEvents');
        expect(result).toHaveProperty('entryVetoed');
        expect(Object.isFrozen(result)).toBe(true);
      }
    });
  });
});
