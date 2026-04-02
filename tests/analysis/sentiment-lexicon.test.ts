import { describe, it, expect } from 'vitest';
import {
  buildLexicon,
  lookupWord,
  scoreHeadlineNLP,
  FINANCIAL_OVERRIDES,
} from '../../src/analysis/sentiment-lexicon.js';

describe('sentiment-lexicon', () => {
  describe('FINANCIAL_OVERRIDES', () => {
    it('has at least 30 entries', () => {
      expect(Object.keys(FINANCIAL_OVERRIDES).length).toBeGreaterThanOrEqual(30);
    });
  });

  describe('buildLexicon', () => {
    it('returns object with 3382+ entries (AFINN base count)', () => {
      const lexicon = buildLexicon();
      expect(Object.keys(lexicon).length).toBeGreaterThanOrEqual(3382);
    });

    it('includes all FINANCIAL_OVERRIDES merged on top', () => {
      const lexicon = buildLexicon();
      for (const [word, score] of Object.entries(FINANCIAL_OVERRIDES)) {
        expect(lexicon[word]).toBe(score);
      }
    });

    it('result is frozen (immutable)', () => {
      const lexicon = buildLexicon();
      expect(Object.isFrozen(lexicon)).toBe(true);
    });
  });

  describe('lookupWord', () => {
    const lexicon = buildLexicon();

    it('returns 0 for "volatile" (overridden from AFINN)', () => {
      expect(lookupWord(lexicon, 'volatile')).toBe(0);
    });

    it('returns 3 for "beat" (financial override)', () => {
      expect(lookupWord(lexicon, 'beat')).toBe(3);
    });

    it('returns -4 for "downgrade"', () => {
      expect(lookupWord(lexicon, 'downgrade')).toBe(-4);
    });

    it('returns 4 for "upgrade"', () => {
      expect(lookupWord(lexicon, 'upgrade')).toBe(4);
    });

    it('returns -5 for "bankruptcy"', () => {
      expect(lookupWord(lexicon, 'bankruptcy')).toBe(-5);
    });

    it('returns 0 for "nonexistentword"', () => {
      expect(lookupWord(lexicon, 'nonexistentword')).toBe(0);
    });

    it('does not return values for prototype properties (hasOwnProperty guard)', () => {
      expect(lookupWord(lexicon, 'constructor')).toBe(0);
      expect(lookupWord(lexicon, 'toString')).toBe(0);
      expect(lookupWord(lexicon, '__proto__')).toBe(0);
    });
  });

  describe('scoreHeadlineNLP', () => {
    const lexicon = buildLexicon();

    it('returns positive number for "Company beats earnings expectations"', () => {
      const score = scoreHeadlineNLP('Company beats earnings expectations', lexicon);
      expect(score).toBeGreaterThan(0);
    });

    it('returns negative number for "Fraud investigation and bankruptcy filing"', () => {
      const score = scoreHeadlineNLP('Fraud investigation and bankruptcy filing', lexicon);
      expect(score).toBeLessThan(0);
    });

    it('returns 0 for empty string', () => {
      expect(scoreHeadlineNLP('', lexicon)).toBe(0);
    });

    it('is case-insensitive', () => {
      const lower = scoreHeadlineNLP('upgrade', lexicon);
      const upper = scoreHeadlineNLP('UPGRADE', lexicon);
      const mixed = scoreHeadlineNLP('Upgrade', lexicon);
      expect(lower).toBe(upper);
      expect(lower).toBe(mixed);
    });
  });
});
