import { z } from 'zod';

export const ConfigSchema = z.object({
  riskFreeRate: z.number().default(0.035),
  riskLimits: z
    .object({
      maxPositionPct: z.number().default(10),
      maxSectorPct: z.number().default(30),
      maxRiskPerTradePct: z.number().default(2),
      maxGrossExposurePct: z.number().default(90),
      drawdownCircuitBreakerPct: z.number().default(10),
      monthlyLossLimitPct: z.number().default(5),
      minCashReservePct: z.number().default(10),
    })
    .default({}),
  scoringWeights: z
    .object({
      fundamental: z.number().default(0.3),
      technical: z.number().default(0.35),
      sentiment: z.number().default(0.1),
      regime: z.number().default(0.25),
    })
    .default({}),
  api: z
    .object({
      fmpApiKey: z.string().optional(),
      finnhubApiKey: z.string().optional(),
      fredApiKey: z.string().optional(),
      cacheTtl: z
        .object({
          pricesMs: z.number().default(15 * 60 * 1000),
          fundamentalsMs: z.number().default(24 * 60 * 60 * 1000),
          newsMs: z.number().default(60 * 60 * 1000),
          macroMs: z.number().default(4 * 60 * 60 * 1000),
        })
        .default({}),
    })
    .default({}),
  paths: z
    .object({
      portfolio: z.string().default('state/portfolio.json'),
      navHistory: z.string().default('state/nav-history.json'),
      pendingOrders: z.string().default('state/pending-orders.json'),
      tradeHistory: z.string().default('state/trade-history.json'),
      cache: z.string().default('data/cache'),
      journal: z.string().default('journal'),
      trailingStops: z.string().default('state/trailing-stops.json'),
    })
    .default({}),
  alerting: z
    .object({
      discord: z
        .object({
          webhookUrl: z.string().url().optional(),
          enabled: z.boolean().default(false),
        })
        .default({}),
      telegram: z
        .object({
          botToken: z.string().optional(),
          chatId: z.string().optional(),
          enabled: z.boolean().default(false),
        })
        .default({}),
      deduplicationWindowMs: z.number().default(30 * 60 * 1000),
      fallbackPath: z.string().default('state/URGENT-ALERTS.md'),
    })
    .default({}),
  featureFlags: z.record(z.string(), z.boolean()).default({}),
});

export type Config = z.infer<typeof ConfigSchema>;
