import { describe, it, expect } from 'vitest';
import { buildScorecard, rankScorecards } from '../../src/decision/scorecard.js';
import type { TechnicalResult } from '../../src/analysis/types.js';
import type { SentimentResult } from '../../src/analysis/sentiment.js';
import type { RegimeState } from '../../src/analysis/regime.js';
import type { Config } from '../../src/config/schema.js';
import { ConfigSchema } from '../../src/config/schema.js';
import type { InsiderActivity } from '../../src/analysis/insider.js';
import { formatScorecard, formatInsiderReport, formatInsiderScanResults } from '../../src/utils/format.js';
import type { FMPInsiderTrade } from '../../src/data/fmp.js';

// ── Test Fixtures ───────────────────────────────────────────────────

const defaultConfig: Config = ConfigSchema.parse({});

const makeTechnical = (overrides?: Partial<TechnicalResult>): TechnicalResult => ({
  ticker: 'AAPL',
  indicators: {
    sma20: 175,
    sma50: 170,
    sma200: 160,
    rsi: 55,
    macd: { macdLine: 2, signalLine: 1.5, histogram: 0.5 },
    atr: 3.5,
  },
  patterns: [],
  score: { total: 70, trendAlignment: 80, momentum: 65, setupQuality: 70, riskReward: 65 },
  bestEntry: 150,
  bestStopLoss: 145,
  bestTarget: 165,
  bestRiskRewardRatio: 3.0,
  ...overrides,
});

const makeFundamental = () => ({
  ticker: 'AAPL',
  score: { total: 80, quality: 85, growth: 75, valuation: 80 },
  redFlags: [],
  nextEarningsDate: '2026-04-25',
});

const makeSentiment = (overrides?: Partial<SentimentResult>): SentimentResult => ({
  ticker: 'AAPL',
  score: 30,  // raw [-100, +100]; normalized = (30+100)/2 = 65
  headlines: [],
  materialEvents: [],
  entryVetoed: false,
  ...overrides,
});

const makeRegimeState = (overrides?: Partial<RegimeState>): RegimeState => ({
  currentRegime: 'RISK_ON',
  confirmedAt: '2026-03-15',
  pendingRegime: null,
  pendingDays: 0,
  exposureCap: 90,
  signals: {
    indexAboveSMA200: true,
    vixLevel: 15,
    yieldSpread: 0.5,
    breadthRatio: 1.01,
  },
  ...overrides,
});

// ── buildScorecard ──────────────────────────────────────────────────

