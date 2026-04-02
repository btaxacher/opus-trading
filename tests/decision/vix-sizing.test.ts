import { describe, it, expect } from 'vitest';
import { computeVixAdjustedSize } from '../../src/portfolio/risk-v2.js';

/**
 * VIX-adjusted position sizing tests.
 *
 * Fixed inputs: NAV=45000, maxRiskPct=2, entryPrice=100, stopLossPrice=93, maxPositionPct=undefined
 * Base calculation: maxRisk = 45000 * 0.02 = 900, riskPerShare = 7
 * baseShares = floor(900 / 7) = 128 (no position cap applied)
 *
 * VIX multiplier = 20 / clamp(vix, 12, 40)
 * vixShares = floor(baseShares * multiplier)
 * Result = Math.min(baseShares, vixShares) -- RISK-04: never increase above base
 */
describe('computeVixAdjustedSize', () => {
  const NAV = 45_000;
  const MAX_RISK_PCT = 2;
  const ENTRY = 100;
  const STOP = 93;
  const MAX_POS_PCT = undefined; // no cap so baseShares = 128
  const BASE_SHARES = 128; // floor(900 / 7)

  it('VIX=20 -> multiplier 1.0 -> returns baseShares (neutral)', () => {
    const result = computeVixAdjustedSize(NAV, MAX_RISK_PCT, ENTRY, STOP, MAX_POS_PCT, 20);
    // multiplier = 20/20 = 1.0, vixShares = floor(128 * 1.0) = 128
    // Math.min(128, 128) = 128
    expect(result).toBe(BASE_SHARES);
  });

  it('VIX=30 -> multiplier 0.667 -> returns ~67% of base (reduced)', () => {
    const result = computeVixAdjustedSize(NAV, MAX_RISK_PCT, ENTRY, STOP, MAX_POS_PCT, 30);
    // multiplier = 20/30 = 0.6667, vixShares = floor(128 * 0.6667) = 85
    // Math.min(128, 85) = 85
    expect(result).toBe(85);
  });

  it('VIX=40 -> multiplier 0.5 -> returns 50% of base (minimum)', () => {
    const result = computeVixAdjustedSize(NAV, MAX_RISK_PCT, ENTRY, STOP, MAX_POS_PCT, 40);
    // multiplier = 20/40 = 0.5, vixShares = floor(128 * 0.5) = 64
    // Math.min(128, 64) = 64
    expect(result).toBe(64);
  });

  it('VIX=15 -> multiplier 1.333 -> Math.min returns baseShares (RISK-04: never increase)', () => {
    const result = computeVixAdjustedSize(NAV, MAX_RISK_PCT, ENTRY, STOP, MAX_POS_PCT, 15);
    // multiplier = 20/15 = 1.333, vixShares = floor(128 * 1.333) = 170
    // Math.min(128, 170) = 128 -- RISK-04 enforcement
    expect(result).toBe(BASE_SHARES);
  });

  it('VIX=12 -> clamped to 12, multiplier 1.667 -> still returns baseShares (RISK-04)', () => {
    const result = computeVixAdjustedSize(NAV, MAX_RISK_PCT, ENTRY, STOP, MAX_POS_PCT, 12);
    // clamp(12, 12, 40) = 12, multiplier = 20/12 = 1.667
    // vixShares = floor(128 * 1.667) = 213, Math.min(128, 213) = 128
    expect(result).toBe(BASE_SHARES);
  });

  it('VIX=10 -> clamped to 12 (below floor) -> returns baseShares', () => {
    const result = computeVixAdjustedSize(NAV, MAX_RISK_PCT, ENTRY, STOP, MAX_POS_PCT, 10);
    // clamp(10, 12, 40) = 12, multiplier = 20/12 = 1.667
    // vixShares = floor(128 * 1.667) = 213, Math.min(128, 213) = 128
    expect(result).toBe(BASE_SHARES);
  });

  it('VIX=50 -> clamped to 40 (above ceiling) -> returns 50% of base', () => {
    const result = computeVixAdjustedSize(NAV, MAX_RISK_PCT, ENTRY, STOP, MAX_POS_PCT, 50);
    // clamp(50, 12, 40) = 40, multiplier = 20/40 = 0.5
    // vixShares = floor(128 * 0.5) = 64, Math.min(128, 64) = 64
    expect(result).toBe(64);
  });

  it('returns 0 when baseShares is 0', () => {
    // entryPrice == stopLossPrice -> riskPerShare = 0 -> baseShares = 0
    const result = computeVixAdjustedSize(NAV, MAX_RISK_PCT, 100, 100, MAX_POS_PCT, 25);
    expect(result).toBe(0);
  });
});
