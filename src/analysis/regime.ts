/**
 * Market regime classification module.
 *
 * Classifies the market into one of 5 regimes based on S&P 500/SMA200,
 * VIX level, yield curve spread, and market breadth. Regime determines
 * the maximum portfolio exposure cap (40-90%).
 *
 * 3-day confirmation prevents whipsaw regime changes.
 */

import { readFile, mkdir } from 'node:fs/promises';
import path from 'node:path';
import writeFileAtomic from 'write-file-atomic';
import { computeSMA } from './indicators.js';
import { fetchDailyOHLCV, fetchQuote } from '../data/yahoo.js';
import type { ChartResult, Quote } from '../data/types.js';
import type { Config } from '../config/schema.js';
import { isFeatureEnabled } from '../utils/feature-flags.js';
import { fetchCreditSpread, fetchYieldSpread10Y2Y } from '../data/fred.js';

// ── Types ──────────────────────────────────────────────────────────────

export type RegimeName =
  | 'RISK_ON'
  | 'RISK_OFF'
  | 'TRANSITION_UP'
  | 'TRANSITION_DOWN'
  | 'VOLATILE';

export interface RegimeSignals {
  readonly indexAboveSMA200: boolean;
  readonly vixLevel: number;
  readonly yieldSpread: number;
  readonly breadthRatio: number;
  readonly creditSpread?: number; // HY OAS from FRED (optional)
}

export interface RegimeState {
  readonly currentRegime: RegimeName;
  readonly confirmedAt: string;
  readonly pendingRegime: RegimeName | null;
  readonly pendingDays: number;
  readonly exposureCap: number;
  readonly signals: RegimeSignals;
}

// ── Exposure Caps ──────────────────────────────────────────────────────

export const REGIME_EXPOSURE_CAP: Readonly<Record<RegimeName, number>> = {
  RISK_ON: 90,
  TRANSITION_UP: 70,
  VOLATILE: 60,
  TRANSITION_DOWN: 50,
  RISK_OFF: 40,
} as const;

// ── Regime Order (for asymmetric confirmation) ────────────────────────

const REGIME_ORDER: Readonly<Record<RegimeName, number>> = {
  RISK_ON: 4,
  TRANSITION_UP: 3,
  VOLATILE: 2,
  TRANSITION_DOWN: 1,
  RISK_OFF: 0,
} as const;

// ── Universe-based Breadth (pure) ─────────────────────────────────────

/**
 * Compute breadth ratio from universe stocks above SMA200.
 * Pure function: stocksAboveSMA200 / totalStocks.
 * Returns 0 if totalStocks <= 0 (empty universe guard).
 */
export function computeUniverseBreadth(
  stocksAboveSMA200: number,
  totalStocks: number,
): number {
  if (totalStocks <= 0) return 0;
  return stocksAboveSMA200 / totalStocks;
}

// ── Asymmetric Confirmation Days (pure) ───────────────────────────────

/**
 * Get confirmation days based on regime transition direction.
 * Downgrades (lower order) confirm in 2 days (fast risk-off).
 * Upgrades (higher or equal order) confirm in 3 days (slow risk-on).
 */
export function getConfirmationDays(
  currentRegime: RegimeName,
  newRegime: RegimeName,
): number {
  const currentOrder = REGIME_ORDER[currentRegime];
  const newOrder = REGIME_ORDER[newRegime];
  return newOrder < currentOrder ? 2 : 3;
}

// ── Classification (pure) ──────────────────────────────────────────────

/**
 * Classify market regime from pre-computed signals.
 *
 * Priority: VIX > 30 always VOLATILE.
 * Then count bullish signals: >=3 RISK_ON, <=1 RISK_OFF,
 * 2 = TRANSITION_UP (if index above SMA200) or TRANSITION_DOWN.
 */
