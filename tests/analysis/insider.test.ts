import { describe, it, expect } from 'vitest';
import { computeInsiderScore, inferRoleWeight } from '../../src/analysis/insider.js';
import type { FMPInsiderTrade } from '../../src/data/fmp.js';

function makeTrade(overrides: Partial<FMPInsiderTrade> = {}): FMPInsiderTrade {
  return {
    symbol: 'AAPL',
    transactionDate: '2026-03-10',
    reportingName: 'John Doe',
    transactionType: 'P-Purchase',
    securitiesTransacted: 1000,
    price: 100,
    securitiesOwned: 50000,
    acquistionOrDisposition: 'A',
    formType: '4',
    securityName: 'Common Stock',
    ...overrides,
  };
}

describe('insider', () => {
  describe('inferRoleWeight', () => {
    it('should return 1.0 for CEO', () => {
      expect(inferRoleWeight('Tim Cook CEO')).toBe(1.0);
    });

    it('should return 0.85 for CFO', () => {
      expect(inferRoleWeight('Luca Maestri CFO')).toBe(0.85);
    });

    it('should return 0.3 for unknown roles', () => {
      expect(inferRoleWeight('Random Employee')).toBe(0.3);
    });

    it('should be case-insensitive', () => {
      expect(inferRoleWeight('chief executive officer')).toBe(1.0);
    });
  });

  describe('computeInsiderScore', () => {
    it('should return score=0 for empty array', () => {
      const result = computeInsiderScore([], 'AAPL');
      expect(result.score).toBe(0);
      expect(result.clusterDetected).toBe(false);
      expect(result.totalPurchaseValue).toBe(0);
      expect(result.latestTradeDate).toBeNull();
    });

    it('should return score=0 when no P-Purchase transactions exist', () => {
      const trades = [
        makeTrade({ transactionType: 'S-Sale' }),
        makeTrade({ transactionType: 'M-Exempt' }),
        makeTrade({ transactionType: 'A-Award' }),
      ];
      const result = computeInsiderScore(trades, 'AAPL');
      expect(result.score).toBe(0);
    });

    it('should compute score > 0 for valid P-Purchase transactions', () => {
      const trades = [
        makeTrade({
          transactionType: 'P-Purchase',
          reportingName: 'CEO Test',
          securitiesTransacted: 5000,
          price: 150,
        }),
      ];
      const result = computeInsiderScore(trades, 'AAPL');
      expect(result.score).toBeGreaterThan(0);
    });

    it('should produce higher score for CEO than VP with same value and date', () => {
      const ceoTrades = [
        makeTrade({ reportingName: 'John CEO', securitiesTransacted: 1000, price: 100 }),
      ];
      const vpTrades = [
        makeTrade({ reportingName: 'Jane VP', securitiesTransacted: 1000, price: 100 }),
      ];
      const ceoResult = computeInsiderScore(ceoTrades, 'AAPL');
      const vpResult = computeInsiderScore(vpTrades, 'AAPL');
      expect(ceoResult.score).toBeGreaterThan(vpResult.score);
    });

    it('should score recent purchases higher than old purchases', () => {
      const today = new Date();
      const recentDate = new Date(today);
      recentDate.setDate(recentDate.getDate() - 5);
      const oldDate = new Date(today);
      oldDate.setDate(oldDate.getDate() - 80);

      const recentTrades = [
        makeTrade({
          transactionDate: recentDate.toISOString().slice(0, 10),
          reportingName: 'CEO Test',
          securitiesTransacted: 1000,
          price: 100,
        }),
      ];
      const oldTrades = [
        makeTrade({
          transactionDate: oldDate.toISOString().slice(0, 10),
          reportingName: 'CEO Test',
          securitiesTransacted: 1000,
          price: 100,
        }),
      ];
      const recentResult = computeInsiderScore(recentTrades, 'AAPL');
      const oldResult = computeInsiderScore(oldTrades, 'AAPL');
      expect(recentResult.score).toBeGreaterThan(oldResult.score);
    });

    it('should detect cluster when 3+ purchases within 30 days', () => {
      const trades = [
        makeTrade({ transactionDate: '2026-03-05', reportingName: 'CEO A' }),
        makeTrade({ transactionDate: '2026-03-10', reportingName: 'CFO B' }),
        makeTrade({ transactionDate: '2026-03-15', reportingName: 'Director C' }),
      ];
      const result = computeInsiderScore(trades, 'AAPL');
      expect(result.clusterDetected).toBe(true);
    });

    it('should not detect cluster when fewer than 3 purchases within 30 days', () => {
      const trades = [
        makeTrade({ transactionDate: '2026-01-05', reportingName: 'CEO A' }),
        makeTrade({ transactionDate: '2026-03-10', reportingName: 'CFO B' }),
      ];
      const result = computeInsiderScore(trades, 'AAPL');
      expect(result.clusterDetected).toBe(false);
    });

    it('should sum totalPurchaseValue for P-Purchase trades', () => {
      const trades = [
        makeTrade({ securitiesTransacted: 1000, price: 50 }),
        makeTrade({ securitiesTransacted: 2000, price: 75 }),
      ];
      const result = computeInsiderScore(trades, 'AAPL');
      expect(result.totalPurchaseValue).toBe(1000 * 50 + 2000 * 75);
    });

    it('should set latestTradeDate to the most recent transaction', () => {
      const trades = [
        makeTrade({ transactionDate: '2026-03-01' }),
        makeTrade({ transactionDate: '2026-03-15' }),
        makeTrade({ transactionDate: '2026-03-10' }),
      ];
      const result = computeInsiderScore(trades, 'AAPL');
      expect(result.latestTradeDate).toBe('2026-03-15');
    });

    it('should exclude trades outside lookbackDays', () => {
      const today = new Date();
      const oldDate = new Date(today);
      oldDate.setDate(oldDate.getDate() - 100);

      const trades = [
        makeTrade({
          transactionDate: oldDate.toISOString().slice(0, 10),
          reportingName: 'CEO Test',
          securitiesTransacted: 5000,
          price: 200,
        }),
      ];
      const result = computeInsiderScore(trades, 'AAPL', 90);
      expect(result.score).toBe(0);
      expect(result.totalPurchaseValue).toBe(0);
    });

    it('should apply sell penalty for S-Sale transactions', () => {
      const trades = [
        makeTrade({ transactionType: 'P-Purchase', securitiesTransacted: 1000, price: 100, reportingName: 'CEO Test' }),
        makeTrade({ transactionType: 'S-Sale', securitiesTransacted: 5000, price: 100, reportingName: 'CEO Test' }),
      ];
      const result = computeInsiderScore(trades, 'AAPL');
      expect(result.sellPenalty).toBeGreaterThan(0);
      expect(result.totalSaleValue).toBe(500_000);
      // Net score should be lower than buy-only score
      const buyOnly = computeInsiderScore(
        [makeTrade({ securitiesTransacted: 1000, price: 100, reportingName: 'CEO Test' })],
        'AAPL',
      );
      expect(result.score).toBeLessThan(buyOnly.score);
    });

    it('should set heavySellingFlag for large C-suite sale', () => {
      const trades = [
        makeTrade({
          transactionType: 'S-Sale',
          securitiesTransacted: 10000,
          price: 100,
          reportingName: 'CEO John Smith',
        }),
      ];
      const result = computeInsiderScore(trades, 'AAPL');
      expect(result.heavySellingFlag).toBe(true);
      expect(result.totalSaleValue).toBe(1_000_000);
    });

    it('should not set heavySellingFlag for small sale', () => {
      const trades = [
        makeTrade({
          transactionType: 'S-Sale',
          securitiesTransacted: 100,
          price: 50,
          reportingName: 'VP Minor',
        }),
      ];
      const result = computeInsiderScore(trades, 'AAPL');
      expect(result.heavySellingFlag).toBe(false);
    });

    it('should include both buys and sells in trade summaries', () => {
      const trades = [
        makeTrade({ transactionType: 'P-Purchase', reportingName: 'CEO A' }),
        makeTrade({ transactionType: 'S-Sale', reportingName: 'CFO B' }),
      ];
      const result = computeInsiderScore(trades, 'AAPL');
      expect(result.trades).toHaveLength(2);
    });
  });
});
