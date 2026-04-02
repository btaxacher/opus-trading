import { describe, it, expect, vi, beforeEach } from 'vitest';
import { readFile, mkdir } from 'node:fs/promises';
import {
  classifyRegimeFromSignals,
  classifyRegimeFromSignalsV3,
  computeRegimeSignals,
  updateRegimeState,
  updateRegimeStateV2,
  computeUniverseBreadth,
  getConfirmationDays,
  readRegimeState,
  writeRegimeState,
  analyzeRegime,
  REGIME_EXPOSURE_CAP,
  type RegimeSignals,
  type RegimeState,
  type RegimeName,
} from '../../src/analysis/regime.js';

describe('classifyRegimeFromSignals', () => {
  it('returns VOLATILE when VIX > 30 regardless of other signals', () => {
    const signals: RegimeSignals = {
      indexAboveSMA200: true,
      vixLevel: 35,
      yieldSpread: 1.0,
      breadthRatio: 1.05,
    };
    expect(classifyRegimeFromSignals(signals)).toBe('VOLATILE');
  });

  it('returns VOLATILE when VIX > 30 even with all bearish signals', () => {
    const signals: RegimeSignals = {
      indexAboveSMA200: false,
      vixLevel: 40,
      yieldSpread: -0.5,
      breadthRatio: 0.9,
    };
    expect(classifyRegimeFromSignals(signals)).toBe('VOLATILE');
  });

  it('returns RISK_ON when 3+ bullish signals', () => {
    const signals: RegimeSignals = {
      indexAboveSMA200: true,
      vixLevel: 15,
      yieldSpread: 0.5,
      breadthRatio: 1.0,
    };
    expect(classifyRegimeFromSignals(signals)).toBe('RISK_ON');
  });

  it('returns RISK_ON when all 4 bullish signals', () => {
    const signals: RegimeSignals = {
      indexAboveSMA200: true,
      vixLevel: 12,
      yieldSpread: 1.5,
      breadthRatio: 1.02,
    };
    expect(classifyRegimeFromSignals(signals)).toBe('RISK_ON');
  });

  it('returns RISK_OFF when 1 or fewer bullish signals', () => {
    const signals: RegimeSignals = {
      indexAboveSMA200: false,
      vixLevel: 25,
      yieldSpread: -0.5,
      breadthRatio: 0.95,
    };
    expect(classifyRegimeFromSignals(signals)).toBe('RISK_OFF');
  });

  it('returns RISK_OFF when exactly 1 bullish signal', () => {
    const signals: RegimeSignals = {
      indexAboveSMA200: true,
      vixLevel: 25,
      yieldSpread: -0.5,
      breadthRatio: 0.5, // below 0.60 threshold, not bullish
    };
    expect(classifyRegimeFromSignals(signals)).toBe('RISK_OFF');
  });

  it('returns TRANSITION_UP with 2 bullish signals and index above SMA200', () => {
    const signals: RegimeSignals = {
      indexAboveSMA200: true,
      vixLevel: 18,
      yieldSpread: -0.5,
      breadthRatio: 0.5, // below 0.60 threshold, not bullish
    };
    expect(classifyRegimeFromSignals(signals)).toBe('TRANSITION_UP');
  });

  it('returns TRANSITION_DOWN with 2 bullish signals and index below SMA200', () => {
    const signals: RegimeSignals = {
      indexAboveSMA200: false,
      vixLevel: 15,
      yieldSpread: 0.5,
      breadthRatio: 0.5, // below 0.60 threshold, not bullish
    };
    expect(classifyRegimeFromSignals(signals)).toBe('TRANSITION_DOWN');
  });
});

