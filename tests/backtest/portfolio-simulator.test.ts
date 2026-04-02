import { describe, it, expect } from 'vitest';
import { simulatePortfolio } from '../../src/backtest/portfolio-simulator.js';
import type {
  DailySignal,
  PortfolioSimConfig,
  SimulationResult,
} from '../../src/backtest/types.js';
import type { ScoringWeights } from '../../src/decision/types.js';

// ── Test Helpers ──────────────────────────────────────────────────────

const DEFAULT_WEIGHTS: ScoringWeights = {
  technical: 0.35,
  fundamental: 0.30,
  sentiment: 0.10,
  regime: 0.25,
};

function makeConfig(overrides: Partial<PortfolioSimConfig> = {}): PortfolioSimConfig {
  return {
    startingCash: 100_000,
    slippagePct: 0.001,
    maxRiskPerTradePct: 2,
    maxPositionPct: 15,
    goThreshold: 65,
    exitThreshold: 40,
    maxHoldingDays: 30,
    maxPositions: 5,
    scoringWeights: DEFAULT_WEIGHTS,
    ...overrides,
  };
}

function makeSignal(date: string, compositeScore: number, close: number): DailySignal {
  return {
    date,
    technicalScore: compositeScore * 0.58,
    regimeScore: compositeScore * 0.42,
    compositeScore,
    close,
    pattern: null,
  };
}

function makeDateRange(startDate: string, days: number, score: number, close: number): DailySignal[] {
  const signals: DailySignal[] = [];
  const start = new Date(startDate);
  for (let i = 0; i < days; i++) {
    const d = new Date(start);
    d.setDate(d.getDate() + i);
    // Skip weekends
    if (d.getDay() === 0 || d.getDay() === 6) continue;
    const dateStr = d.toISOString().slice(0, 10);
    signals.push(makeSignal(dateStr, score, close));
  }
  return signals;
}

// ── Tests ─────────────────────────────────────────────────────────────

