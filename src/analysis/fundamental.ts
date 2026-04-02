import type { FMPIncomeStatement, FMPKeyMetrics } from '../data/fmp.js';
import { fetchIncomeStatement, fetchKeyMetrics, fetchEarningsCalendar } from '../data/fmp.js';
import {
  fetchIncomeStatementYahoo,
  fetchKeyMetricsYahoo,
  fetchEarningsCalendarYahoo,
} from '../data/yahoo-fundamentals.js';
import type { FundamentalScore, RedFlag, FundamentalResult } from './types.js';
import type { Config } from '../config/schema.js';
import { isFeatureEnabled } from '../utils/feature-flags.js';

// ── Quality Score (0-40) ────────────────────────────────────────────

export function computeQualityScore(
  income: readonly FMPIncomeStatement[],
  metrics: readonly FMPKeyMetrics[],
): number {
  if (income.length === 0 || metrics.length === 0) return 0;

  const latest = income[0]; // FMP returns newest first
  const latestMetrics = metrics[0];
  let score = 0;

  // Gross margin
  if (latest.grossProfitRatio > 0.4) score += 10;
  else if (latest.grossProfitRatio > 0.25) score += 5;

  // Operating margin
  if (latest.operatingIncomeRatio > 0.15) score += 10;
  else if (latest.operatingIncomeRatio > 0.08) score += 5;

  // ROIC
  if (latestMetrics.roic !== null && latestMetrics.roic > 0.15) score += 10;
  else if (latestMetrics.roic !== null && latestMetrics.roic > 0.08) score += 5;

  // Debt/Equity
  if (latestMetrics.debtToEquity !== null && latestMetrics.debtToEquity < 1.0) score += 10;
  else if (latestMetrics.debtToEquity !== null && latestMetrics.debtToEquity < 2.0) score += 5;

  return Math.min(score, 40);
}

// ── Growth Score (0-30) ─────────────────────────────────────────────

export function computeGrowthScore(
  income: readonly FMPIncomeStatement[],
): number {
  if (income.length < 2) return 0;

  const [current, prior] = [income[0], income[1]];
  let score = 0;

  // Revenue growth
  if (prior.revenue > 0) {
    const revenueGrowth = (current.revenue - prior.revenue) / prior.revenue;
    if (revenueGrowth > 0.15) score += 15;
    else if (revenueGrowth > 0.05) score += 8;
  }

  // EPS growth
  if (prior.eps > 0) {
    const epsGrowth = (current.eps - prior.eps) / prior.eps;
    if (epsGrowth > 0.20) score += 15;
    else if (epsGrowth > 0.05) score += 8;
  }

  return Math.min(score, 30);
}

// ── Valuation Score (0-30) ──────────────────────────────────────────

export function computeValuationScore(
  metrics: readonly FMPKeyMetrics[],
): number {
  if (metrics.length === 0) return 0;

  const latest = metrics[0];
  let score = 0;

  // P/E ratio
  if (latest.peRatio !== null) {
    if (latest.peRatio > 0 && latest.peRatio < 15) score += 10;
    else if (latest.peRatio > 0 && latest.peRatio < 25) score += 5;
  }

  // P/B ratio
  if (latest.priceToBookRatio !== null) {
    if (latest.priceToBookRatio > 0 && latest.priceToBookRatio < 3) score += 10;
    else if (latest.priceToBookRatio > 0 && latest.priceToBookRatio < 5) score += 5;
  }

  // P/FCF ratio
  if (latest.priceToFreeCashFlowsRatio !== null) {
    if (latest.priceToFreeCashFlowsRatio > 0 && latest.priceToFreeCashFlowsRatio < 15) score += 10;
    else if (latest.priceToFreeCashFlowsRatio > 0 && latest.priceToFreeCashFlowsRatio < 25) score += 5;
  }

  return Math.min(score, 30);
}

// ── FCF Yield & Sector-Relative P/E (v2) ───────────────────────────

/**
 * Compute FCF Yield = freeCashflow / enterpriseValue.
 * Returns null for invalid inputs (null, non-finite, EV <= 0).
 */