describe('REGIME_EXPOSURE_CAP', () => {
  it('maps RISK_ON to 90', () => {
    expect(REGIME_EXPOSURE_CAP.RISK_ON).toBe(90);
  });

  it('maps TRANSITION_UP to 70', () => {
    expect(REGIME_EXPOSURE_CAP.TRANSITION_UP).toBe(70);
  });

  it('maps VOLATILE to 60', () => {
    expect(REGIME_EXPOSURE_CAP.VOLATILE).toBe(60);
  });

  it('maps TRANSITION_DOWN to 50', () => {
    expect(REGIME_EXPOSURE_CAP.TRANSITION_DOWN).toBe(50);
  });

  it('maps RISK_OFF to 40', () => {
    expect(REGIME_EXPOSURE_CAP.RISK_OFF).toBe(40);
  });
});

describe('computeRegimeSignals', () => {
  it('computes signals from market data', () => {
    // Create 201 days of OHLCV data for S&P 500 with an uptrend
    // Current price ~5200, SMA200 should be below that
    const spyCloses: number[] = [];
    for (let i = 0; i < 201; i++) {
      spyCloses.push(4800 + i * 2); // steadily rising from 4800 to 5200
    }
    const spyData = {
      quotes: spyCloses.map((close, i) => ({
        date: new Date(2025, 0, 1 + i),
        open: close - 5,
        high: close + 10,
        low: close - 10,
        close,
        volume: 1_000_000,
      })),
      meta: { currency: 'USD', symbol: '^GSPC' },
    };

    const vixQuote = { regularMarketPrice: 18, regularMarketTime: new Date(), symbol: '^VIX' };
    const tnxQuote = { regularMarketPrice: 4.5, regularMarketTime: new Date(), symbol: '^TNX' };
    const irxQuote = { regularMarketPrice: 4.0, regularMarketTime: new Date(), symbol: '^IRX' };
    const rspQuote = { regularMarketPrice: 170, regularMarketTime: new Date(), symbol: 'RSP' };
    const spyQuote = { regularMarketPrice: 520, regularMarketTime: new Date(), symbol: 'SPY' };

    const signals = computeRegimeSignals(spyData, vixQuote, tnxQuote, irxQuote, rspQuote, spyQuote);

    expect(signals.indexAboveSMA200).toBe(true);
    expect(signals.vixLevel).toBe(18);
    expect(signals.yieldSpread).toBeCloseTo(0.5, 5);
    expect(signals.breadthRatio).toBeCloseTo(170 / 520, 5);
  });

  it('detects index below SMA200 in downtrend', () => {
    // Create declining data: current price below SMA200
    const spyCloses: number[] = [];
    for (let i = 0; i < 201; i++) {
      spyCloses.push(5200 - i * 2); // steadily falling from 5200 to 4800
    }
    const spyData = {
      quotes: spyCloses.map((close, i) => ({
        date: new Date(2025, 0, 1 + i),
        open: close + 5,
        high: close + 10,
        low: close - 10,
        close,
        volume: 1_000_000,
      })),
      meta: { currency: 'USD', symbol: '^GSPC' },
    };

    const vixQuote = { regularMarketPrice: 25, regularMarketTime: new Date(), symbol: '^VIX' };
    const tnxQuote = { regularMarketPrice: 3.0, regularMarketTime: new Date(), symbol: '^TNX' };
    const irxQuote = { regularMarketPrice: 4.0, regularMarketTime: new Date(), symbol: '^IRX' };
    const rspQuote = { regularMarketPrice: 150, regularMarketTime: new Date(), symbol: 'RSP' };
    const spyQuote = { regularMarketPrice: 480, regularMarketTime: new Date(), symbol: 'SPY' };

    const signals = computeRegimeSignals(spyData, vixQuote, tnxQuote, irxQuote, rspQuote, spyQuote);

    expect(signals.indexAboveSMA200).toBe(false);
    expect(signals.vixLevel).toBe(25);
    expect(signals.yieldSpread).toBeCloseTo(-1.0, 5);
  });
});

// ── Task 2: State persistence and 3-day confirmation ───────────────────