describe('buildScorecard', () => {
  it('produces complete scorecard with all inputs', () => {
    const sc = buildScorecard(
      'AAPL',
      'Technology',
      makeTechnical(),
      makeFundamental(),
      makeSentiment(),
      makeRegimeState(),
      20000,
      defaultConfig,
    );

    expect(sc.ticker).toBe('AAPL');
    expect(sc.sector).toBe('Technology');
    expect(sc.technical).toEqual(makeTechnical());
    expect(sc.fundamental).toEqual(makeFundamental());
    expect(sc.sentiment).toEqual(makeSentiment());
    expect(sc.entryPrice).toBe(150);
    expect(sc.stopLoss).toBe(145);
    expect(sc.targetPrice).toBe(165);
    expect(sc.riskRewardRatio).toBe(3.0);
    expect(sc.nextEarningsDate).toBe('2026-04-25');
    expect(sc.redFlags).toEqual([]);
    expect(sc.entryVetoed).toBe(false);
  });

  it('computes composite score with correct weights', () => {
    const sc = buildScorecard(
      'AAPL',
      'Technology',
      makeTechnical(),       // technical.score.total = 70
      makeFundamental(),     // fundamental.score.total = 80
      makeSentiment(),       // raw 30 -> normalized 65
      makeRegimeState(),     // RISK_ON -> 90
      20000,
      defaultConfig,
    );

    // 0.35*70 + 0.30*80 + 0.10*65 + 0.25*90 = 24.5+24+6.5+22.5 = 77.5
    expect(sc.compositeScore.total).toBeCloseTo(77.5, 5);
    expect(sc.compositeScore.decision).toBe('go');
  });

  it('computes position sizing capped at maxPositionPct', () => {
    // entry=150, stop=145 -> riskPerShare=5
    // Risk-based: maxRisk = 20000 * 0.02 = 400, shares = floor(400/5) = 80
    // Cap: maxPositionPct=10% -> maxValue = 2000, maxShares = floor(2000/150) = 13
    // Result: min(80, 13) = 13
    const sc = buildScorecard(
      'AAPL',
      'Technology',
      makeTechnical(),
      makeFundamental(),
      makeSentiment(),
      makeRegimeState(),
      20000,
      defaultConfig,
    );

    expect(sc.recommendedShares).toBe(13);
    expect(sc.positionValue).toBeCloseTo(13 * 150, 2);
    expect(sc.riskAmount).toBeCloseTo(13 * 5, 2);
  });

  it('handles null fundamental gracefully (uses 0)', () => {
    const sc = buildScorecard(
      'AAPL',
      'Technology',
      makeTechnical(),
      null,
      makeSentiment(),
      makeRegimeState(),
      20000,
      defaultConfig,
    );

    expect(sc.fundamental).toBeNull();
    // fundamental = 0: 0.35*70 + 0.30*0 + 0.10*65 + 0.25*90 = 24.5+0+6.5+22.5 = 53.5
    expect(sc.compositeScore.total).toBeCloseTo(53.5, 5);
    expect(sc.compositeScore.components.fundamental).toBe(0);
    expect(sc.redFlags).toEqual([]);
    expect(sc.nextEarningsDate).toBeNull();
  });

  it('handles null sentiment gracefully (uses 0)', () => {
    const sc = buildScorecard(
      'AAPL',
      'Technology',
      makeTechnical(),
      makeFundamental(),
      null,
      makeRegimeState(),
      20000,
      defaultConfig,
    );

    expect(sc.sentiment).toBeNull();
    // sentiment = 0: 0.35*70 + 0.30*80 + 0.10*0 + 0.25*90 = 24.5+24+0+22.5 = 71
    expect(sc.compositeScore.total).toBeCloseTo(71, 5);
    expect(sc.compositeScore.components.sentiment).toBe(0);
    expect(sc.entryVetoed).toBe(false);
  });

  it('uses regimeToScore for regime component (not exposureCap)', () => {
    const sc = buildScorecard(
      'AAPL',
      'Technology',
      makeTechnical(),
      makeFundamental(),
      makeSentiment(),
      makeRegimeState({ currentRegime: 'RISK_OFF', exposureCap: 40 }),
      20000,
      defaultConfig,
    );

    // RISK_OFF -> regimeToScore = 15 (not exposureCap=40)
    expect(sc.regimeScore).toBe(15);
    expect(sc.compositeScore.components.regime).toBe(15);
  });

  it('converts USD prices to EUR when fxRate provided', () => {
    const fxRate = 1.09; // 1 EUR = 1.09 USD
    const sc = buildScorecard(
      'AAPL',
      'Technology',
      makeTechnical(), // entry=150 USD, stop=145 USD, target=165 USD
      makeFundamental(),
      makeSentiment(),
      makeRegimeState(),
      20000,
      defaultConfig,
      null,
      fxRate,
    );

    // Prices converted: 150/1.09, 145/1.09, 165/1.09
    expect(sc.entryPrice).toBeCloseTo(150 / 1.09, 2);
    expect(sc.stopLoss).toBeCloseTo(145 / 1.09, 2);
    expect(sc.targetPrice).toBeCloseTo(165 / 1.09, 2);
    // Position sizing uses EUR prices
    expect(sc.positionValue).toBeCloseTo(sc.recommendedShares * sc.entryPrice, 2);
  });

  it('keeps USD prices when no fxRate provided', () => {
    const sc = buildScorecard(
      'AAPL',
      'Technology',
      makeTechnical(),
      makeFundamental(),
      makeSentiment(),
      makeRegimeState(),
      20000,
      defaultConfig,
    );

    expect(sc.entryPrice).toBe(150);
    expect(sc.stopLoss).toBe(145);
    expect(sc.targetPrice).toBe(165);
  });
});

// ── rankScorecards ──────────────────────────────────────────────────

