import { z } from 'zod';

export const OHLCVSchema = z.object({
  date: z.coerce.date(),
  open: z.number(),
  high: z.number(),
  low: z.number(),
  close: z.number(),
  volume: z.number(),
});

export const ChartResultSchema = z.object({
  quotes: z.array(OHLCVSchema),
  meta: z.object({
    currency: z.string(),
    symbol: z.string(),
  }),
});

export const QuoteSchema = z.object({
  regularMarketPrice: z.number(),
  regularMarketTime: z.coerce.date(),
  symbol: z.string(),
});

export const RefreshQuoteSchema = z.object({
  regularMarketPrice: z.number(),
  symbol: z.string(),
  marketCap: z.number(),
  averageDailyVolume3Month: z.number(),
});

export type OHLCV = z.infer<typeof OHLCVSchema>;
export type ChartResult = z.infer<typeof ChartResultSchema>;
export type Quote = z.infer<typeof QuoteSchema>;
export type RefreshQuote = z.infer<typeof RefreshQuoteSchema>;