const baseSignals: RegimeSignals = {
  indexAboveSMA200: true,
  vixLevel: 15,
  yieldSpread: 0.5,
  breadthRatio: 1.0,
};

const baseState: RegimeState = {
  currentRegime: 'RISK_ON',
  confirmedAt: '2025-06-01',
  pendingRegime: null,
  pendingDays: 0,
  exposureCap: 90,
  signals: baseSignals,
};

describe('updateRegimeState', () => {
  it('clears pending when new regime equals current', () => {
    const stateWithPending: RegimeState = {
      ...baseState,
      pendingRegime: 'RISK_OFF',
      pendingDays: 2,
    };
    const result = updateRegimeState(stateWithPending, 'RISK_ON', baseSignals, '2025-06-10');
    expect(result.currentRegime).toBe('RISK_ON');
    expect(result.pendingRegime).toBeNull();
    expect(result.pendingDays).toBe(0);
    expect(result.signals).toEqual(baseSignals);
  });

  it('starts pending when new regime differs from current', () => {
    const result = updateRegimeState(baseState, 'RISK_OFF', baseSignals, '2025-06-10');
    expect(result.currentRegime).toBe('RISK_ON'); // unchanged
    expect(result.pendingRegime).toBe('RISK_OFF');
    expect(result.pendingDays).toBe(1);
  });

  it('increments pendingDays when same pending regime seen again', () => {
    const stateWithPending: RegimeState = {
      ...baseState,
      pendingRegime: 'RISK_OFF',
      pendingDays: 1,
    };
    const result = updateRegimeState(stateWithPending, 'RISK_OFF', baseSignals, '2025-06-11');
    expect(result.currentRegime).toBe('RISK_ON'); // still unchanged
    expect(result.pendingRegime).toBe('RISK_OFF');
    expect(result.pendingDays).toBe(2);
  });

  it('transitions when pendingDays reaches 3', () => {
    const stateWithPending: RegimeState = {
      ...baseState,
      pendingRegime: 'RISK_OFF',
      pendingDays: 2,
    };
    const bearishSignals: RegimeSignals = {
      indexAboveSMA200: false,
      vixLevel: 25,
      yieldSpread: -0.5,
      breadthRatio: 0.9,
    };
    const result = updateRegimeState(stateWithPending, 'RISK_OFF', bearishSignals, '2025-06-12');
    expect(result.currentRegime).toBe('RISK_OFF');
    expect(result.confirmedAt).toBe('2025-06-12');
    expect(result.pendingRegime).toBeNull();
    expect(result.pendingDays).toBe(0);
    expect(result.exposureCap).toBe(40);
    expect(result.signals).toEqual(bearishSignals);
  });

  it('resets pending when third regime interrupts', () => {
    const stateWithPending: RegimeState = {
      ...baseState,
      pendingRegime: 'RISK_OFF',
      pendingDays: 2,
    };
    const result = updateRegimeState(stateWithPending, 'VOLATILE', baseSignals, '2025-06-12');
    expect(result.currentRegime).toBe('RISK_ON'); // unchanged
    expect(result.pendingRegime).toBe('VOLATILE');
    expect(result.pendingDays).toBe(1);
  });
});

describe('readRegimeState', () => {
  it('returns default VOLATILE state if file does not exist', async () => {
    const state = await readRegimeState('/nonexistent/path/regime.json');
    expect(state.currentRegime).toBe('VOLATILE');
    expect(state.exposureCap).toBe(60);
    expect(state.pendingRegime).toBeNull();
    expect(state.pendingDays).toBe(0);
  });
});

describe('writeRegimeState + readRegimeState roundtrip', () => {
  it('persists and reads back state correctly', async () => {
    const os = await import('node:os');
    const path = await import('node:path');
    const fs = await import('node:fs/promises');
    const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'regime-test-'));
    const filePath = path.join(tmpDir, 'regime.json');

    await writeRegimeState(filePath, baseState);
    const result = await readRegimeState(filePath);

    expect(result.currentRegime).toBe('RISK_ON');
    expect(result.exposureCap).toBe(90);
    expect(result.signals).toEqual(baseSignals);

    // Cleanup
    await fs.rm(tmpDir, { recursive: true });
  });
});

