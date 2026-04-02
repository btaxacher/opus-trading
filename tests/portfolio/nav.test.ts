import { describe, it, expect } from 'vitest';
import { calculateNAV } from '../../src/portfolio/nav.js';
import type { PortfolioState } from '../../src/portfolio/types.js';

describe('calculateNAV', () => {
  const emptyPortfolio: PortfolioState = {
    cash: 20000,
    positions: [],
    lastUpdated: '2026-03-14T12:00:00.000Z',
  };

  const portfolioWithPositions: PortfolioState = {
    cash: 15000,
    positions: [
      {
        ticker: 'AAPL',
        shares: 10,
        avgCost: 150,
        sector: 'Technology',
        entryDate: '2026-03-01T00:00:00.000Z',
      },
      {
        ticker: 'MSFT',
        shares: 5,
        avgCost: 400,
        sector: 'Technology',
        entryDate: '2026-03-05T00:00:00.000Z',
      },
    ],
    lastUpdated: '2026-03-14T12:00:00.000Z',
  };

  const timestamp = new Date('2026-03-14T16:00:00.000Z');

  it('should return nav = cash for empty positions', () => {
    const result = calculateNAV(emptyPortfolio, {}, timestamp);
    expect(result.nav).toBe(20000);
    expect(result.cash).toBe(20000);
    expect(result.invested).toBe(0);
    expect(result.positions).toEqual([]);
    expect(result.priceTimestamp).toEqual(timestamp);
  });

  it('should calculate nav = cash + sum(shares * price) with positions', () => {
    const prices = { AAPL: 165, MSFT: 420 };
    const result = calculateNAV(portfolioWithPositions, prices, timestamp);

    // AAPL: 10 * 165 = 1650
    // MSFT: 5 * 420 = 2100
    // invested = 1650 + 2100 = 3750
    // nav = 15000 + 3750 = 18750
    expect(result.nav).toBe(18750);
    expect(result.cash).toBe(15000);
    expect(result.invested).toBe(3750);
    expect(result.positions).toHaveLength(2);
  });

  it('should compute per-position P&L correctly', () => {
    const prices = { AAPL: 165, MSFT: 420 };
    const result = calculateNAV(portfolioWithPositions, prices, timestamp);

    const aapl = result.positions.find((p) => p.ticker === 'AAPL');
    expect(aapl).toBeDefined();
    // AAPL: bought at 150, now 165 => P&L = 10*(165-150) = 150
    expect(aapl!.marketValue).toBe(1650);
    expect(aapl!.pnl).toBe(150);
    // P&L% = (150 / (10*150)) * 100 = 10%
    expect(aapl!.pnlPct).toBeCloseTo(10, 2);

    const msft = result.positions.find((p) => p.ticker === 'MSFT');
    expect(msft).toBeDefined();
    // MSFT: bought at 400, now 420 => P&L = 5*(420-400) = 100
    expect(msft!.marketValue).toBe(2100);
    expect(msft!.pnl).toBe(100);
    // P&L% = (100 / (5*400)) * 100 = 5%
    expect(msft!.pnlPct).toBeCloseTo(5, 2);
  });

  it('should skip position and add warning if price is missing', () => {
    const prices = { AAPL: 165 }; // Missing MSFT
    const result = calculateNAV(portfolioWithPositions, prices, timestamp);

    // Only AAPL should be in positions
    expect(result.positions).toHaveLength(1);
    expect(result.positions[0].ticker).toBe('AAPL');
    // NAV = cash + AAPL only
    expect(result.nav).toBe(15000 + 1650);
    expect(result.invested).toBe(1650);
    // Warning about MSFT
    expect(result.warnings).toHaveLength(1);
    expect(result.warnings[0]).toContain('MSFT');
  });

  describe('with FX conversion', () => {
    it('should convert USD positions to EUR when fxRate provided', () => {
      // AAPL: 10 shares * $108 = $1080 USD / 1.08 = 1000 EUR
      // MSFT: 5 shares * $216 = $1080 USD / 1.08 = 1000 EUR
      const prices = { AAPL: 108, MSFT: 216 };
      const result = calculateNAV(portfolioWithPositions, prices, timestamp, 1.08);

      // invested = 1000 + 1000 = 2000 EUR
      expect(result.invested).toBeCloseTo(2000, 2);
      // nav = 15000 (cash EUR) + 2000 (invested EUR) = 17000
      expect(result.nav).toBeCloseTo(17000, 2);
      expect(result.fxRate).toBe(1.08);
    });

    it('should convert individual position marketValue to EUR', () => {
      // 10 shares * $108 = $1080 / 1.08 = 1000 EUR
      const prices = { AAPL: 108, MSFT: 216 };
      const result = calculateNAV(portfolioWithPositions, prices, timestamp, 1.08);

      const aapl = result.positions.find((p) => p.ticker === 'AAPL');
      expect(aapl).toBeDefined();
      expect(aapl!.marketValue).toBeCloseTo(1000, 2);
    });

    it('should behave as before when fxRate is undefined (backward compatible)', () => {
      const prices = { AAPL: 165, MSFT: 420 };
      const result = calculateNAV(portfolioWithPositions, prices, timestamp);

      // No conversion: AAPL 10*165=1650, MSFT 5*420=2100, invested=3750
      expect(result.invested).toBe(3750);
      expect(result.nav).toBe(18750);
      expect(result.fxRate).toBeUndefined();
    });
  });
});
