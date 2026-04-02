import { fetchQuote } from './yahoo.js';
import type { Config } from '../config/schema.js';

export interface FXRate {
  readonly rate: number;
  readonly timestamp: Date;
}

const FX_RATE_MIN = 0.70;
const FX_RATE_MAX = 1.80;

export async function fetchEURUSD(config: Config): Promise<FXRate> {
  const quote = await fetchQuote('EURUSD=X', config);
  const rate = quote.regularMarketPrice;
  if (rate < FX_RATE_MIN || rate > FX_RATE_MAX) {
    throw new Error(
      `EURUSD rate ${rate} outside sanity bounds [${FX_RATE_MIN}, ${FX_RATE_MAX}]. Refusing to use potentially corrupt FX data.`,
    );
  }
  return {
    rate,
    timestamp: quote.regularMarketTime,
  };
}

export function convertUSDtoEUR(usdAmount: number, eurusdRate: number): number {
  if (eurusdRate <= 0) {
    throw new Error(`Invalid EURUSD rate: ${eurusdRate}. Rate must be positive.`);
  }
  if (usdAmount === 0) {
    return 0;
  }
  return usdAmount / eurusdRate;
}
