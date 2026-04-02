import { describe, it, expect } from 'vitest';
import {
  analyzeConsecutiveLosses,
  checkConsecutiveLossRisk,
} from '../../src/portfolio/risk-v2.js';
import type { TradeRecord } from '../../src/portfolio/risk-v2.js';

/**
 * Consecutive loss streak detection tests (RISK-03).
 *
 * Rules:
 * - Only closed SELL trades count (not open BUY positions)
 * - 3+ consecutive losses -> risk halved to 1%
 * - 5+ consecutive losses -> 48h entry pause
 * - First winning SELL resets the counter
 */

function makeTrade(
  overrides: Partial<TradeRecord> & Pick<TradeRecord, 'ticker' | 'side' | 'price' | 'timestamp'>,
): TradeRecord {
  return {
    id: `trade-${Math.random().toString(36).slice(2, 8)}`,
    shares: 10,
    sector: 'Technology',
    ...overrides,
  };
}

describe('analyzeConsecutiveLosses', () => {
  const BASE_RISK = 2;
  const NOW = new Date('2026-03-17T12:00:00Z');

  it('no trades -> 0 consecutive losses, 2% risk, not paused', () => {
    const result = analyzeConsecutiveLosses([], BASE_RISK, NOW);
    expect(result.consecutiveLosses).toBe(0);
    expect(result.riskPctOverride).toBe(2);
    expect(result.entryPaused).toBe(false);
    expect(result.pauseExpiresAt).toBeNull();
  });

  it('1 BUY (no SELL yet) -> 0 consecutive losses (open positions do not count)', () => {
    const trades: TradeRecord[] = [
      makeTrade({ ticker: 'AAPL', side: 'BUY', price: 150, timestamp: '2026-03-10T10:00:00Z' }),
    ];
    const result = analyzeConsecutiveLosses(trades, BASE_RISK, NOW);
    expect(result.consecutiveLosses).toBe(0);
    expect(result.riskPctOverride).toBe(2);
    expect(result.entryPaused).toBe(false);
  });

  it('1 winning closed trade (SELL > BUY) -> 0 consecutive losses', () => {
    const trades: TradeRecord[] = [
      makeTrade({ ticker: 'AAPL', side: 'BUY', price: 100, timestamp: '2026-03-01T10:00:00Z' }),
      makeTrade({ ticker: 'AAPL', side: 'SELL', price: 110, timestamp: '2026-03-05T10:00:00Z' }),
    ];
    const result = analyzeConsecutiveLosses(trades, BASE_RISK, NOW);
    expect(result.consecutiveLosses).toBe(0);
    expect(result.riskPctOverride).toBe(2);
  });

  it('2 consecutive losing trades -> 2 losses, 2% risk, not paused', () => {
    const trades: TradeRecord[] = [
      makeTrade({ ticker: 'AAPL', side: 'BUY', price: 100, timestamp: '2026-03-01T10:00:00Z' }),
      makeTrade({ ticker: 'AAPL', side: 'SELL', price: 90, timestamp: '2026-03-03T10:00:00Z' }),
      makeTrade({ ticker: 'MSFT', side: 'BUY', price: 300, timestamp: '2026-03-04T10:00:00Z' }),
      makeTrade({ ticker: 'MSFT', side: 'SELL', price: 280, timestamp: '2026-03-06T10:00:00Z' }),
    ];
    const result = analyzeConsecutiveLosses(trades, BASE_RISK, NOW);
    expect(result.consecutiveLosses).toBe(2);
    expect(result.riskPctOverride).toBe(2);
    expect(result.entryPaused).toBe(false);
  });

  it('3 consecutive losing trades -> 3 losses, 1% risk (halved), not paused', () => {
    const trades: TradeRecord[] = [
      makeTrade({ ticker: 'AAPL', side: 'BUY', price: 100, timestamp: '2026-03-01T10:00:00Z' }),
      makeTrade({ ticker: 'AAPL', side: 'SELL', price: 90, timestamp: '2026-03-02T10:00:00Z' }),
      makeTrade({ ticker: 'MSFT', side: 'BUY', price: 300, timestamp: '2026-03-03T10:00:00Z' }),
      makeTrade({ ticker: 'MSFT', side: 'SELL', price: 280, timestamp: '2026-03-04T10:00:00Z' }),
      makeTrade({ ticker: 'GOOGL', side: 'BUY', price: 150, timestamp: '2026-03-05T10:00:00Z' }),
      makeTrade({ ticker: 'GOOGL', side: 'SELL', price: 140, timestamp: '2026-03-06T10:00:00Z' }),
    ];
    const result = analyzeConsecutiveLosses(trades, BASE_RISK, NOW);
    expect(result.consecutiveLosses).toBe(3);
    expect(result.riskPctOverride).toBe(1);
    expect(result.entryPaused).toBe(false);
  });

  it('5 consecutive losing trades -> 5 losses, 1% risk, paused=true, pauseExpiresAt = 5th loss + 48h', () => {
    const fifthLossTimestamp = '2026-03-16T10:00:00Z';
    const trades: TradeRecord[] = [
      makeTrade({ ticker: 'A', side: 'BUY', price: 100, timestamp: '2026-03-01T10:00:00Z' }),
      makeTrade({ ticker: 'A', side: 'SELL', price: 90, timestamp: '2026-03-02T10:00:00Z' }),
      makeTrade({ ticker: 'B', side: 'BUY', price: 200, timestamp: '2026-03-03T10:00:00Z' }),
      makeTrade({ ticker: 'B', side: 'SELL', price: 190, timestamp: '2026-03-04T10:00:00Z' }),
      makeTrade({ ticker: 'C', side: 'BUY', price: 50, timestamp: '2026-03-05T10:00:00Z' }),
      makeTrade({ ticker: 'C', side: 'SELL', price: 45, timestamp: '2026-03-06T10:00:00Z' }),
      makeTrade({ ticker: 'D', side: 'BUY', price: 80, timestamp: '2026-03-07T10:00:00Z' }),
      makeTrade({ ticker: 'D', side: 'SELL', price: 70, timestamp: '2026-03-08T10:00:00Z' }),
      makeTrade({ ticker: 'E', side: 'BUY', price: 120, timestamp: '2026-03-09T10:00:00Z' }),
      makeTrade({ ticker: 'E', side: 'SELL', price: 110, timestamp: fifthLossTimestamp }),
    ];
    const now = new Date('2026-03-17T08:00:00Z'); // within 48h of 5th loss
    const result = analyzeConsecutiveLosses(trades, BASE_RISK, now);
    expect(result.consecutiveLosses).toBe(5);
    expect(result.riskPctOverride).toBe(1);
    expect(result.entryPaused).toBe(true);
    expect(result.pauseExpiresAt).toBe('2026-03-18T10:00:00.000Z'); // +48h
  });

  it('4 losses then 1 win -> 0 consecutive losses (win resets)', () => {
    const trades: TradeRecord[] = [
      makeTrade({ ticker: 'A', side: 'BUY', price: 100, timestamp: '2026-03-01T10:00:00Z' }),
      makeTrade({ ticker: 'A', side: 'SELL', price: 90, timestamp: '2026-03-02T10:00:00Z' }),
      makeTrade({ ticker: 'B', side: 'BUY', price: 200, timestamp: '2026-03-03T10:00:00Z' }),
      makeTrade({ ticker: 'B', side: 'SELL', price: 190, timestamp: '2026-03-04T10:00:00Z' }),
      makeTrade({ ticker: 'C', side: 'BUY', price: 50, timestamp: '2026-03-05T10:00:00Z' }),
      makeTrade({ ticker: 'C', side: 'SELL', price: 45, timestamp: '2026-03-06T10:00:00Z' }),
      makeTrade({ ticker: 'D', side: 'BUY', price: 80, timestamp: '2026-03-07T10:00:00Z' }),
      makeTrade({ ticker: 'D', side: 'SELL', price: 70, timestamp: '2026-03-08T10:00:00Z' }),
      // Win resets the streak
      makeTrade({ ticker: 'F', side: 'BUY', price: 60, timestamp: '2026-03-09T10:00:00Z' }),
      makeTrade({ ticker: 'F', side: 'SELL', price: 75, timestamp: '2026-03-10T10:00:00Z' }),
    ];
    const result = analyzeConsecutiveLosses(trades, BASE_RISK, NOW);
    expect(result.consecutiveLosses).toBe(0);
    expect(result.riskPctOverride).toBe(2);
    expect(result.entryPaused).toBe(false);
  });

  it('3 losses, 1 win, 2 losses -> 2 consecutive losses (reset by win)', () => {
    const trades: TradeRecord[] = [
      // 3 losses
      makeTrade({ ticker: 'A', side: 'BUY', price: 100, timestamp: '2026-03-01T10:00:00Z' }),
      makeTrade({ ticker: 'A', side: 'SELL', price: 90, timestamp: '2026-03-02T10:00:00Z' }),
      makeTrade({ ticker: 'B', side: 'BUY', price: 200, timestamp: '2026-03-03T10:00:00Z' }),
      makeTrade({ ticker: 'B', side: 'SELL', price: 190, timestamp: '2026-03-04T10:00:00Z' }),
      makeTrade({ ticker: 'C', side: 'BUY', price: 50, timestamp: '2026-03-05T10:00:00Z' }),
      makeTrade({ ticker: 'C', side: 'SELL', price: 45, timestamp: '2026-03-06T10:00:00Z' }),
      // 1 win (resets)
      makeTrade({ ticker: 'D', side: 'BUY', price: 80, timestamp: '2026-03-07T10:00:00Z' }),
      makeTrade({ ticker: 'D', side: 'SELL', price: 90, timestamp: '2026-03-08T10:00:00Z' }),
      // 2 more losses
      makeTrade({ ticker: 'E', side: 'BUY', price: 120, timestamp: '2026-03-09T10:00:00Z' }),
      makeTrade({ ticker: 'E', side: 'SELL', price: 110, timestamp: '2026-03-10T10:00:00Z' }),
      makeTrade({ ticker: 'F', side: 'BUY', price: 60, timestamp: '2026-03-11T10:00:00Z' }),
      makeTrade({ ticker: 'F', side: 'SELL', price: 55, timestamp: '2026-03-12T10:00:00Z' }),
    ];
    const result = analyzeConsecutiveLosses(trades, BASE_RISK, NOW);
    expect(result.consecutiveLosses).toBe(2);
    expect(result.riskPctOverride).toBe(2);
  });

  it('mixed tickers (loss on AAPL, loss on MSFT) counts as 2 consecutive losses', () => {
    const trades: TradeRecord[] = [
      makeTrade({ ticker: 'AAPL', side: 'BUY', price: 150, timestamp: '2026-03-01T10:00:00Z' }),
      makeTrade({ ticker: 'MSFT', side: 'BUY', price: 300, timestamp: '2026-03-02T10:00:00Z' }),
      makeTrade({ ticker: 'AAPL', side: 'SELL', price: 140, timestamp: '2026-03-03T10:00:00Z' }),
      makeTrade({ ticker: 'MSFT', side: 'SELL', price: 290, timestamp: '2026-03-04T10:00:00Z' }),
    ];
    const result = analyzeConsecutiveLosses(trades, BASE_RISK, NOW);
    expect(result.consecutiveLosses).toBe(2);
  });
});