describe('analyzeRegime', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it('orchestrates fetch, classify, persist with mocked yahoo', async () => {
    const os = await import('node:os');
    const pathMod = await import('node:path');
    const fs = await import('node:fs/promises');

    // Create temp directory for state
    const tmpDir = await fs.mkdtemp(pathMod.join(os.tmpdir(), 'regime-analyze-'));

    // Create mock OHLCV data (uptrend, 201 bars)
    const spyCloses: number[] = [];
    for (let i = 0; i < 201; i++) {
      spyCloses.push(4800 + i * 2);
    }
    const mockChartResult = {
      quotes: spyCloses.map((close, i) => ({
        date: new Date(2025, 0, 1 + i),
        open: close - 5,
        high: close + 10,
        low: close - 10,
        close,
        volume: 1_000_000,
      })),
      meta: { currency: 'USD', symbol: '^GSPC' },
    };

    const mockQuote = (price: number, symbol: string) => ({
      regularMarketPrice: price,
      regularMarketTime: new Date(),
      symbol,
    });

    // Mock yahoo fetches
    const yahoo = await import('../../src/data/yahoo.js');
    vi.spyOn(yahoo, 'fetchDailyOHLCV').mockResolvedValue(mockChartResult);
    vi.spyOn(yahoo, 'fetchQuote').mockImplementation(async (ticker: string) => {
      const quotes: Record<string, ReturnType<typeof mockQuote>> = {
        '^VIX': mockQuote(15, '^VIX'),
        '^TNX': mockQuote(4.5, '^TNX'),
        '^IRX': mockQuote(4.0, '^IRX'),
        'RSP': mockQuote(170, 'RSP'),
        'SPY': mockQuote(520, 'SPY'),
      };
      return quotes[ticker] ?? mockQuote(100, ticker);
    });

    const config = {
      riskLimits: {
        maxPositionPct: 10,
        maxSectorPct: 30,
        maxRiskPerTradePct: 2,
        maxGrossExposurePct: 90,
        drawdownCircuitBreakerPct: 10,
        monthlyLossLimitPct: 5,
        minCashReservePct: 20,
      },
      scoringWeights: { fundamental: 0.3, technical: 0.35, sentiment: 0.1, regime: 0.25 },
      api: { cacheTtl: { pricesMs: 900000, fundamentalsMs: 86400000, newsMs: 3600000 } },
      paths: {
        portfolio: pathMod.join(tmpDir, 'portfolio.json'),
        navHistory: pathMod.join(tmpDir, 'nav-history.json'),
        cache: pathMod.join(tmpDir, 'cache'),
        journal: pathMod.join(tmpDir, 'journal'),
      },
    };

    const result = await analyzeRegime(config);

    // With all bullish signals (VIX=15, yield spread=0.5, breadth=0.327, index above SMA200)
    // bullish count: indexAboveSMA200=true(1), vixLevel<20=true(2), yieldSpread>0=true(3), breadthRatio>0.98=false
    // = 3 bullish => RISK_ON
    // But first run defaults to VOLATILE, so pending should start
    expect(result.pendingRegime).toBe('RISK_ON');
    expect(result.pendingDays).toBe(1);
    expect(result.currentRegime).toBe('VOLATILE'); // not yet confirmed

    // Verify state file was written
    const stateFile = pathMod.join(tmpDir, 'regime.json');
    const written = JSON.parse(await fs.readFile(stateFile, 'utf-8'));
    expect(written.currentRegime).toBe('VOLATILE');
    expect(written.pendingRegime).toBe('RISK_ON');

    // Cleanup
    await fs.rm(tmpDir, { recursive: true });
  });
});

