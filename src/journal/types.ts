import { z } from 'zod';

// ── Journal Entry Schema ────────────────────────────────────────────

export const JournalEntrySchema = z.object({
  id: z.string().uuid(),
  ticker: z.string().min(1),
  sector: z.string(),
  side: z.enum(['LONG', 'SHORT']),
  shares: z.number().positive().int(),
  openDate: z.string().datetime(),
  closeDate: z.string().datetime().nullable(),
  entryPrice: z.number().positive(),
  exitPrice: z.number().positive().nullable(),
  stopLoss: z.number().positive().nullable(),
  targetPrice: z.number().positive().nullable(),

  // Scores (nullable for graceful degradation when no scorecard)
  compositeScore: z.number().nullable(),
  technicalScore: z.number().nullable(),
  fundamentalScore: z.number().nullable(),
  sentimentScore: z.number().nullable(),
  regimeScore: z.number().nullable(),

  // Trade context
  regime: z.string().nullable(),
  setupType: z.string(),
  thesis: z.string().nullable(),
  expectedHoldingDays: z.number().int().nullable(),
  actualHoldingDays: z.number().int().nullable(),

  // Performance
  pnl: z.number().nullable(),
  pnlPct: z.number().nullable(),
  rMultiple: z.number().nullable(),
  slippage: z.number().nullable(),

  // Status
  status: z.enum(['open', 'closed', 'partial-close']),
});

export type JournalEntry = z.infer<typeof JournalEntrySchema>;
