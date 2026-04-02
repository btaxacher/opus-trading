import { z } from 'zod';
import { getCached, TTL } from './cache.js';
import type { Config } from '../config/schema.js';

// ── Zod Schemas ─────────────────────────────────────────────────────

export const FMPIncomeStatementSchema = z.object({
  date: z.string(),
  symbol: z.string(),
  reportedCurrency: z.string(),
  revenue: z.number(),
  costOfRevenue: z.number(),
  grossProfit: z.number(),
  operatingExpenses: z.number(),
  operatingIncome: z.number(),
  netIncome: z.number(),
  ebitda: z.number(),
  eps: z.number(),
  epsDiluted: z.number(),
});

// Derived fields computed after fetch
export interface FMPIncomeStatement extends z.infer<typeof FMPIncomeStatementSchema> {
  readonly grossProfitRatio: number;
  readonly operatingIncomeRatio: number;
  readonly netIncomeRatio: number;
}

export const FMPKeyMetricsSchema = z.object({
  symbol: z.string(),
  date: z.string(),
  peRatio: z.number().nullable().optional(),
  priceToEarningsRatio: z.number().nullable().optional(),
  returnOnEquity: z.number().nullable().optional(),
  returnOnInvestedCapital: z.number().nullable().optional(),
  debtToEquityRatio: z.number().nullable().optional(),
  freeCashFlowPerShare: z.number().nullable().optional(),
  priceToBookRatio: z.number().nullable().optional(),
  priceToSalesRatio: z.number().nullable().optional(),
  priceToFreeCashFlowRatio: z.number().nullable().optional(),
});

// Normalized interface matching what the analysis code expects
export interface FMPKeyMetrics {
  readonly date: string;
  readonly symbol: string;
  readonly peRatio: number | null;
  readonly roe: number | null;
  readonly roic: number | null;
  readonly debtToEquity: number | null;
  readonly freeCashFlowPerShare: number | null;
  readonly priceToBookRatio: number | null;
  readonly priceToSalesRatio: number | null;
  readonly priceToFreeCashFlowsRatio: number | null;
  readonly enterpriseValue?: number | null;
  readonly freeCashflow?: number | null;
}

export const FMPEarningsCalendarSchema = z.object({
  date: z.string(),
  symbol: z.string(),
  epsActual: z.number().nullable().optional(),
  epsEstimated: z.number().nullable().optional(),
  revenueActual: z.number().nullable().optional(),
  revenueEstimated: z.number().nullable().optional(),
});

export type FMPEarningsCalendar = z.infer<typeof FMPEarningsCalendarSchema>;

// ── Helpers ─────────────────────────────────────────────────────────

const FMP_BASE_URL = 'https://financialmodelingprep.com/stable';

function requireApiKey(config: Config): string {
  const key = config.api.fmpApiKey;
  if (!key) {
    throw new Error('FMP_API_KEY not configured');
  }
  return key;
}

function enrichIncomeStatement(raw: z.infer<typeof FMPIncomeStatementSchema>): FMPIncomeStatement {
  return {
    ...raw,
    grossProfitRatio: raw.revenue > 0 ? raw.grossProfit / raw.revenue : 0,
    operatingIncomeRatio: raw.revenue > 0 ? raw.operatingIncome / raw.revenue : 0,
    netIncomeRatio: raw.revenue > 0 ? raw.netIncome / raw.revenue : 0,
  };
}

function normalizeKeyMetrics(raw: z.infer<typeof FMPKeyMetricsSchema>): FMPKeyMetrics {
  return {
    date: raw.date,
    symbol: raw.symbol,
    peRatio: raw.peRatio ?? raw.priceToEarningsRatio ?? null,
    roe: raw.returnOnEquity ?? null,
    roic: raw.returnOnInvestedCapital ?? null,
    debtToEquity: raw.debtToEquityRatio ?? null,
    freeCashFlowPerShare: raw.freeCashFlowPerShare ?? null,
    priceToBookRatio: raw.priceToBookRatio ?? null,
    priceToSalesRatio: raw.priceToSalesRatio ?? null,
    priceToFreeCashFlowsRatio: raw.priceToFreeCashFlowRatio ?? null,
  };
}

// ── Fetch Functions ─────────────────────────────────────────────────

export async function fetchIncomeStatement(
  ticker: string,
  config: Config,
): Promise<readonly FMPIncomeStatement[]> {
  const cacheDir = config.paths.cache;
  const cacheKey = `fmp-income-${ticker}`;

  return getCached(cacheDir, cacheKey, TTL.FUNDAMENTALS, async () => {
    const apiKey = requireApiKey(config);
    const url = `${FMP_BASE_URL}/income-statement?symbol=${ticker}&limit=5&apikey=${apiKey}`;

    const res = await fetch(url);
    if (!res.ok) {
      throw new Error(`FMP API error: ${res.status}`);
    }

    const raw = await res.json();
    const parsed = z.array(FMPIncomeStatementSchema).parse(raw);
    return parsed.map(enrichIncomeStatement);
  });
}