describe('rankScorecards', () => {
  const makeScorecard = (ticker: string, total: number, vetoed = false) =>
    buildScorecard(
      ticker,
      'Technology',
      makeTechnical({
        ticker,
        score: {
          total: total > 50 ? 90 : 30,
          trendAlignment: 80,
          momentum: 65,
          setupQuality: 70,
          riskReward: 65,
        },
      }),
      makeFundamental(),
      makeSentiment({ ticker, entryVetoed: vetoed }),
      makeRegimeState(),
      20000,
      defaultConfig,
    );

  it('sorts scorecards descending by composite total', () => {
    const high = makeScorecard('HIGH', 90);
    const low = makeScorecard('LOW', 30);
    const ranked = rankScorecards([low, high]);

    expect(ranked[0].scorecard.ticker).toBe('HIGH');
    expect(ranked[1].scorecard.ticker).toBe('LOW');
  });

  it('assigns ranks 1..N', () => {
    const a = makeScorecard('A', 90);
    const b = makeScorecard('B', 50);
    const c = makeScorecard('C', 30);
    const ranked = rankScorecards([c, a, b]);

    expect(ranked[0].rank).toBe(1);
    expect(ranked[1].rank).toBe(2);
    expect(ranked[2].rank).toBe(3);
  });

  it('generates reasoning mentioning top contributing factor', () => {
    const sc = makeScorecard('AAPL', 70);
    const ranked = rankScorecards([sc]);

    expect(ranked[0].reasoning).toBeTruthy();
    expect(ranked[0].reasoning.length).toBeGreaterThan(10);
  });

  it('mentions veto in reasoning for vetoed scorecards', () => {
    const sc = makeScorecard('AAPL', 70, true);
    const ranked = rankScorecards([sc]);

    expect(ranked[0].reasoning).toContain('VETOED');
    expect(ranked[0].reasoning).toContain('material event');
  });

  it('returns empty array for empty input', () => {
    const ranked = rankScorecards([]);
    expect(ranked).toEqual([]);
  });
});

// ── insiderActivity on Scorecard ────────────────────────────────────

describe('buildScorecard with insiderActivity', () => {
  const makeInsiderActivity = (overrides?: Partial<InsiderActivity>): InsiderActivity => ({
    ticker: 'AAPL',
    trades: [
      { date: '2026-03-10', name: 'Tim Cook CEO', role: 'Tim Cook CEO', transactionType: 'P-Purchase', shares: 5000, value: 750000 },
    ],
    score: 72,
    clusterDetected: true,
    totalPurchaseValue: 750000,
    latestTradeDate: '2026-03-10',
    ...overrides,
  });

  it('accepts optional insiderActivity parameter and includes it on scorecard', () => {
    const activity = makeInsiderActivity();
    const sc = buildScorecard(
      'AAPL',
      'Technology',
      makeTechnical(),
      makeFundamental(),
      makeSentiment(),
      makeRegimeState(),
      20000,
      defaultConfig,
      activity,
    );
    expect(sc.insiderActivity).toEqual(activity);
  });

  it('defaults insiderActivity to undefined when not provided', () => {
    const sc = buildScorecard(
      'AAPL',
      'Technology',
      makeTechnical(),
      makeFundamental(),
      makeSentiment(),
      makeRegimeState(),
      20000,
      defaultConfig,
    );
    expect(sc.insiderActivity).toBeUndefined();
  });

  it('accepts null insiderActivity', () => {
    const sc = buildScorecard(
      'AAPL',
      'Technology',
      makeTechnical(),
      makeFundamental(),
      makeSentiment(),
      makeRegimeState(),
      20000,
      defaultConfig,
      null,
    );
    expect(sc.insiderActivity).toBeNull();
  });
});

// ── formatScorecard with insiderActivity ────────────────────────────

describe('formatScorecard with insiderActivity', () => {
  const makeInsiderActivity = (overrides?: Partial<InsiderActivity>): InsiderActivity => ({
    ticker: 'AAPL',
    trades: [
      { date: '2026-03-10', name: 'Tim Cook CEO', role: 'Tim Cook CEO', transactionType: 'P-Purchase', shares: 5000, value: 750000 },
      { date: '2026-03-08', name: 'Luca Maestri CFO', role: 'Luca Maestri CFO', transactionType: 'P-Purchase', shares: 2000, value: 300000 },
    ],
    score: 72,
    clusterDetected: true,
    totalPurchaseValue: 1050000,
    latestTradeDate: '2026-03-10',
    ...overrides,
  });

  it('formats scorecard without insider section when insiderActivity is undefined', () => {
    const sc = buildScorecard(
      'AAPL',
      'Technology',
      makeTechnical(),
      makeFundamental(),
      makeSentiment(),
      makeRegimeState(),
      20000,
      defaultConfig,
    );
    const output = formatScorecard(sc);
    expect(output).not.toContain('Insider Activity');
  });

  it('formats scorecard with insider advisory section when insiderActivity present and score > 0', () => {
    const activity = makeInsiderActivity();
    const sc = buildScorecard(
      'AAPL',
      'Technology',
      makeTechnical(),
      makeFundamental(),
      makeSentiment(),
      makeRegimeState(),
      20000,
      defaultConfig,
      activity,
    );
    const output = formatScorecard(sc);
    expect(output).toContain('Insider Activity (Advisory)');
    expect(output).toContain('72');
    expect(output).toContain('YES');
  });

  it('does not show insider section when score is 0', () => {
    const activity = makeInsiderActivity({ score: 0 });
    const sc = buildScorecard(
      'AAPL',
      'Technology',
      makeTechnical(),
      makeFundamental(),
      makeSentiment(),
      makeRegimeState(),
      20000,
      defaultConfig,
      activity,
    );
    const output = formatScorecard(sc);
    expect(output).not.toContain('Insider Activity');
  });
});

