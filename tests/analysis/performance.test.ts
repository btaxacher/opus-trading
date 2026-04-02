import { describe, it, expect } from 'vitest';
import {
  computeDailyReturns,
  sharpeRatio,
  sortinoRatio,
  maxDrawdown,
  calmarRatio,
  tradeExpectancy,
  computeBenchmarkComparison,
} from '../../src/analysis/performance.js';
import type { NAVSnapshot } from '../../src/portfolio/types.js';

function makeSnap(date: string, nav: number): NAVSnapshot {
  return { date, nav, cash: nav * 0.5, invested: nav * 0.5 };
}

describe('computeDailyReturns', () => {
  it('computes returns from consecutive NAV values', () => {
    const snaps = [makeSnap('2026-01-01', 100), makeSnap('2026-01-02', 105), makeSnap('2026-01-03', 103)];
    const returns = computeDailyReturns(snaps);
    expect(returns).toHaveLength(2);
    expect(returns[0]).toBeCloseTo(0.05, 10);
    expect(returns[1]).toBeCloseTo(-2 / 105, 10); // -0.019047619...
  });

  it('returns empty array for < 2 snapshots', () => {
    expect(computeDailyReturns([])).toEqual([]);
    expect(computeDailyReturns([makeSnap('2026-01-01', 100)])).toEqual([]);
  });

  it('sorts snapshots by date before computing', () => {
    const snaps = [makeSnap('2026-01-03', 103), makeSnap('2026-01-01', 100), makeSnap('2026-01-02', 105)];
    const returns = computeDailyReturns(snaps);
    expect(returns[0]).toBeCloseTo(0.05, 10);
    expect(returns[1]).toBeCloseTo(-2 / 105, 10);
  });
});

describe('sharpeRatio', () => {
  it('returns null with warning when < 30 returns', () => {
    const returns = Array.from({ length: 29 }, () => 0.001);
    const result = sharpeRatio(returns, 0.035);
    expect(result.value).toBeNull();
    expect(result.warning).toBeTruthy();
  });

  it('returns null when standard deviation is zero', () => {
    // 50 identical returns => stdDev = 0
    const returns = Array.from({ length: 50 }, () => 0.001);
    const result = sharpeRatio(returns, 0);
    expect(result.value).toBeNull();
    expect(result.warning).toContain('zero');
  });

  it('computes correct annualized Sharpe with known data', () => {
    // 60 days of alternating +1% / -0.5%
    const returns = Array.from({ length: 60 }, (_, i) => (i % 2 === 0 ? 0.01 : -0.005));
    const meanReturn = (0.01 + -0.005) / 2; // 0.0025
    const dailyRf = 0.0 / 252;
    const excessMean = meanReturn - dailyRf;
    // sample std of alternating values
    const variance = returns.reduce((s, r) => s + (r - meanReturn) ** 2, 0) / (returns.length - 1);
    const stdDev = Math.sqrt(variance);
    const expected = (excessMean / stdDev) * Math.sqrt(252);

    const result = sharpeRatio(returns, 0.0);
    expect(result.value).not.toBeNull();
    expect(result.value!).toBeCloseTo(expected, 6);
    expect(result.warning).toBeNull();
  });
});

describe('sortinoRatio', () => {
  it('returns null with warning when < 30 returns', () => {
    const returns = Array.from({ length: 29 }, () => 0.001);
    const result = sortinoRatio(returns, 0.035);
    expect(result.value).toBeNull();
    expect(result.warning).toBeTruthy();
  });

  it('returns null when no negative returns exist', () => {
    const returns = Array.from({ length: 50 }, () => 0.002);
    const result = sortinoRatio(returns, 0);
    expect(result.value).toBeNull();
    expect(result.warning).toContain('no downside');
  });

  it('uses only negative returns for downside deviation', () => {
    // 60 days alternating +1% / -0.5%, rf=0
    const returns = Array.from({ length: 60 }, (_, i) => (i % 2 === 0 ? 0.01 : -0.005));
    const meanReturn = returns.reduce((s, r) => s + r, 0) / returns.length;
    const dailyRf = 0;
    const excessMean = meanReturn - dailyRf;
    const downside = returns.filter(r => r < 0);
    const downsideDev = Math.sqrt(downside.reduce((s, r) => s + r * r, 0) / downside.length);
    const expected = (excessMean / downsideDev) * Math.sqrt(252);

    const result = sortinoRatio(returns, 0);
    expect(result.value).not.toBeNull();
    expect(result.value!).toBeCloseTo(expected, 6);
    expect(result.warning).toBeNull();
  });

  it('Sortino > Sharpe for asymmetric positive returns', () => {
    // More upside than downside => Sortino should be higher than Sharpe
    const returns = Array.from({ length: 60 }, (_, i) => (i % 2 === 0 ? 0.01 : -0.005));
    const sharpeResult = sharpeRatio(returns, 0);
    const sortinoResult = sortinoRatio(returns, 0);
    expect(sortinoResult.value).not.toBeNull();
    expect(sharpeResult.value).not.toBeNull();
    expect(sortinoResult.value!).toBeGreaterThan(sharpeResult.value!);
  });
});

