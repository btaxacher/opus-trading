import { describe, it, expect } from 'vitest';
import { toYahooTicker, EXCHANGE_SUFFIX, populateYahooTickers } from '../../src/universe/ticker-map.js';
import type { UniverseStock } from '../../src/analysis/types.js';

describe('ticker-map', () => {
  describe('EXCHANGE_SUFFIX', () => {
    it('should map XETRA to .DE', () => {
      expect(EXCHANGE_SUFFIX['XETRA']).toBe('.DE');
    });

    it('should map EURONEXT to .PA', () => {
      expect(EXCHANGE_SUFFIX['EURONEXT']).toBe('.PA');
    });

    it('should map SIX to .SW', () => {
      expect(EXCHANGE_SUFFIX['SIX']).toBe('.SW');
    });

    it('should map NYSE to empty string', () => {
      expect(EXCHANGE_SUFFIX['NYSE']).toBe('');
    });

    it('should map NASDAQ to empty string', () => {
      expect(EXCHANGE_SUFFIX['NASDAQ']).toBe('');
    });
  });

  describe('toYahooTicker', () => {
    it('should return AAPL unchanged for NASDAQ (no suffix for US)', () => {
      expect(toYahooTicker('AAPL', 'NASDAQ')).toBe('AAPL');
    });

    it('should return AAPL unchanged for NYSE (no suffix for US)', () => {
      expect(toYahooTicker('JPM', 'NYSE')).toBe('JPM');
    });

    it('should append .DE for XETRA exchange', () => {
      expect(toYahooTicker('SAP', 'XETRA')).toBe('SAP.DE');
    });

    it('should append .PA for EURONEXT exchange', () => {
      expect(toYahooTicker('AIR', 'EURONEXT')).toBe('AIR.PA');
    });

    it('should append .SW for SIX exchange', () => {
      expect(toYahooTicker('NESN', 'SIX')).toBe('NESN.SW');
    });

    it('should return ticker as-is if it already contains a dot (suffix present)', () => {
      expect(toYahooTicker('SIE.DE', 'XETRA')).toBe('SIE.DE');
    });

    it('should return ticker unchanged for unknown exchange (default no suffix)', () => {
      expect(toYahooTicker('XYZ', 'LSE')).toBe('XYZ');
    });
  });

  describe('populateYahooTickers', () => {
    it('should add yahooTicker field to each stock', () => {
      const stocks: UniverseStock[] = [
        { ticker: 'AAPL', name: 'Apple', sector: 'Tech', marketCapBln: 3000, avgVolume: 50000000, exchange: 'NASDAQ' },
        { ticker: 'SAP', name: 'SAP SE', sector: 'Tech', marketCapBln: 280, avgVolume: 2200000, exchange: 'XETRA' },
        { ticker: 'SIE.DE', name: 'Siemens', sector: 'Industrial', marketCapBln: 150, avgVolume: 1800000, exchange: 'XETRA' },
      ];

      const result = populateYahooTickers(stocks);

      expect(result[0].yahooTicker).toBe('AAPL');
      expect(result[1].yahooTicker).toBe('SAP.DE');
      expect(result[2].yahooTicker).toBe('SIE.DE');
    });

    it('should not mutate the original array', () => {
      const stocks: UniverseStock[] = [
        { ticker: 'AAPL', name: 'Apple', sector: 'Tech', marketCapBln: 3000, avgVolume: 50000000, exchange: 'NASDAQ' },
      ];

      const result = populateYahooTickers(stocks);

      expect(result).not.toBe(stocks);
      expect(stocks[0]).not.toHaveProperty('yahooTicker');
    });
  });
});