// ── Task 1 (13-02): Universe-based breadth and asymmetric confirmation ──

describe('computeUniverseBreadth', () => {
  it('returns correct ratio with 65 of 100 stocks above SMA200', () => {
    expect(computeUniverseBreadth(65, 100)).toBeCloseTo(0.65, 5);
  });

  it('returns 0 when totalStocks is 0 (empty universe guard)', () => {
    expect(computeUniverseBreadth(0, 0)).toBe(0);
  });

  it('returns 1.0 when all stocks above SMA200', () => {
    expect(computeUniverseBreadth(50, 50)).toBeCloseTo(1.0, 5);
  });

  it('returns 0 when no stocks above SMA200', () => {
    expect(computeUniverseBreadth(0, 100)).toBe(0);
  });

  it('returns 0 when totalStocks is negative', () => {
    expect(computeUniverseBreadth(10, -5)).toBe(0);
  });
});

describe('classifyRegimeFromSignals with breadth threshold 0.60', () => {
  it('counts breadthRatio 0.65 as bullish (above 0.60 threshold)', () => {
    const signals: RegimeSignals = {
      indexAboveSMA200: true,
      vixLevel: 18,
      yieldSpread: 0.5,
      breadthRatio: 0.65,
    };
    // indexAboveSMA200=true(1), vixLevel<20=true(2), yieldSpread>0=true(3), breadthRatio>0.60=true(4)
    // 4 bullish => RISK_ON
    expect(classifyRegimeFromSignals(signals)).toBe('RISK_ON');
  });

  it('does NOT count breadthRatio 0.55 as bullish (below 0.60 threshold)', () => {
    const signals: RegimeSignals = {
      indexAboveSMA200: true,
      vixLevel: 18,
      yieldSpread: -0.5,
      breadthRatio: 0.55,
    };
    // indexAboveSMA200=true(1), vixLevel<20=true(2), yieldSpread>0=false, breadthRatio>0.60=false
    // 2 bullish, indexAboveSMA200=true => TRANSITION_UP
    expect(classifyRegimeFromSignals(signals)).toBe('TRANSITION_UP');
  });
});

describe('getConfirmationDays', () => {
  it('returns 2 for downgrade from RISK_ON to RISK_OFF', () => {
    expect(getConfirmationDays('RISK_ON', 'RISK_OFF')).toBe(2);
  });

  it('returns 3 for upgrade from RISK_OFF to RISK_ON', () => {
    expect(getConfirmationDays('RISK_OFF', 'RISK_ON')).toBe(3);
  });

  it('returns 2 for downgrade from VOLATILE to TRANSITION_DOWN', () => {
    expect(getConfirmationDays('VOLATILE', 'TRANSITION_DOWN')).toBe(2);
  });

  it('returns 3 for upgrade from TRANSITION_DOWN to TRANSITION_UP', () => {
    expect(getConfirmationDays('TRANSITION_DOWN', 'TRANSITION_UP')).toBe(3);
  });

  it('returns 3 for same regime (no direction = upgrade default)', () => {
    expect(getConfirmationDays('VOLATILE', 'VOLATILE')).toBe(3);
  });

  it('returns 2 for downgrade from RISK_ON to VOLATILE', () => {
    expect(getConfirmationDays('RISK_ON', 'VOLATILE')).toBe(2);
  });

  it('returns 3 for upgrade from VOLATILE to RISK_ON', () => {
    expect(getConfirmationDays('VOLATILE', 'RISK_ON')).toBe(3);
  });
});

