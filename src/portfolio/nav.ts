import type { PortfolioState } from './types.js';
import { convertUSDtoEUR } from '../data/fx.js';

export type PriceMap = Record<string, number>;

export interface NAVPositionDetail {
  readonly ticker: string;
  readonly shares: number;
  readonly currentPrice: number;
  readonly marketValue: number;
  readonly pnl: number;
  readonly pnlPct: number;
}

export interface NAVResult {
  readonly nav: number;
  readonly cash: number;
  readonly invested: number;
  readonly positions: readonly NAVPositionDetail[];
  readonly priceTimestamp: Date;
  readonly fxRate?: number;
  readonly warnings: readonly string[];
}

export function calculateNAV(
  state: Readonly<PortfolioState>,
  prices: Readonly<PriceMap>,
  priceTimestamp: Date,
  fxRate?: number,
): NAVResult {
  const shouldConvert = fxRate !== undefined && fxRate > 0;
  const warnings: string[] = [];

  const positions: NAVPositionDetail[] = [];
  for (const pos of state.positions) {
    const currentPrice = prices[pos.ticker];
    if (currentPrice === undefined) {
      warnings.push(`No price available for ${pos.ticker} — position skipped in NAV calculation`);
      continue;
    }
    const rawMarketValue = pos.shares * currentPrice;
    const marketValue = shouldConvert
      ? convertUSDtoEUR(rawMarketValue, fxRate)
      : rawMarketValue;
    const displayPrice = shouldConvert
      ? convertUSDtoEUR(currentPrice, fxRate)
      : currentPrice;
    const costBasis = pos.shares * pos.avgCost;
    positions.push({
      ticker: pos.ticker,
      shares: pos.shares,
      currentPrice: displayPrice,
      marketValue,
      pnl: marketValue - costBasis,
      pnlPct: ((marketValue - costBasis) / costBasis) * 100,
    });
  }

  const invested = positions.reduce((sum, p) => sum + p.marketValue, 0);

  return {
    nav: state.cash + invested,
    cash: state.cash,
    invested,
    positions,
    priceTimestamp,
    warnings,
    ...(shouldConvert ? { fxRate } : {}),
  };
}
