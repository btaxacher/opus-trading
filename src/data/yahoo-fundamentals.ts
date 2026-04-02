import YahooFinance from 'yahoo-finance2';
import { getCached, TTL } from './cache.js';
import type { Config } from '../config/schema.js';
import type { FMPIncomeStatement, FMPKeyMetrics } from './fmp.js';

// ── Yahoo Finance Fundamentals Adapter ──────────────────────────────
// Uses yahoo-finance2 (already installed, no rate limits) as primary
// source for fundamental data, replacing FMP which has 250 req/day limit.

function getErrorMessage(error: unknown): string {
  if (error instanceof Error) {
    return error.message;
  }
  return 'Unknown error';
}

// ── Income Statement via fundamentalsTimeSeries ─────────────────────

export async function fetchIncomeStatementYahoo(
  ticker: string,
  config: Config,
): Promise<readonly FMPIncomeStatement[]> {
  const cacheDir = config.paths.cache;
  const cacheKey = `yahoo-income-${ticker}`;

  return getCached(cacheDir, cacheKey, TTL.FUNDAMENTALS, async () => {
    try {
      const yf = new YahooFinance();
      const threeYearsAgo = new Date();
      threeYearsAgo.setFullYear(threeYearsAgo.getFullYear() - 3);

      const data = await yf.fundamentalsTimeSeries(ticker, {
        period1: threeYearsAgo.toISOString().slice(0, 10),
        type: 'annual',
        module: 'financials',
      });

      if (data.length === 0) {
        return [];
      }

      // Sort newest first (like FMP)
      const sorted = [...data].sort(
        (a, b) => new Date(b.date).getTime() - new Date(a.date).getTime(),
      );

      return sorted.map((d) => {
        const revenue = (d as Record<string, unknown>).totalRevenue as number ?? 0;
        const costOfRevenue = (d as Record<string, unknown>).costOfRevenue as number ?? 0;
        const grossProfit = (d as Record<string, unknown>).grossProfit as number ?? 0;
        const operatingIncome = (d as Record<string, unknown>).operatingIncome as number ?? 0;
        const netIncome = (d as Record<string, unknown>).netIncome as number ?? 0;
        const ebitda = (d as Record<string, unknown>).EBITDA as number ?? 0;
        const eps = (d as Record<string, unknown>).basicEPS as number ?? 0;
        const epsDiluted = (d as Record<string, unknown>).dilutedEPS as number ?? 0;
        const operatingExpenses = (d as Record<string, unknown>).operatingExpense as number ?? 0;

        return {
          date: new Date(d.date).toISOString().slice(0, 10),
          symbol: ticker,
          reportedCurrency: 'USD',
          revenue,
          costOfRevenue,
          grossProfit,
          grossProfitRatio: revenue > 0 ? grossProfit / revenue : 0,
          operatingExpenses,
          operatingIncome,
          operatingIncomeRatio: revenue > 0 ? operatingIncome / revenue : 0,
          netIncome,
          netIncomeRatio: revenue > 0 ? netIncome / revenue : 0,
          ebitda,
          eps,
          epsDiluted,
        };
      });
    } catch (error: unknown) {
      throw new Error(
        `Failed to fetch Yahoo income statement for ${ticker}: ${getErrorMessage(error)}`,
      );
    }
  });
}

// ── Key Metrics via quoteSummary ────────────────────────────────────

export async function fetchKeyMetricsYahoo(
  ticker: string,
  config: Config,
): Promise<readonly FMPKeyMetrics[]> {
  const cacheDir = config.paths.cache;
  const cacheKey = `yahoo-metrics-${ticker}`;

  return getCached(cacheDir, cacheKey, TTL.FUNDAMENTALS, async () => {
    try {
      const yf = new YahooFinance();
      const data = await yf.quoteSummary(ticker, {
        modules: ['financialData', 'defaultKeyStatistics'],
      });

      const fin = data.financialData;
      const stats = data.defaultKeyStatistics;

      if (!fin && !stats) {
        return [];
      }

      const today = new Date().toISOString().slice(0, 10);

      const toNum = (val: unknown): number | null =>
        typeof val === 'number' && !isNaN(val) ? val : null;

      const metrics: FMPKeyMetrics = {
        date: today,
        symbol: ticker,
        peRatio: toNum(stats?.trailingPE) ?? toNum(stats?.forwardPE),
        roe: toNum(fin?.returnOnEquity),
        roic: null,
        debtToEquity: toNum(fin?.debtToEquity) !== null ? toNum(fin?.debtToEquity)! / 100 : null,
        freeCashFlowPerShare: null,
        priceToBookRatio: toNum(stats?.priceToBook),
        priceToSalesRatio: toNum(stats?.priceToSalesTrailing12Months),
        priceToFreeCashFlowsRatio: null,
        enterpriseValue: toNum(stats?.enterpriseValue),
        freeCashflow: toNum(fin?.freeCashflow),
      };

      return [metrics];
    } catch (error: unknown) {
      throw new Error(
        `Failed to fetch Yahoo key metrics for ${ticker}: ${getErrorMessage(error)}`,
      );
    }
  });
}

// ── Earnings Calendar via quoteSummary ──────────────────────────────

export async function fetchEarningsCalendarYahoo(
  ticker: string,
  config: Config,
): Promise<string | null> {
  const cacheDir = config.paths.cache;
  const cacheKey = `yahoo-earnings-${ticker}`;

  return getCached(cacheDir, cacheKey, TTL.FUNDAMENTALS, async () => {
    try {
      const yf = new YahooFinance();
      const data = await yf.quoteSummary(ticker, {
        modules: ['calendarEvents'],
      });

      const earnings = data.calendarEvents?.earnings;
      if (!earnings?.earningsDate || earnings.earningsDate.length === 0) {
        return null;
      }

      // Return the first (nearest) earnings date
      return new Date(earnings.earningsDate[0]).toISOString().slice(0, 10);
    } catch (error: unknown) {
      throw new Error(
        `Failed to fetch Yahoo earnings for ${ticker}: ${getErrorMessage(error)}`,
      );
    }
  });
}