export async function fetchKeyMetrics(
  ticker: string,
  config: Config,
): Promise<readonly FMPKeyMetrics[]> {
  const cacheDir = config.paths.cache;
  const cacheKey = `fmp-metrics-${ticker}`;

  return getCached(cacheDir, cacheKey, TTL.FUNDAMENTALS, async () => {
    const apiKey = requireApiKey(config);
    const url = `${FMP_BASE_URL}/ratios?symbol=${ticker}&limit=5&apikey=${apiKey}`;

    const res = await fetch(url);
    if (!res.ok) {
      throw new Error(`FMP API error: ${res.status}`);
    }

    const raw = await res.json();
    const parsed = z.array(FMPKeyMetricsSchema).parse(raw);
    return parsed.map(normalizeKeyMetrics);
  });
}

export async function fetchEarningsCalendar(
  ticker: string,
  config: Config,
): Promise<string | null> {
  const cacheDir = config.paths.cache;
  const cacheKey = `fmp-earnings-${ticker}`;

  return getCached(cacheDir, cacheKey, TTL.FUNDAMENTALS, async () => {
    const apiKey = requireApiKey(config);
    const today = new Date();
    const from = today.toISOString().slice(0, 10);
    const futureDate = new Date(today);
    futureDate.setMonth(futureDate.getMonth() + 3);
    const to = futureDate.toISOString().slice(0, 10);

    const url = `${FMP_BASE_URL}/earnings-calendar?from=${from}&to=${to}&apikey=${apiKey}`;

    const res = await fetch(url);
    if (!res.ok) {
      throw new Error(`FMP API error: ${res.status}`);
    }

    const raw = await res.json();
    const parsed = z.array(FMPEarningsCalendarSchema).parse(raw);

    // Filter for our specific ticker
    const matches = parsed.filter(
      (e) => e.symbol.toUpperCase() === ticker.toUpperCase(),
    );

    if (matches.length === 0) {
      return null;
    }

    // Return nearest future earnings date
    return matches[0].date;
  });
}

// ── Insider Trading ─────────────────────────────────────────────────

export const FMPInsiderTradeSchema = z.object({
  symbol: z.string(),
  transactionDate: z.string(),
  reportingName: z.string(),
  transactionType: z.string(),
  securitiesTransacted: z.number(),
  price: z.number().default(0),
  securitiesOwned: z.number().default(0),
  acquistionOrDisposition: z.string().default('A'),
  formType: z.string().default('4'),
  securityName: z.string().default('Common Stock'),
});

export type FMPInsiderTrade = z.infer<typeof FMPInsiderTradeSchema>;

export async function fetchInsiderTrades(
  ticker: string,
  config: Config,
): Promise<readonly FMPInsiderTrade[]> {
  const cacheDir = config.paths.cache;
  const cacheKey = `fmp-insider-${ticker}`;

  return getCached(cacheDir, cacheKey, TTL.FUNDAMENTALS, async () => {
    const apiKey = requireApiKey(config);
    const url = `${FMP_BASE_URL}/insider-trading?symbol=${ticker}&limit=50&apikey=${apiKey}`;

    const res = await fetch(url);
    if (!res.ok) {
      throw new Error(`FMP API error: ${res.status}`);
    }

    const raw = await res.json();
    return z.array(FMPInsiderTradeSchema).parse(raw);
  });
}

// ── Screener ────────────────────────────────────────────────────────

export const FMPScreenerResultSchema = z.object({
  symbol: z.string(),
  companyName: z.string(),
  marketCap: z.number(),
  sector: z.string().optional().default('Unknown'),
  industry: z.string().optional().default('Unknown'),
  price: z.number().optional(),
  volume: z.number().optional().default(0),
  exchange: z.string().optional().default(''),
  exchangeShortName: z.string().optional().default(''),
  country: z.string().optional().default(''),
  isActivelyTrading: z.boolean().optional().default(true),
});

export type FMPScreenerResult = z.infer<typeof FMPScreenerResultSchema>;

export interface ScreenerParams {
  readonly marketCapMoreThan?: number;
  readonly volumeMoreThan?: number;
  readonly exchange?: string;
  readonly isActivelyTrading?: boolean;
  readonly limit?: number;
}

export async function fetchScreener(
  config: Config,
  params: ScreenerParams = {},
): Promise<readonly FMPScreenerResult[]> {
  const cacheDir = config.paths.cache;
  const paramHash = [
    params.marketCapMoreThan ?? '',
    params.volumeMoreThan ?? '',
    params.exchange ?? '',
    params.limit ?? 200,
  ].join('-');
  const cacheKey = `fmp-screener-${paramHash}`;

  return getCached(cacheDir, cacheKey, TTL.FUNDAMENTALS, async () => {
    const apiKey = requireApiKey(config);
    const queryParts = [
      `apikey=${apiKey}`,
      `limit=${params.limit ?? 200}`,
      'isActivelyTrading=true',
    ];

    if (params.marketCapMoreThan !== undefined) {
      queryParts.push(`marketCapMoreThan=${params.marketCapMoreThan}`);
    }
    if (params.volumeMoreThan !== undefined) {
      queryParts.push(`volumeMoreThan=${params.volumeMoreThan}`);
    }
    if (params.exchange !== undefined) {
      queryParts.push(`exchange=${params.exchange}`);
    }

    const url = `${FMP_BASE_URL}/company-screener?${queryParts.join('&')}`;

    const res = await fetch(url);
    if (!res.ok) {
      throw new Error(`FMP API error: ${res.status}`);
    }

    const raw = await res.json();
    return z.array(FMPScreenerResultSchema).parse(raw);
  });
}
