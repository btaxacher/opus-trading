import { describe, it, expect } from 'vitest';
import {
  computeTemporalDecay,
  getSourceCredibility,
} from '../../src/analysis/sentiment-weights.js';

describe('sentiment-weights', () => {
  describe('computeTemporalDecay', () => {
    // Use fixed reference date for deterministic results
    const referenceDate = new Date('2026-03-17T12:00:00Z');
    const refUnix = Math.floor(referenceDate.getTime() / 1000);

    it('returns 1.0 for current news (same time)', () => {
      expect(computeTemporalDecay(refUnix, referenceDate)).toBeCloseTo(1.0, 5);
    });

    it('returns ~0.707 for 7 calendar days ago (~5 trading days)', () => {
      // 7 calendar days * 5/7 = 5 trading days
      // decay = 0.5^(5/10) = 0.5^0.5 = ~0.707
      const sevenDaysAgo = refUnix - 7 * 24 * 60 * 60;
      expect(computeTemporalDecay(sevenDaysAgo, referenceDate)).toBeCloseTo(0.707, 2);
    });

    it('returns ~0.5 for 14 calendar days ago (~10 trading days)', () => {
      // 14 calendar days * 5/7 = 10 trading days
      // decay = 0.5^(10/10) = 0.5
      const fourteenDaysAgo = refUnix - 14 * 24 * 60 * 60;
      expect(computeTemporalDecay(fourteenDaysAgo, referenceDate)).toBeCloseTo(0.5, 5);
    });

    it('uses trading days approximation (calendarDays * 5/7)', () => {
      // 21 calendar days * 5/7 = 15 trading days
      // decay = 0.5^(15/10) = 0.5^1.5 = ~0.354
      const twentyOneDaysAgo = refUnix - 21 * 24 * 60 * 60;
      expect(computeTemporalDecay(twentyOneDaysAgo, referenceDate)).toBeCloseTo(0.354, 2);
    });

    it('never returns negative', () => {
      // Very old news (1 year ago)
      const oneYearAgo = refUnix - 365 * 24 * 60 * 60;
      const decay = computeTemporalDecay(oneYearAgo, referenceDate);
      expect(decay).toBeGreaterThanOrEqual(0);
    });

    it('returns 1.0 for future date (clamped)', () => {
      const futureNews = refUnix + 24 * 60 * 60; // 1 day in the future
      expect(computeTemporalDecay(futureNews, referenceDate)).toBeCloseTo(1.0, 5);
    });
  });

  describe('getSourceCredibility', () => {
    it('returns 1.5 for "Reuters"', () => {
      expect(getSourceCredibility('Reuters')).toBe(1.5);
    });

    it('returns 1.5 for "Bloomberg"', () => {
      expect(getSourceCredibility('Bloomberg')).toBe(1.5);
    });

    it('returns 1.0 for "CNBC"', () => {
      expect(getSourceCredibility('CNBC')).toBe(1.0);
    });

    it('returns 1.0 for "MarketWatch"', () => {
      expect(getSourceCredibility('MarketWatch')).toBe(1.0);
    });

    it('returns 1.0 for "Wall Street Journal"', () => {
      expect(getSourceCredibility('Wall Street Journal')).toBe(1.0);
    });

    it('returns 0.5 for "SeekingAlpha"', () => {
      expect(getSourceCredibility('SeekingAlpha')).toBe(0.5);
    });

    it('returns 0.5 for "Benzinga"', () => {
      expect(getSourceCredibility('Benzinga')).toBe(0.5);
    });

    it('returns 0.5 for "Unknown Blog" (default)', () => {
      expect(getSourceCredibility('Unknown Blog')).toBe(0.5);
    });

    it('returns 0.5 for empty string (default)', () => {
      expect(getSourceCredibility('')).toBe(0.5);
    });

    it('is case-insensitive', () => {
      expect(getSourceCredibility('reuters')).toBe(1.5);
      expect(getSourceCredibility('REUTERS')).toBe(1.5);
      expect(getSourceCredibility('cnbc')).toBe(1.0);
      expect(getSourceCredibility('seekingalpha')).toBe(0.5);
    });
  });
});