describe('checkConsecutiveLossRisk', () => {
  it('returns passed=false when 5+ losses and within 48h pause', () => {
    const result = checkConsecutiveLossRisk({
      consecutiveLosses: 5,
      riskPctOverride: 1,
      entryPaused: true,
      pauseExpiresAt: '2026-03-19T10:00:00.000Z',
    });
    expect(result.rule).toBe('consecutiveLoss');
    expect(result.passed).toBe(false);
    expect(result.currentValue).toBe(5);
    expect(result.limit).toBe(5);
    expect(result.severity).toBe('circuit-breaker');
  });

  it('returns passed=true when 5+ losses but 48h has elapsed (not paused)', () => {
    const result = checkConsecutiveLossRisk({
      consecutiveLosses: 5,
      riskPctOverride: 1,
      entryPaused: false,
      pauseExpiresAt: null,
    });
    expect(result.rule).toBe('consecutiveLoss');
    expect(result.passed).toBe(true);
    expect(result.currentValue).toBe(5);
    expect(result.severity).toBe('warning');
  });

  it('returns passed=true and severity warning when 3 losses (no pause)', () => {
    const result = checkConsecutiveLossRisk({
      consecutiveLosses: 3,
      riskPctOverride: 1,
      entryPaused: false,
      pauseExpiresAt: null,
    });
    expect(result.passed).toBe(true);
    expect(result.severity).toBe('warning');
    expect(result.description).toContain('3');
  });
});