export function computeFCFYield(
  freeCashflow: number | null | undefined,
  enterpriseValue: number | null | undefined,
): number | null {
  if (freeCashflow == null || enterpriseValue == null) return null;
  if (!isFinite(freeCashflow) || !isFinite(enterpriseValue)) return null;
  if (enterpriseValue <= 0) return null;
  return freeCashflow / enterpriseValue;
}

/** Compute median of a numeric array. Returns 0 for empty array. */
export function computeMedian(values: readonly number[]): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 !== 0
    ? sorted[mid]
    : (sorted[mid - 1] + sorted[mid]) / 2;
}

/** Compute Median Absolute Deviation. */
export function computeMAD(values: readonly number[], median: number): number {
  if (values.length === 0) return 0;
  const deviations = values.map((v) => Math.abs(v - median));
  return computeMedian(deviations);
}

/**
 * Compute sector-relative P/E z-score using modified z-score (MAD-based).
 * Returns null if fewer than 3 valid (> 0) PEs in sector.
 */
export function computeSectorRelativePE(
  stockPE: number,
  sectorPEs: readonly number[],
): { readonly zScore: number; readonly sectorMedian: number } | null {
  const validPEs = sectorPEs.filter((pe) => pe > 0);
  if (validPEs.length < 3) return null;

  const sectorMedian = computeMedian(validPEs);
  const mad = computeMAD(validPEs, sectorMedian);

  // Avoid division by zero: if MAD is 0, use 1 as fallback
  const denominator = mad > 0 ? mad : 1;
  const zScore = (stockPE - sectorMedian) / denominator;

  return { zScore, sectorMedian };
}

/** Score FCF Yield: >8% = 10, >4% = 5, else 0. */
export function scoreFCFYield(fcfYield: number | null): number {
  if (fcfYield == null) return 0;
  if (fcfYield > 0.08) return 10;
  if (fcfYield > 0.04) return 5;
  return 0;
}

/**
 * Score sector-relative P/E.
 * If sector data available: z < -1 = 10, z in [-1, 0] = 5, else 0.
 * If sector data unavailable (null result): fall back to absolute thresholds.
 */
export function scoreSectorRelativePE(
  result: { readonly zScore: number } | null,
  stockPE: number | null,
): number {
  if (result != null) {
    if (result.zScore < -1) return 10;
    if (result.zScore <= 0) return 5;
    return 0;
  }
  // Fallback to absolute thresholds
  if (stockPE == null || stockPE <= 0) return 0;
  if (stockPE < 15) return 10;
  if (stockPE < 25) return 5;
  return 0;
}

/**
 * V2 Valuation Score (0-30): FCF Yield + Sector-Relative P/E + P/B.
 * Replaces P/FCF ratio with FCF Yield and absolute P/E with sector-relative z-score.
 */
export function computeValuationScoreV2(
  metrics: readonly FMPKeyMetrics[],
  sectorPEs: readonly number[],
): number {
  if (metrics.length === 0) return 0;

  const latest = metrics[0];
  let score = 0;

  // FCF Yield (replaces P/FCF)
  const fcfYield = computeFCFYield(latest.freeCashflow ?? null, latest.enterpriseValue ?? null);
  score += scoreFCFYield(fcfYield);

  // Sector-relative P/E (replaces absolute P/E)
  const sectorResult = latest.peRatio != null && latest.peRatio > 0
    ? computeSectorRelativePE(latest.peRatio, sectorPEs)
    : null;
  score += scoreSectorRelativePE(sectorResult, latest.peRatio);

  // P/B ratio (unchanged from v1)
  if (latest.priceToBookRatio !== null) {
    if (latest.priceToBookRatio > 0 && latest.priceToBookRatio < 3) score += 10;
    else if (latest.priceToBookRatio > 0 && latest.priceToBookRatio < 5) score += 5;
  }

  return Math.min(score, 30);
}

// ── Combined Fundamental Score ──────────────────────────────────────

