import { z } from 'zod';

export const PositionSchema = z.object({
  ticker: z.string(),
  shares: z.number().positive(),
  avgCost: z.number().positive(),
  sector: z.string(),
  entryDate: z.string().datetime(),
});

export const PortfolioStateSchema = z.object({
  cash: z.number().nonnegative(),
  positions: z.array(PositionSchema),
  lastUpdated: z.string().datetime(),
});

export const NAVSnapshotSchema = z.object({
  date: z.string(),
  nav: z.number(),
  cash: z.number(),
  invested: z.number(),
  fxRate: z.number().optional(),
});

export type Position = z.infer<typeof PositionSchema>;
export type PortfolioState = z.infer<typeof PortfolioStateSchema>;
export type NAVSnapshot = z.infer<typeof NAVSnapshotSchema>;

// ── v2 Risk Types ─────────────────────────────────────────────────────

export const TrailingStopEntrySchema = z.object({
  ticker: z.string(),
  highestHigh: z.number(),
  atr: z.number(),
  stopLevel: z.number(),
  entryDate: z.string(),
  lastUpdated: z.string(),
});

export const TrailingStopStateSchema = z.object({
  stops: z.array(TrailingStopEntrySchema),
  lastUpdated: z.string(),
});

export type TrailingStopEntry = z.infer<typeof TrailingStopEntrySchema>;
export type TrailingStopState = z.infer<typeof TrailingStopStateSchema>;

export interface ConsecutiveLossResult {
  readonly consecutiveLosses: number;
  readonly riskPctOverride: number;
  readonly entryPaused: boolean;
  readonly pauseExpiresAt: string | null;
}