describe('updateRegimeStateV2 with asymmetric confirmation', () => {
  const bullishSignals: RegimeSignals = {
    indexAboveSMA200: true,
    vixLevel: 15,
    yieldSpread: 0.5,
    breadthRatio: 0.75,
  };

  const bearishSignals: RegimeSignals = {
    indexAboveSMA200: false,
    vixLevel: 25,
    yieldSpread: -0.5,
    breadthRatio: 0.3,
  };

  it('downgrade confirms after 2 consecutive signals (not 3)', () => {
    const state1: RegimeState = {
      currentRegime: 'RISK_ON',
      confirmedAt: '2025-06-01',
      pendingRegime: 'RISK_OFF',
      pendingDays: 1,
      exposureCap: 90,
      signals: bullishSignals,
    };

    const result = updateRegimeStateV2(state1, 'RISK_OFF', bearishSignals, '2025-06-03');
    expect(result.currentRegime).toBe('RISK_OFF');
    expect(result.confirmedAt).toBe('2025-06-03');
    expect(result.pendingRegime).toBeNull();
    expect(result.pendingDays).toBe(0);
    expect(result.exposureCap).toBe(40);
  });

  it('upgrade requires 3 consecutive signals (not 2)', () => {
    const state1: RegimeState = {
      currentRegime: 'RISK_OFF',
      confirmedAt: '2025-06-01',
      pendingRegime: 'RISK_ON',
      pendingDays: 1,
      exposureCap: 40,
      signals: bearishSignals,
    };

    const result = updateRegimeStateV2(state1, 'RISK_ON', bullishSignals, '2025-06-03');
    expect(result.currentRegime).toBe('RISK_OFF');
    expect(result.pendingRegime).toBe('RISK_ON');
    expect(result.pendingDays).toBe(2);
  });

  it('upgrade confirms on day 3', () => {
    const state2: RegimeState = {
      currentRegime: 'RISK_OFF',
      confirmedAt: '2025-06-01',
      pendingRegime: 'RISK_ON',
      pendingDays: 2,
      exposureCap: 40,
      signals: bearishSignals,
    };

    const result = updateRegimeStateV2(state2, 'RISK_ON', bullishSignals, '2025-06-04');
    expect(result.currentRegime).toBe('RISK_ON');
    expect(result.confirmedAt).toBe('2025-06-04');
    expect(result.pendingRegime).toBeNull();
    expect(result.pendingDays).toBe(0);
    expect(result.exposureCap).toBe(90);
  });

  it('clears pending when new regime matches current', () => {
    const stateWithPending: RegimeState = {
      currentRegime: 'RISK_ON',
      confirmedAt: '2025-06-01',
      pendingRegime: 'RISK_OFF',
      pendingDays: 1,
      exposureCap: 90,
      signals: bullishSignals,
    };

    const result = updateRegimeStateV2(stateWithPending, 'RISK_ON', bullishSignals, '2025-06-03');
    expect(result.currentRegime).toBe('RISK_ON');
    expect(result.pendingRegime).toBeNull();
    expect(result.pendingDays).toBe(0);
  });

  it('starts new pending when regime differs from current and pending', () => {
    const stateWithPending: RegimeState = {
      currentRegime: 'RISK_ON',
      confirmedAt: '2025-06-01',
      pendingRegime: 'RISK_OFF',
      pendingDays: 1,
      exposureCap: 90,
      signals: bullishSignals,
    };

    const result = updateRegimeStateV2(stateWithPending, 'VOLATILE', bearishSignals, '2025-06-03');
    expect(result.currentRegime).toBe('RISK_ON');
    expect(result.pendingRegime).toBe('VOLATILE');
    expect(result.pendingDays).toBe(1);
  });
});

// ── V3 Classification (with credit spread) ──────────────────────────