export function computeFundamentalScore(
  income: readonly FMPIncomeStatement[],
  metrics: readonly FMPKeyMetrics[],
  config?: Config,
  sectorPEs?: readonly number[],
): FundamentalScore {
  const quality = computeQualityScore(income, metrics);
  const growth = computeGrowthScore(income);

  const useV2 = config != null && isFeatureEnabled(config, 'v2_fundamental_scoring') && sectorPEs != null;
  const valuation = useV2
    ? computeValuationScoreV2(metrics, sectorPEs!)
    : computeValuationScore(metrics);

  // Compute v2 detail fields for transparency
  const latest = metrics.length > 0 ? metrics[0] : null;
  const fcfYield = useV2 && latest
    ? computeFCFYield(latest.freeCashflow ?? null, latest.enterpriseValue ?? null)
    : undefined;
  const sectorRelativePE = useV2 && latest && latest.peRatio != null && latest.peRatio > 0
    ? computeSectorRelativePE(latest.peRatio, sectorPEs!)
    : undefined;

  return {
    total: quality + growth + valuation,
    quality,
    growth,
    valuation,
    ...(fcfYield !== undefined ? { fcfYield } : {}),
    ...(sectorRelativePE !== undefined ? { sectorRelativePE } : {}),
  };
}

// ── Red Flag Detection ──────────────────────────────────────────────

export function detectRedFlags(
  income: readonly FMPIncomeStatement[],
  metrics: readonly FMPKeyMetrics[],
): readonly RedFlag[] {
  if (income.length < 2 || metrics.length < 2) return [];

  const flags: RedFlag[] = [];
  const [current, prior] = [income[0], income[1]];
  const [currentMetrics, priorMetrics] = [metrics[0], metrics[1]];

  // Negative FCF (critical)
  if (currentMetrics.freeCashFlowPerShare !== null && currentMetrics.freeCashFlowPerShare < 0) {
    flags.push({
      type: 'negative_fcf',
      description: 'Negative free cash flow',
      severity: 'critical',
    });
  }

  // Rising debt >20% YoY (warning)
  if (
    currentMetrics.debtToEquity !== null &&
    priorMetrics.debtToEquity !== null &&
    currentMetrics.debtToEquity > priorMetrics.debtToEquity * 1.2
  ) {
    flags.push({
      type: 'rising_debt',
      description: 'Debt/Equity increased >20% YoY',
      severity: 'warning',
    });
  }

  // Margin erosion >15% (warning)
  if (current.operatingIncomeRatio < prior.operatingIncomeRatio * 0.85) {
    flags.push({
      type: 'margin_erosion',
      description: 'Operating margin declined >15%',
      severity: 'warning',
    });
  }

  return flags;
}

// ── Earnings Date Check ─────────────────────────────────────────────

export function checkEarningsDate(
  earningsDate: string | null,
  referenceDate: Date = new Date(),
): boolean {
  if (earningsDate === null) return false;

  const earnings = new Date(earningsDate);
  const diffMs = earnings.getTime() - referenceDate.getTime();
  const diffDays = diffMs / (1000 * 60 * 60 * 24);

  return diffDays >= 0 && diffDays <= 14;
}

// ── Orchestrator ────────────────────────────────────────────────────

async function fetchWithFallback<T>(
  primary: () => Promise<T>,
  fallback: () => Promise<T>,
): Promise<T> {
  try {
    return await primary();
  } catch {
    return fallback();
  }
}

export async function analyzeFundamental(
  ticker: string,
  config: Config,
  sectorPEs?: readonly number[],
): Promise<FundamentalResult> {
  // Yahoo Finance as primary (no rate limits), FMP as fallback
  const [income, metrics, earningsDate] = await Promise.all([
    fetchWithFallback(
      () => fetchIncomeStatementYahoo(ticker, config),
      () => fetchIncomeStatement(ticker, config),
    ),
    fetchWithFallback(
      () => fetchKeyMetricsYahoo(ticker, config),
      () => fetchKeyMetrics(ticker, config),
    ),
    fetchWithFallback(
      () => fetchEarningsCalendarYahoo(ticker, config),
      () => fetchEarningsCalendar(ticker, config),
    ),
  ]);

  const score = computeFundamentalScore(income, metrics, config, sectorPEs);
  const redFlags = detectRedFlags(income, metrics);

  const result: FundamentalResult = {
    ticker,
    score,
    redFlags,
    nextEarningsDate: earningsDate,
  };

  return Object.freeze(result);
}