describe('simulatePortfolio', () => {
  describe('empty signals', () => {
    it('returns starting cash equity curve, zero trades, null metrics', () => {
      const config = makeConfig();
      const tickerSignals = new Map<string, readonly DailySignal[]>();
      const result = simulatePortfolio(config, tickerSignals);

      expect(result.equityCurve).toHaveLength(0);
      expect(result.trades).toHaveLength(0);
      expect(result.metrics.totalTrades).toBe(0);
      expect(result.metrics.sharpe).toBeNull();
      expect(result.metrics.sortino).toBeNull();
      expect(result.metrics.maxDrawdownPct).toBe(0);
      expect(result.metrics.winRate).toBe(0);
      expect(result.metrics.avgRR).toBe(0);
      expect(result.metrics.totalReturn).toBe(0);
      expect(result.metrics.patternStats).toEqual([]);
      expect(result.config).toEqual(config);
    });
  });

  describe('single BUY signal above goThreshold', () => {
    it('creates a BUY trade with slippage-adjusted price', () => {
      const config = makeConfig({ goThreshold: 65 });
      const signals: DailySignal[] = [
        makeSignal('2025-01-02', 70, 100), // above goThreshold
      ];
      const tickerSignals = new Map([['AAPL', signals]]);
      const result = simulatePortfolio(config, tickerSignals);

      // Should have at least one trade (BUY)
      const buys = result.trades.filter((t) => t.side === 'BUY');
      expect(buys.length).toBeGreaterThanOrEqual(1);

      const buy = buys[0];
      expect(buy.ticker).toBe('AAPL');
      expect(buy.side).toBe('BUY');
      // Slippage: BUY at close * (1 + 0.001) = 100 * 1.001 = 100.1
      expect(buy.price).toBeCloseTo(100.1, 4);
      expect(buy.rawPrice).toBe(100);
    });
  });

  describe('BUY then SELL on score exit', () => {
    it('records trade with correct P&L and R-multiple', () => {
      const config = makeConfig({ goThreshold: 65, exitThreshold: 40 });
      const signals: DailySignal[] = [
        makeSignal('2025-01-02', 70, 100),  // BUY signal
        makeSignal('2025-01-03', 72, 102),  // still holding
        makeSignal('2025-01-06', 35, 105),  // score drops below exitThreshold -> SELL
      ];
      const tickerSignals = new Map([['AAPL', signals]]);
      const result = simulatePortfolio(config, tickerSignals);

      const sells = result.trades.filter((t) => t.side === 'SELL');
      expect(sells).toHaveLength(1);

      const sell = sells[0];
      expect(sell.ticker).toBe('AAPL');
      expect(sell.exitReason).toBe('score-exit');
      // SELL price = 105 * (1 - 0.001) = 104.895
      expect(sell.price).toBeCloseTo(104.895, 3);
      // P&L per share = sellPrice - buyPrice = 104.895 - 100.1 = 4.795
      // shares * pnlPerShare should be the total pnl
      expect(sell.pnl).toBeDefined();
      expect(sell.pnl!).toBeGreaterThan(0); // profitable trade

      // R-multiple = pnlPerShare / riskPerShare
      // riskPerShare = entryPrice - stopLoss = 100.1 - (100 * 0.93) = 100.1 - 93 = 7.1
      // pnlPerShare = 104.895 - 100.1 = 4.795
      // R = 4.795 / 7.1 ~ 0.675
      expect(sell.rMultiple).toBeDefined();
      expect(sell.rMultiple!).toBeCloseTo(4.795 / 7.1, 1);
    });
  });

  describe('position sizing', () => {
    it('uses computePositionSize with 2% risk and 15% cap', () => {
      const config = makeConfig({
        startingCash: 100_000,
        maxRiskPerTradePct: 2,
        maxPositionPct: 15,
      });
      const signals: DailySignal[] = [
        makeSignal('2025-01-02', 70, 100),
      ];
      const tickerSignals = new Map([['AAPL', signals]]);
      const result = simulatePortfolio(config, tickerSignals);

      const buys = result.trades.filter((t) => t.side === 'BUY');
      expect(buys).toHaveLength(1);

      const buy = buys[0];
      // buyPrice = 100 * 1.001 = 100.1
      // stopLoss = 100 * 0.93 = 93
      // riskPerShare = 100.1 - 93 = 7.1
      // maxRisk = 100000 * 0.02 = 2000
      // sharesByRisk = floor(2000 / 7.1) = 281
      // maxPositionValue = 100000 * 0.15 = 15000
      // maxSharesByCap = floor(15000 / 100.1) = 149
      // shares = min(281, 149) = 149
      expect(buy.shares).toBe(149);
    });
  });

  describe('max concurrent positions', () => {
    it('skips 6th entry when maxPositions is 5', () => {
      const config = makeConfig({ maxPositions: 5 });
      // Create 6 tickers all with a BUY signal on same day
      const tickerSignals = new Map<string, readonly DailySignal[]>();
      const tickers = ['AAPL', 'MSFT', 'GOOGL', 'AMZN', 'META', 'NFLX'];
      for (const ticker of tickers) {
        tickerSignals.set(ticker, [makeSignal('2025-01-02', 70, 100)]);
      }
      const result = simulatePortfolio(config, tickerSignals);

      const buys = result.trades.filter((t) => t.side === 'BUY');
      // Should cap at 5 (maxPositions), not 6
      expect(buys.length).toBe(5);
    });
  });

  describe('time exit', () => {
    it('triggers after maxHoldingDays', () => {
      const config = makeConfig({ maxHoldingDays: 5, goThreshold: 65, exitThreshold: 40 });
      // BUY on day 1, score stays high for 10 days -> time exit after 5
      const signals: DailySignal[] = [];
      const start = new Date('2025-01-02');
      for (let i = 0; i < 10; i++) {
        const d = new Date(start);
        d.setDate(d.getDate() + i);
        if (d.getDay() === 0 || d.getDay() === 6) continue;
        signals.push(makeSignal(d.toISOString().slice(0, 10), 70, 100 + i));
      }
      const tickerSignals = new Map([['AAPL', signals]]);
      const result = simulatePortfolio(config, tickerSignals);

      const sells = result.trades.filter((t) => t.side === 'SELL');
      expect(sells.length).toBeGreaterThanOrEqual(1);
      // At least one sell should be a time exit
      const timeExits = sells.filter((s) => s.exitReason === 'time-exit');
      expect(timeExits.length).toBe(1);
    });
  });

  describe('stop-loss exit', () => {
    it('sells when price drops below stop-loss', () => {
      const config = makeConfig({ goThreshold: 65, exitThreshold: 40 });
      const signals: DailySignal[] = [
        makeSignal('2025-01-02', 70, 100),  // BUY
        makeSignal('2025-01-03', 50, 90),   // close=90, stopLoss=93 -> hit stop (score below go to prevent re-entry)
      ];
      const tickerSignals = new Map([['AAPL', signals]]);
      const result = simulatePortfolio(config, tickerSignals);

      const sells = result.trades.filter((t) => t.side === 'SELL');
      expect(sells).toHaveLength(1);
      expect(sells[0].exitReason).toBe('stop-loss');
      // SELL price = 90 * (1 - 0.001) = 89.91
      expect(sells[0].price).toBeCloseTo(89.91, 2);
      expect(sells[0].pnl).toBeDefined();
      expect(sells[0].pnl!).toBeLessThan(0); // losing trade
    });
  });

  describe('equity curve', () => {
    it('has one NAVSnapshot per trading day with correct nav', () => {
      const config = makeConfig({ startingCash: 100_000 });
      const signals: DailySignal[] = [
        makeSignal('2025-01-02', 70, 100),
        makeSignal('2025-01-03', 70, 102),
        makeSignal('2025-01-06', 70, 105),
      ];
      const tickerSignals = new Map([['AAPL', signals]]);
      const result = simulatePortfolio(config, tickerSignals);

      // Should have 3 snapshots (one per day)
      expect(result.equityCurve).toHaveLength(3);

      // First day: bought at close*1.001=100.1, 149 shares, cash=100000-(149*100.1)=85085.1
      // NAV = cash + 149 * 100 (close) = 85085.1 + 14900 = 99985.1
      const snap0 = result.equityCurve[0];
      expect(snap0.date).toBe('2025-01-02');
      // NAV after buying should be close to starting cash minus slippage cost
      expect(snap0.nav).toBeLessThan(100_000);
      expect(snap0.nav).toBeGreaterThan(99_900);

      // Verify nav = cash + invested
      for (const snap of result.equityCurve) {
        expect(snap.nav).toBeCloseTo(snap.cash + snap.invested, 2);
      }
    });
  });

  describe('metrics computation', () => {
    it('computes winRate and avgRR from closed trades', () => {
      const config = makeConfig({ goThreshold: 65, exitThreshold: 40 });
      // Two round-trip trades: one winner, one loser
      const aaplSignals: DailySignal[] = [
        makeSignal('2025-01-02', 70, 100),  // BUY AAPL
        makeSignal('2025-01-03', 35, 110),  // SELL AAPL (winner, score exit)
      ];
      const msftSignals: DailySignal[] = [
        makeSignal('2025-01-02', 70, 200),  // BUY MSFT
        makeSignal('2025-01-03', 35, 180),  // SELL MSFT (loser, score exit)
      ];
      const tickerSignals = new Map([
        ['AAPL', aaplSignals],
        ['MSFT', msftSignals],
      ]);
      const result = simulatePortfolio(config, tickerSignals);

      const sells = result.trades.filter((t) => t.side === 'SELL');
      expect(sells).toHaveLength(2);

      // winRate: 1 win out of 2 sells = 0.5
      expect(result.metrics.winRate).toBeCloseTo(0.5, 2);
      expect(result.metrics.totalTrades).toBe(2);
    });
  });

  describe('totalReturn', () => {
    it('computes totalReturn as (finalNAV - startingCash) / startingCash', () => {
      const config = makeConfig({ startingCash: 100_000, goThreshold: 65, exitThreshold: 40 });
      const signals: DailySignal[] = [
        makeSignal('2025-01-02', 70, 100),  // BUY
        makeSignal('2025-01-03', 35, 110),  // SELL (winner)
      ];
      const tickerSignals = new Map([['AAPL', signals]]);
      const result = simulatePortfolio(config, tickerSignals);

      // Total return should reflect the profit from the trade
      const finalNAV = result.equityCurve[result.equityCurve.length - 1].nav;
      const expectedReturn = (finalNAV - 100_000) / 100_000;
      expect(result.metrics.totalReturn).toBeCloseTo(expectedReturn, 6);
    });
  });

  describe('per-pattern stats', () => {
    it('returns empty patternStats when all patterns are null', () => {
      // Pattern detection not yet implemented (Phase 11), so all null
      const config = makeConfig({ goThreshold: 65, exitThreshold: 40 });
      const signals: DailySignal[] = [
        makeSignal('2025-01-02', 70, 100),
        makeSignal('2025-01-03', 35, 110),
      ];
      const tickerSignals = new Map([['AAPL', signals]]);
      const result = simulatePortfolio(config, tickerSignals);

      // No pattern data => empty patternStats
      expect(result.metrics.patternStats).toEqual([]);
    });
  });

  describe('slippage', () => {
    it('BUY at close*(1+slippagePct), SELL at close*(1-slippagePct)', () => {
      const config = makeConfig({ slippagePct: 0.002 }); // custom slippage
      const signals: DailySignal[] = [
        makeSignal('2025-01-02', 70, 100),  // BUY
        makeSignal('2025-01-03', 35, 110),  // SELL
      ];
      const tickerSignals = new Map([['AAPL', signals]]);
      const result = simulatePortfolio(config, tickerSignals);

      const buys = result.trades.filter((t) => t.side === 'BUY');
      const sells = result.trades.filter((t) => t.side === 'SELL');

      expect(buys[0].price).toBeCloseTo(100 * 1.002, 4); // 100.2
      expect(sells[0].price).toBeCloseTo(110 * 0.998, 4); // 109.78
    });
  });

  describe('no look-ahead bias', () => {
    it('day i trades use only day i data', () => {
      const config = makeConfig({ goThreshold: 65 });
      // Day 1 has low score (no buy), Day 2 has high score
      const signals: DailySignal[] = [
        makeSignal('2025-01-02', 50, 100),  // below threshold, no buy
        makeSignal('2025-01-03', 70, 110),  // above threshold, buy
      ];
      const tickerSignals = new Map([['AAPL', signals]]);
      const result = simulatePortfolio(config, tickerSignals);

      const buys = result.trades.filter((t) => t.side === 'BUY');
      // Should only buy on day 2 (not day 1)
      expect(buys).toHaveLength(1);
      expect(buys[0].date).toBe('2025-01-03');
    });
  });

  describe('force-close remaining positions at end', () => {
    it('force-closes open positions after last trading day', () => {
      const config = makeConfig({ goThreshold: 65, exitThreshold: 40 });
      // BUY and hold - score never drops, holding period not exceeded
      const signals: DailySignal[] = [
        makeSignal('2025-01-02', 70, 100),
        makeSignal('2025-01-03', 70, 102),
        makeSignal('2025-01-06', 70, 105),
      ];
      const tickerSignals = new Map([['AAPL', signals]]);
      const result = simulatePortfolio(config, tickerSignals);

      const sells = result.trades.filter((t) => t.side === 'SELL');
      expect(sells).toHaveLength(1); // force-closed
      expect(sells[0].exitReason).toBe('signal'); // end-of-data force close
    });
  });

  describe('dateRange', () => {
    it('returns correct from/to dates', () => {
      const config = makeConfig();
      const signals: DailySignal[] = [
        makeSignal('2025-01-02', 50, 100),
        makeSignal('2025-06-30', 50, 120),
      ];
      const tickerSignals = new Map([['AAPL', signals]]);
      const result = simulatePortfolio(config, tickerSignals);

      expect(result.dateRange.from).toBe('2025-01-02');
      expect(result.dateRange.to).toBe('2025-06-30');
    });
  });

  describe('SimulationResult shape', () => {
    it('has all required fields', () => {
      const config = makeConfig();
      const tickerSignals = new Map<string, readonly DailySignal[]>();
      const result = simulatePortfolio(config, tickerSignals);

      expect(result).toHaveProperty('equityCurve');
      expect(result).toHaveProperty('trades');
      expect(result).toHaveProperty('metrics');
      expect(result).toHaveProperty('config');
      expect(result).toHaveProperty('dateRange');
      expect(result.metrics).toHaveProperty('sharpe');
      expect(result.metrics).toHaveProperty('sortino');
      expect(result.metrics).toHaveProperty('maxDrawdownPct');
      expect(result.metrics).toHaveProperty('winRate');
      expect(result.metrics).toHaveProperty('avgRR');
      expect(result.metrics).toHaveProperty('totalReturn');
      expect(result.metrics).toHaveProperty('totalTrades');
      expect(result.metrics).toHaveProperty('patternStats');
    });
  });
});