describe('maxDrawdown', () => {
  it('computes drawdown with recovery', () => {
    // Peak at 110, trough at 90, recovers to 115
    const snaps = [
      makeSnap('2026-01-01', 100),
      makeSnap('2026-01-02', 110),
      makeSnap('2026-01-03', 90),
      makeSnap('2026-01-04', 95),
      makeSnap('2026-01-05', 115),
    ];
    const result = maxDrawdown(snaps);
    expect(result.maxDrawdownPct).toBeCloseTo(20 / 110, 10); // ~0.1818
    expect(result.peakDate).toBe('2026-01-02');
    expect(result.troughDate).toBe('2026-01-03');
    expect(result.peakNav).toBe(110);
    expect(result.troughNav).toBe(90);
    expect(result.recovered).toBe(true);
    expect(result.recoveryDate).toBe('2026-01-05');
  });

  it('computes drawdown without recovery', () => {
    const snaps = [
      makeSnap('2026-01-01', 100),
      makeSnap('2026-01-02', 90),
      makeSnap('2026-01-03', 80),
    ];
    const result = maxDrawdown(snaps);
    expect(result.maxDrawdownPct).toBeCloseTo(0.2, 10);
    expect(result.recovered).toBe(false);
    expect(result.recoveryDate).toBeNull();
  });

  it('returns zero drawdown for single snapshot', () => {
    const result = maxDrawdown([makeSnap('2026-01-01', 100)]);
    expect(result.maxDrawdownPct).toBe(0);
  });

  it('returns zero drawdown for empty array', () => {
    const result = maxDrawdown([]);
    expect(result.maxDrawdownPct).toBe(0);
  });

  it('returns zero drawdown for monotonically increasing NAV', () => {
    const snaps = [
      makeSnap('2026-01-01', 100),
      makeSnap('2026-01-02', 105),
      makeSnap('2026-01-03', 110),
    ];
    const result = maxDrawdown(snaps);
    expect(result.maxDrawdownPct).toBe(0);
  });
});

describe('calmarRatio', () => {
  it('computes annualized return / max drawdown', () => {
    // 365 days from 100 to 115 => annualized ~15%
    // max drawdown 10% => Calmar ~1.5
    const snaps: NAVSnapshot[] = [];
    const startDate = new Date('2026-01-01');
    for (let i = 0; i <= 365; i++) {
      const d = new Date(startDate);
      d.setDate(d.getDate() + i);
      const dateStr = d.toISOString().slice(0, 10);
      // Linear growth from 100 to 115 with a dip at day 50-60
      let nav: number;
      if (i < 50) {
        nav = 100 + (i / 365) * 15;
      } else if (i < 55) {
        nav = 100 + (50 / 365) * 15 - (i - 50) * 2; // dip
      } else if (i < 60) {
        nav = 100 + (50 / 365) * 15 - 10 + (i - 55) * 2; // recover from dip
      } else {
        nav = 100 + (i / 365) * 15;
      }
      snaps.push(makeSnap(dateStr, nav));
    }
    const result = calmarRatio(snaps, 0);
    expect(result.value).not.toBeNull();
    expect(result.value!).toBeGreaterThan(0);
    expect(result.warning).toBeNull();
  });

  it('returns null when max drawdown is zero', () => {
    // Monotonically increasing => no drawdown
    const snaps = [
      makeSnap('2026-01-01', 100),
      makeSnap('2026-04-01', 105),
      makeSnap('2026-07-01', 110),
      makeSnap('2026-10-01', 115),
    ];
    const result = calmarRatio(snaps, 0);
    expect(result.value).toBeNull();
    expect(result.warning).toBeTruthy();
  });

  it('returns null with < 2 snapshots', () => {
    const result = calmarRatio([makeSnap('2026-01-01', 100)], 0);
    expect(result.value).toBeNull();
  });
});

describe('tradeExpectancy', () => {
  it('computes (winRate * avgWin) - (lossRate * avgLoss)', () => {
    const trades = [{ pnl: 100 }, { pnl: 50 }, { pnl: -30 }];
    // winRate = 2/3, avgWin = 75, lossRate = 1/3, avgLoss = 30
    // expectancy = (2/3 * 75) - (1/3 * 30) = 50 - 10 = 40
    const result = tradeExpectancy(trades);
    expect(result.value).not.toBeNull();
    expect(result.value!).toBeCloseTo(40, 10);
    expect(result.warning).toBeNull();
  });

  it('returns null for empty trades', () => {
    const result = tradeExpectancy([]);
    expect(result.value).toBeNull();
    expect(result.warning).toBeTruthy();
  });

  it('handles all winning trades', () => {
    const trades = [{ pnl: 100 }, { pnl: 200 }];
    // winRate = 1, avgWin = 150, lossRate = 0, avgLoss = 0
    // expectancy = 1 * 150 - 0 * 0 = 150
    const result = tradeExpectancy(trades);
    expect(result.value).toBeCloseTo(150, 10);
  });

  it('handles all losing trades', () => {
    const trades = [{ pnl: -50 }, { pnl: -100 }];
    // winRate = 0, avgWin = 0, lossRate = 1, avgLoss = 75
    // expectancy = 0 - 1 * 75 = -75
    const result = tradeExpectancy(trades);
    expect(result.value).toBeCloseTo(-75, 10);
  });

  it('treats zero PnL as a win', () => {
    const trades = [{ pnl: 0 }, { pnl: 100 }];
    const result = tradeExpectancy(trades);
    expect(result.value).not.toBeNull();
    // winRate = 1, avgWin = 50 => expectancy = 50
    expect(result.value!).toBeCloseTo(50, 10);
  });
});