export function classifyRegimeFromSignals(signals: RegimeSignals): RegimeName {
  if (signals.vixLevel > 30) {
    return 'VOLATILE';
  }

  let bullishCount = 0;
  if (signals.indexAboveSMA200) bullishCount++;
  if (signals.vixLevel < 20) bullishCount++;
  if (signals.yieldSpread > 0) bullishCount++;
  if (signals.breadthRatio > 0.60) bullishCount++;

  if (bullishCount >= 3) return 'RISK_ON';
  if (bullishCount <= 1) return 'RISK_OFF';

  // Exactly 2 bullish signals
  return signals.indexAboveSMA200 ? 'TRANSITION_UP' : 'TRANSITION_DOWN';
}

// ── V3 Classification (with credit spread) ────────────────────────────

/**
 * Enhanced regime classification with 5 signals (includes FRED credit spread).
 * Falls back to 4-signal classification when creditSpread is unavailable.
 *
 * Overrides: VIX > 30 → VOLATILE, creditSpread > 6.0 → VOLATILE.
 * 5 bullish signals: index>SMA200, VIX<20, yieldSpread>0, breadth>0.60, creditSpread<4.0.
 * >=4 bullish → RISK_ON, <=1 → RISK_OFF, 2-3 → TRANSITION with SMA200 tiebreaker.
 */
export function classifyRegimeFromSignalsV3(signals: RegimeSignals): RegimeName {
  if (signals.creditSpread === undefined) {
    return classifyRegimeFromSignals(signals);
  }

  // Override: extreme conditions
  if (signals.vixLevel > 30) return 'VOLATILE';
  if (signals.creditSpread > 6.0) return 'VOLATILE';

  let bullishCount = 0;
  if (signals.indexAboveSMA200) bullishCount++;
  if (signals.vixLevel < 20) bullishCount++;
  if (signals.yieldSpread > 0) bullishCount++;
  if (signals.breadthRatio > 0.60) bullishCount++;
  if (signals.creditSpread < 4.0) bullishCount++;

  if (bullishCount >= 4) return 'RISK_ON';
  if (bullishCount <= 1) return 'RISK_OFF';

  // 2-3 bullish signals
  return signals.indexAboveSMA200 ? 'TRANSITION_UP' : 'TRANSITION_DOWN';
}

// ── Signal Computation ─────────────────────────────────────────────────

/**
 * Compute regime signals from pre-fetched market data.
 *
 * - indexAboveSMA200: S&P 500 last close > 200-SMA of closes
 * - vixLevel: VIX current price
 * - yieldSpread: 10Y yield (TNX) - 13W yield (IRX), both in %
 * - breadthRatio: RSP price / SPY price (equal-weight vs cap-weight)
 */
export function computeRegimeSignals(
  spyData: ChartResult,
  vixQuote: Quote,
  tnxQuote: Quote,
  irxQuote: Quote,
  rspQuote: Quote,
  spyQuote: Quote,
): RegimeSignals {
  const closes = spyData.quotes.map((q) => q.close);
  const sma200 = computeSMA(closes, 200);
  const latestSMA200 = sma200.length > 0 ? sma200[sma200.length - 1] : 0;
  const latestClose = closes.length > 0 ? closes[closes.length - 1] : 0;

  return {
    indexAboveSMA200: latestClose > latestSMA200,
    vixLevel: vixQuote.regularMarketPrice,
    yieldSpread: tnxQuote.regularMarketPrice - irxQuote.regularMarketPrice,
    breadthRatio: rspQuote.regularMarketPrice / spyQuote.regularMarketPrice,
  };
}

// ── State Persistence ──────────────────────────────────────────────────

const DEFAULT_REGIME_STATE: RegimeState = {
  currentRegime: 'VOLATILE',
  confirmedAt: new Date().toISOString().slice(0, 10),
  pendingRegime: null,
  pendingDays: 0,
  exposureCap: 60,
  signals: {
    indexAboveSMA200: false,
    vixLevel: 25,
    yieldSpread: 0,
    breadthRatio: 1.0,
  },
};

export async function readRegimeState(statePath: string): Promise<RegimeState> {
  try {
    const raw = await readFile(statePath, 'utf-8');
    return JSON.parse(raw) as RegimeState;
  } catch {
    return {
      ...DEFAULT_REGIME_STATE,
      confirmedAt: new Date().toISOString().slice(0, 10),
    };
  }
}

