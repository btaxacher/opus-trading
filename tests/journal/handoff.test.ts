import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { mkdir, rm, readFile } from 'node:fs/promises';
import path from 'node:path';
import { generateHandoff, type HandoffData } from '../../src/journal/handoff.js';
import {
  writeScorecardCache,
  readScorecardCache,
} from '../../src/journal/scorecard-cache.js';
import type { Scorecard } from '../../src/decision/types.js';

// ── Fixtures ──────────────────────────────────────────────────────────

function makeHandoffData(overrides?: Partial<HandoffData>): HandoffData {
  return {
    nav: 21500,
    cash: 15000,
    invested: 6500,
    positions: [
      {
        ticker: 'AAPL',
        shares: 10,
        avgCost: 150,
        currentPrice: 160,
        pnl: 100,
        pnlPct: 6.67,
      },
      {
        ticker: 'MSFT',
        shares: 5,
        avgCost: 400,
        currentPrice: 410,
        pnl: 50,
        pnlPct: 2.5,
      },
    ],
    regime: 'RISK_ON',
    regimeExposureCap: 90,
    recentTrades: [
      {
        ticker: 'AAPL',
        side: 'BUY',
        shares: 10,
        price: 150,
        timestamp: '2026-03-10T10:00:00.000Z',
      },
    ],
    openJournalEntries: [
      {
        ticker: 'AAPL',
        openDate: '2026-03-10T10:00:00.000Z',
        entryPrice: 150,
        compositeScore: 72,
      },
    ],
    pendingOrders: [],
    lastUpdated: '2026-03-15T10:00:00.000Z',
    ...overrides,
  };
}

function makeScorecard(): Scorecard {
  return {
    ticker: 'AAPL',
    sector: 'Technology',
    compositeScore: {
      total: 72,
      components: { technical: 80, fundamental: 65, sentiment: 50, regime: 70 },
      weights: { technical: 0.35, fundamental: 0.3, sentiment: 0.1, regime: 0.25 },
      decision: 'go',
    },
    technical: {
      ticker: 'AAPL',
      indicators: {
        sma20: 155,
        sma50: 150,
        sma200: 140,
        rsi: 55,
        macd: { macdLine: 2, signalLine: 1.5, histogram: 0.5 },
        atr: 3.5,
      },
      patterns: [{ name: 'pullback-to-sma20', confidence: 0.8, entry: 155, stopLoss: 148, target: 170, riskReward: 2.1 }],
      score: { trendAlignment: 25, momentum: 20, setupQuality: 22, riskReward: 13, total: 80 },
      bestEntry: 155,
      bestStopLoss: 148,
      bestTarget: 170,
      bestRiskRewardRatio: 2.1,
    },
    fundamental: null,
    sentiment: null,
    regimeScore: 70,
    entryPrice: 155,
    stopLoss: 148,
    targetPrice: 170,
    riskRewardRatio: 2.1,
    recommendedShares: 10,
    positionValue: 1550,
    riskAmount: 70,
    entryVetoed: false,
    redFlags: [],
    nextEarningsDate: null,
  };
}

// ── generateHandoff tests ──────────────────────────────────────────────

describe('generateHandoff', () => {
  it('should produce Markdown with all required SESS-02 sections', () => {
    const data = makeHandoffData();
    const md = generateHandoff(data);

    // Title
    expect(md).toContain('# Opus Trading -- Session Handoff');
    // Timestamp
    expect(md).toContain('Letzte Aktualisierung');
    // NAV / Portfolio summary
    expect(md).toContain('Portfolio-Zusammenfassung');
    expect(md).toContain('21500');
    // Positions
    expect(md).toContain('Offene Positionen');
    expect(md).toContain('AAPL');
    expect(md).toContain('MSFT');
    // P&L
    expect(md).toContain('100');
    // Regime
    expect(md).toContain('Regime-Status');
    expect(md).toContain('RISK_ON');
    // Recent actions
    expect(md).toContain('Letzte Aktionen');
    expect(md).toContain('BUY');
    // Open items
    expect(md).toContain('Offene Punkte');
    // Priorities
    expect(md).toContain('Prioritaten');
  });

  it('should handle empty portfolio with "Keine offenen Positionen"', () => {
    const data = makeHandoffData({
      positions: [],
      nav: 20000,
      cash: 20000,
      invested: 0,
      recentTrades: [],
      openJournalEntries: [],
    });
    const md = generateHandoff(data);

    expect(md).toContain('Keine offenen Positionen');
    expect(md).toContain('20000');
  });

  it('should include all SESS-02 required fields', () => {
    const data = makeHandoffData();
    const md = generateHandoff(data);

    // NAV
    expect(md).toMatch(/NAV/i);
    // Positionen
    expect(md).toContain('Positionen');
    // P&L present
    expect(md).toContain('P&L');
    // Regime
    expect(md).toContain('Regime');
    // Letzte Aktionen
    expect(md).toContain('Letzte Aktionen');
    // Offene Punkte
    expect(md).toContain('Offene Punkte');
    // Prioritaten
    expect(md).toContain('Prioritaten');
  });
});

// ── Scorecard Cache tests ───────────────────────────────────────────────

describe('scorecard-cache', () => {
  const tmpDir = path.resolve('test-tmp-scorecard-cache');

  beforeEach(async () => {
    await mkdir(tmpDir, { recursive: true });
  });

  afterEach(async () => {
    await rm(tmpDir, { recursive: true, force: true });
  });

  it('should round-trip write and read a scorecard', async () => {
    const scorecard = makeScorecard();
    await writeScorecardCache(tmpDir, scorecard);

    const result = await readScorecardCache(tmpDir, 'AAPL');
    expect(result).not.toBeNull();
    expect(result!.ticker).toBe('AAPL');
    expect(result!.compositeScore.total).toBe(72);
  });

  it('should return null when cache file does not exist', async () => {
    const result = await readScorecardCache(tmpDir, 'NOPE');
    expect(result).toBeNull();
  });

  it('should return null when cache is stale (ttlMs=0)', async () => {
    const scorecard = makeScorecard();
    await writeScorecardCache(tmpDir, scorecard);

    // Use TTL of 0 to make everything stale immediately
    const result = await readScorecardCache(tmpDir, 'AAPL', 0);
    expect(result).toBeNull();
  });

  it('should write to state/last-scorecard-{TICKER}.json path', async () => {
    const scorecard = makeScorecard();
    await writeScorecardCache(tmpDir, scorecard);

    const expectedPath = path.join(tmpDir, 'last-scorecard-AAPL.json');
    const raw = await readFile(expectedPath, 'utf-8');
    const parsed = JSON.parse(raw);
    expect(parsed.scorecard.ticker).toBe('AAPL');
    expect(parsed.cachedAt).toBeDefined();
  });
});