// ── formatInsiderReport ─────────────────────────────────────────────

describe('formatInsiderReport', () => {
  const makeInsiderActivity = (): InsiderActivity => ({
    ticker: 'AAPL',
    trades: [
      { date: '2026-03-10', name: 'Tim Cook CEO', role: 'Tim Cook CEO', transactionType: 'P-Purchase', shares: 5000, value: 750000 },
    ],
    score: 72,
    clusterDetected: true,
    totalPurchaseValue: 750000,
    latestTradeDate: '2026-03-10',
  });

  const makeFMPTrades = (): readonly FMPInsiderTrade[] => [
    {
      symbol: 'AAPL',
      transactionDate: '2026-03-10',
      reportingName: 'Tim Cook CEO',
      transactionType: 'P-Purchase',
      securitiesTransacted: 5000,
      price: 150,
      securitiesOwned: 50000,
      acquistionOrDisposition: 'A',
      formType: '4',
      securityName: 'Common Stock',
    },
    {
      symbol: 'AAPL',
      transactionDate: '2026-03-05',
      reportingName: 'Jane Doe VP',
      transactionType: 'S-Sale',
      securitiesTransacted: 1000,
      price: 148,
      securitiesOwned: 10000,
      acquistionOrDisposition: 'D',
      formType: '4',
      securityName: 'Common Stock',
    },
  ];

  it('renders header with score, cluster flag, and total purchase value', () => {
    const output = formatInsiderReport(makeInsiderActivity(), makeFMPTrades());
    expect(output).toContain('72');
    expect(output).toContain('YES');
    expect(output).toContain('750,000');
  });

  it('renders trade table with date, name, type, shares, value columns', () => {
    const output = formatInsiderReport(makeInsiderActivity(), makeFMPTrades());
    expect(output).toContain('Tim Cook CEO');
    expect(output).toContain('P-Purchase');
    expect(output).toContain('5,000');
    expect(output).toContain('Jane Doe VP');
    expect(output).toContain('S-Sale');
  });
});

// ── formatInsiderScanResults ────────────────────────────────────────

describe('formatInsiderScanResults', () => {
  const makeResults = (): InsiderActivity[] => [
    {
      ticker: 'AAPL',
      trades: [],
      score: 72,
      clusterDetected: true,
      totalPurchaseValue: 750000,
      latestTradeDate: '2026-03-10',
    },
    {
      ticker: 'MSFT',
      trades: [],
      score: 45,
      clusterDetected: false,
      totalPurchaseValue: 200000,
      latestTradeDate: '2026-03-08',
    },
    {
      ticker: 'GOOGL',
      trades: [],
      score: 88,
      clusterDetected: true,
      totalPurchaseValue: 1500000,
      latestTradeDate: '2026-03-12',
    },
  ];

  it('ranks results by score descending', () => {
    const output = formatInsiderScanResults(makeResults(), 10);
    const googIdx = output.indexOf('GOOGL');
    const aaplIdx = output.indexOf('AAPL');
    const msftIdx = output.indexOf('MSFT');
    expect(googIdx).toBeLessThan(aaplIdx);
    expect(aaplIdx).toBeLessThan(msftIdx);
  });

  it('limits to topN results', () => {
    const output = formatInsiderScanResults(makeResults(), 2);
    expect(output).toContain('GOOGL');
    expect(output).toContain('AAPL');
    expect(output).not.toContain('MSFT');
  });

  it('shows ticker, score, cluster flag, total value, latest date', () => {
    const output = formatInsiderScanResults(makeResults(), 10);
    expect(output).toContain('GOOGL');
    expect(output).toContain('88');
    expect(output).toContain('YES');
    expect(output).toContain('1,500,000');
    expect(output).toContain('2026-03-12');
  });
});