export async function writeRegimeState(
  statePath: string,
  state: RegimeState,
): Promise<void> {
  const dir = path.dirname(statePath);
  await mkdir(dir, { recursive: true });
  await writeFileAtomic(statePath, JSON.stringify(state, null, 2));
}

// ── Confirmation Logic (pure) ──────────────────────────────────────────

/**
 * Update regime state with 3-day confirmation logic.
 *
 * - Same regime as current: clear pending, update signals
 * - Same as pending: increment pendingDays; if >= 3, transition
 * - Different from both: start new pending with pendingDays=1
 */
export function updateRegimeState(
  currentState: RegimeState,
  newRegime: RegimeName,
  newSignals: RegimeSignals,
  today: string,
): RegimeState {
  // Same regime as current: no change needed, clear pending
  if (newRegime === currentState.currentRegime) {
    return {
      ...currentState,
      pendingRegime: null,
      pendingDays: 0,
      signals: newSignals,
    };
  }

  // Same as pending regime: increment counter
  if (newRegime === currentState.pendingRegime) {
    const newPendingDays = currentState.pendingDays + 1;

    if (newPendingDays >= 3) {
      // Transition confirmed
      return {
        currentRegime: newRegime,
        confirmedAt: today,
        pendingRegime: null,
        pendingDays: 0,
        exposureCap: REGIME_EXPOSURE_CAP[newRegime],
        signals: newSignals,
      };
    }

    return {
      ...currentState,
      pendingDays: newPendingDays,
      signals: newSignals,
    };
  }

  // Different from both current and pending: start new pending
  return {
    ...currentState,
    pendingRegime: newRegime,
    pendingDays: 1,
    signals: newSignals,
  };
}

// ── V2 Confirmation Logic (asymmetric) ────────────────────────────────

/**
 * Update regime state with asymmetric confirmation logic.
 *
 * Same as updateRegimeState but uses getConfirmationDays:
 * - Downgrades confirm in 2 days (faster risk-off protection)
 * - Upgrades confirm in 3 days (slower risk-on to avoid whipsaw)
 */
export function updateRegimeStateV2(
  currentState: RegimeState,
  newRegime: RegimeName,
  newSignals: RegimeSignals,
  today: string,
): RegimeState {
  // Same regime as current: no change needed, clear pending
  if (newRegime === currentState.currentRegime) {
    return {
      ...currentState,
      pendingRegime: null,
      pendingDays: 0,
      signals: newSignals,
    };
  }

  // Same as pending regime: increment counter
  if (newRegime === currentState.pendingRegime) {
    const newPendingDays = currentState.pendingDays + 1;
    const requiredDays = getConfirmationDays(
      currentState.currentRegime,
      newRegime,
    );

    if (newPendingDays >= requiredDays) {
      // Transition confirmed
      return {
        currentRegime: newRegime,
        confirmedAt: today,
        pendingRegime: null,
        pendingDays: 0,
        exposureCap: REGIME_EXPOSURE_CAP[newRegime],
        signals: newSignals,
      };
    }

    return {
      ...currentState,
      pendingDays: newPendingDays,
      signals: newSignals,
    };
  }

  // Different from both current and pending: start new pending
  return {
    ...currentState,
    pendingRegime: newRegime,
    pendingDays: 1,
    signals: newSignals,
  };
}

// ── Universe Breadth Fetch ────────────────────────────────────────────

/**
 * Fetch universe breadth ratio by sampling top 50 stocks by market cap.
 * For each stock, fetch OHLCV, compute SMA200, check if close > SMA200.
 * Returns ratio of stocks above SMA200.
 * Falls back gracefully on individual ticker failures.
 */