describe('benchmark', () => {
  function makeBenchmarkQuote(dateStr: string, close: number) {
    return { date: new Date(dateStr), close };
  }

  it('computes portfolio and benchmark return over matching dates', () => {
    const navHistory = [
      makeSnap('2026-01-01', 10000),
      makeSnap('2026-01-02', 10100),
      makeSnap('2026-01-03', 10200),
    ];
    const benchmarkQuotes = [
      makeBenchmarkQuote('2026-01-01', 100),
      makeBenchmarkQuote('2026-01-02', 102),
      makeBenchmarkQuote('2026-01-03', 105),
    ];
    const result = computeBenchmarkComparison(navHistory, benchmarkQuotes, '^GSPC', 'EUR');
    expect(result).not.toBeNull();
    expect(result!.portfolioReturnPct).toBeCloseTo(2.0, 4); // (10200-10000)/10000 * 100
    expect(result!.benchmarkReturnPct).toBeCloseTo(5.0, 4); // (105-100)/100 * 100
    expect(result!.alphaPct).toBeCloseTo(-3.0, 4);
    expect(result!.periodDays).toBe(2);
    expect(result!.ticker).toBe('^GSPC');
    expect(result!.currency).toBe('EUR');
  });

  it('returns null for < 2 NAV snapshots', () => {
    const result = computeBenchmarkComparison(
      [makeSnap('2026-01-01', 10000)],
      [makeBenchmarkQuote('2026-01-01', 100)],
      'IWDA.AS',
      'EUR',
    );
    expect(result).toBeNull();
  });

  it('returns null when no overlapping dates', () => {
    const navHistory = [
      makeSnap('2026-01-01', 10000),
      makeSnap('2026-01-02', 10100),
    ];
    const benchmarkQuotes = [
      makeBenchmarkQuote('2026-02-01', 100),
      makeBenchmarkQuote('2026-02-02', 105),
    ];
    const result = computeBenchmarkComparison(navHistory, benchmarkQuotes, '^GSPC', 'EUR');
    expect(result).toBeNull();
  });

  it('converts USD benchmark via fxRates when currency is USD', () => {
    const navHistory = [
      makeSnap('2026-01-01', 10000),
      makeSnap('2026-01-02', 10100),
      makeSnap('2026-01-03', 10200),
    ];
    // S&P in USD: 5000 -> 5100 (2% in USD)
    const benchmarkQuotes = [
      makeBenchmarkQuote('2026-01-01', 5000),
      makeBenchmarkQuote('2026-01-02', 5050),
      makeBenchmarkQuote('2026-01-03', 5100),
    ];
    // EURUSD rate: 1.10 -> 1.12 (EUR strengthened, so USD worth less in EUR terms)
    const fxRates = [
      makeBenchmarkQuote('2026-01-01', 1.10),
      makeBenchmarkQuote('2026-01-02', 1.11),
      makeBenchmarkQuote('2026-01-03', 1.12),
    ];
    // first close in EUR: 5000 / 1.10 = 4545.4545..
    // last close in EUR:  5100 / 1.12 = 4553.5714..
    // benchmark return in EUR: (4553.5714 - 4545.4545) / 4545.4545 * 100 = ~0.1786%
    const result = computeBenchmarkComparison(navHistory, benchmarkQuotes, '^GSPC', 'USD', fxRates);
    expect(result).not.toBeNull();
    expect(result!.benchmarkReturnPct).toBeCloseTo(
      ((5100 / 1.12 - 5000 / 1.10) / (5000 / 1.10)) * 100,
      2,
    );
    expect(result!.currency).toBe('USD');
  });

  it('does NOT FX-convert when currency is EUR (e.g. IWDA.AS)', () => {
    const navHistory = [
      makeSnap('2026-01-01', 10000),
      makeSnap('2026-01-03', 10200),
    ];
    const benchmarkQuotes = [
      makeBenchmarkQuote('2026-01-01', 80),
      makeBenchmarkQuote('2026-01-03', 84),
    ];
    const result = computeBenchmarkComparison(navHistory, benchmarkQuotes, 'IWDA.AS', 'EUR');
    expect(result).not.toBeNull();
    expect(result!.benchmarkReturnPct).toBeCloseTo(5.0, 4); // (84-80)/80 * 100
  });
});