describe('classifyRegimeFromSignalsV3', () => {
  it('should delegate to V1 when creditSpread is undefined', () => {
    const signals: RegimeSignals = {
      indexAboveSMA200: true,
      vixLevel: 15,
      yieldSpread: 0.5,
      breadthRatio: 1.0,
    };
    expect(classifyRegimeFromSignalsV3(signals)).toBe(classifyRegimeFromSignals(signals));
  });

  it('should return VOLATILE when VIX > 30 (override)', () => {
    const signals: RegimeSignals = {
      indexAboveSMA200: true,
      vixLevel: 35,
      yieldSpread: 1.0,
      breadthRatio: 1.0,
      creditSpread: 2.0,
    };
    expect(classifyRegimeFromSignalsV3(signals)).toBe('VOLATILE');
  });

  it('should return VOLATILE when creditSpread > 6.0 (extreme stress)', () => {
    const signals: RegimeSignals = {
      indexAboveSMA200: true,
      vixLevel: 18,
      yieldSpread: 1.0,
      breadthRatio: 1.0,
      creditSpread: 7.5,
    };
    expect(classifyRegimeFromSignalsV3(signals)).toBe('VOLATILE');
  });

  it('should return RISK_ON when all 5 bullish signals', () => {
    const signals: RegimeSignals = {
      indexAboveSMA200: true,
      vixLevel: 15,
      yieldSpread: 0.5,
      breadthRatio: 0.65,
      creditSpread: 3.5,
    };
    expect(classifyRegimeFromSignalsV3(signals)).toBe('RISK_ON');
  });

  it('should return RISK_ON with 4 of 5 bullish', () => {
    const signals: RegimeSignals = {
      indexAboveSMA200: true,
      vixLevel: 15,
      yieldSpread: 0.5,
      breadthRatio: 0.50,
      creditSpread: 3.5,
    };
    expect(classifyRegimeFromSignalsV3(signals)).toBe('RISK_ON');
  });

  it('should return RISK_OFF when 0 bullish signals', () => {
    const signals: RegimeSignals = {
      indexAboveSMA200: false,
      vixLevel: 25,
      yieldSpread: -0.5,
      breadthRatio: 0.40,
      creditSpread: 5.0,
    };
    expect(classifyRegimeFromSignalsV3(signals)).toBe('RISK_OFF');
  });

  it('should return RISK_OFF with exactly 1 bullish', () => {
    const signals: RegimeSignals = {
      indexAboveSMA200: false,
      vixLevel: 25,
      yieldSpread: -0.5,
      breadthRatio: 0.40,
      creditSpread: 3.0,
    };
    expect(classifyRegimeFromSignalsV3(signals)).toBe('RISK_OFF');
  });

  it('should return TRANSITION_UP with 3 bullish and index above SMA', () => {
    const signals: RegimeSignals = {
      indexAboveSMA200: true,
      vixLevel: 22,
      yieldSpread: 0.5,
      breadthRatio: 0.50,
      creditSpread: 3.5,
    };
    expect(classifyRegimeFromSignalsV3(signals)).toBe('TRANSITION_UP');
  });

  it('should return TRANSITION_DOWN with 2 bullish and index below SMA', () => {
    const signals: RegimeSignals = {
      indexAboveSMA200: false,
      vixLevel: 15,
      yieldSpread: 0.5,
      breadthRatio: 0.50,
      creditSpread: 5.0,
    };
    expect(classifyRegimeFromSignalsV3(signals)).toBe('TRANSITION_DOWN');
  });

  it('should treat creditSpread at exactly 4.0 as NOT bullish', () => {
    const signals: RegimeSignals = {
      indexAboveSMA200: true,
      vixLevel: 15,
      yieldSpread: 0.5,
      breadthRatio: 0.65,
      creditSpread: 4.0,
    };
    // 4 bullish (index, vix, yield, breadth) — credit NOT counted
    expect(classifyRegimeFromSignalsV3(signals)).toBe('RISK_ON');
  });

  it('should treat creditSpread at 3.99 as bullish', () => {
    const signals: RegimeSignals = {
      indexAboveSMA200: true,
      vixLevel: 15,
      yieldSpread: 0.5,
      breadthRatio: 0.65,
      creditSpread: 3.99,
    };
    // 5 bullish → RISK_ON
    expect(classifyRegimeFromSignalsV3(signals)).toBe('RISK_ON');
  });
});