export async function fetchUniverseBreadthRatio(
  config: Config,
): Promise<number> {
  const universePath = path.join(
    path.dirname(path.dirname(config.paths.portfolio)),
    'data',
    'universe.json',
  );

  const raw = await readFile(universePath, 'utf-8');
  const universe = JSON.parse(raw) as {
    stocks: Array<{ ticker: string; yahooTicker: string; marketCapBln: number }>;
  };

  // Sort by market cap descending, take top 50
  const sorted = [...universe.stocks].sort(
    (a, b) => (b.marketCapBln ?? 0) - (a.marketCapBln ?? 0),
  );
  const sample = sorted.slice(0, 50);

  if (sample.length === 0) return 0;

  // Process in batches of 5 for concurrency control
  let aboveCount = 0;
  let validCount = 0;
  const BATCH_SIZE = 5;

  for (let i = 0; i < sample.length; i += BATCH_SIZE) {
    const batch = sample.slice(i, i + BATCH_SIZE);
    const results = await Promise.allSettled(
      batch.map(async (stock) => {
        const chart = await fetchDailyOHLCV(
          stock.yahooTicker ?? stock.ticker,
          config,
        );
        const closes = chart.quotes.map((q) => q.close);
        if (closes.length < 200) return null;

        const sma = computeSMA(closes, 200);
        if (sma.length === 0) return null;

        const lastClose = closes[closes.length - 1];
        const lastSMA = sma[sma.length - 1];
        return lastClose > lastSMA;
      }),
    );

    for (const r of results) {
      if (r.status === 'fulfilled' && r.value !== null) {
        validCount++;
        if (r.value) aboveCount++;
      }
    }
  }

  return computeUniverseBreadth(aboveCount, validCount);
}

// ── Orchestration ──────────────────────────────────────────────────────

/**
 * Full regime analysis: fetch data, compute signals, classify,
 * apply confirmation logic, persist state.
 */
export async function analyzeRegime(config: Config): Promise<RegimeState> {
  const useV2 = isFeatureEnabled(config, 'v2_regime_detection');
  const useFred = isFeatureEnabled(config, 'v3_fred_regime') && Boolean(config.api.fredApiKey);

  // Fetch market data
  const [spyData, vixQuote, tnxQuote, irxQuote, rspQuote, spyQuote] =
    await Promise.all([
      fetchDailyOHLCV('^GSPC', config),
      fetchQuote('^VIX', config),
      fetchQuote('^TNX', config),
      fetchQuote('^IRX', config),
      fetchQuote('RSP', config),
      fetchQuote('SPY', config),
    ]);

  // Fetch FRED macro data in parallel (graceful — null on failure)
  let fredCreditSpread: number | null = null;
  let fredYieldSpread: number | null = null;
  if (useFred) {
    [fredCreditSpread, fredYieldSpread] = await Promise.all([
      fetchCreditSpread(config),
      fetchYieldSpread10Y2Y(config),
    ]);
  }

  // Compute base signals (v1)
  const baseSignals = computeRegimeSignals(
    spyData,
    vixQuote,
    tnxQuote,
    irxQuote,
    rspQuote,
    spyQuote,
  );

  // V2: replace breadth with universe-based computation (fallback to RSP/SPY)
  let signals: RegimeSignals = baseSignals;
  if (useV2) {
    try {
      const universeBreadth = await fetchUniverseBreadthRatio(config);
      signals = { ...signals, breadthRatio: universeBreadth };
    } catch {
      // Fallback to RSP/SPY breadth (v1 behavior)
    }
  }

  // V3: enhance with FRED data (yield spread + credit spread)
  if (useFred) {
    signals = {
      ...signals,
      yieldSpread: fredYieldSpread ?? signals.yieldSpread,
      creditSpread: fredCreditSpread ?? undefined,
    };
  }

  // Classify using V3 (5-signal) or V1 (4-signal)
  const newRegime = useFred
    ? classifyRegimeFromSignalsV3(signals)
    : classifyRegimeFromSignals(signals);

  // Read current state, update with confirmation, persist
  const statePath = path.join(path.dirname(config.paths.portfolio), 'regime.json');
  const currentState = await readRegimeState(statePath);
  const today = new Date().toISOString().slice(0, 10);

  // V2: use asymmetric confirmation; V1: use fixed 3-day confirmation
  const updatedState = useV2
    ? updateRegimeStateV2(currentState, newRegime, signals, today)
    : updateRegimeState(currentState, newRegime, signals, today);

  await writeRegimeState(statePath, updatedState);

  return updatedState;
}
