import { z } from 'zod';

// ── Universe Stock Types ──────────────────────────────────────────────

export const UniverseStockSchema = z.object({
  ticker: z.string(),
  name: z.string(),
  sector: z.string(),
  marketCapBln: z.number(),
  avgVolume: z.number(),
  exchange: z.string(),
  yahooTicker: z.string().optional(),
});

export type UniverseStock = z.infer<typeof UniverseStockSchema>;

export const WildcardStockSchema = UniverseStockSchema.extend({
  rationale: z.string(),
});

export type WildcardStock = z.infer<typeof WildcardStockSchema>;

export const UniverseFileSchema = z.object({
  lastUpdated: z.string(),
  stocks: z.array(UniverseStockSchema),
  wildcards: z.array(WildcardStockSchema).max(5),
});

export type UniverseFile = z.infer<typeof UniverseFileSchema>;

export interface FilteredUniverse {
  readonly stocks: readonly UniverseStock[];
  readonly wildcards: readonly WildcardStock[];
  readonly totalCount: number;
}

// ── Technical Analysis Types (contracts for Plan 02-03) ───────────────

export interface MACDValues {
  readonly macdLine: number;
  readonly signalLine: number;
  readonly histogram: number;
}

export interface IndicatorValues {
  readonly sma20: number;
  readonly sma50: number;
  readonly sma200: number;
  readonly rsi: number;
  readonly macd: MACDValues;
  readonly atr: number;
}

export type PatternName =
  | 'pullback-to-sma'
  | 'breakout'
  | 'mean-reversion'
  | 'gap-and-go'
  | 'trending-momentum';

export interface DetectedPattern {
  readonly name: PatternName;
  readonly confidence: number;
  readonly entry: number;
  readonly stopLoss: number;
  readonly target: number;
  readonly riskRewardRatio: number;
}

export interface TechnicalScore {
  readonly total: number;
  readonly trendAlignment: number;
  readonly momentum: number;
  readonly setupQuality: number;
  readonly riskReward: number;
}

export interface TechnicalResult {
  readonly ticker: string;
  readonly indicators: IndicatorValues;
  readonly patterns: readonly DetectedPattern[];
  readonly score: TechnicalScore;
  readonly bestEntry: number;
  readonly bestStopLoss: number;
  readonly bestTarget: number;
  readonly bestRiskRewardRatio: number;
}

// ── Pattern Threshold Override Types (Phase 11) ─────────────────────

export interface PullbackToSMAThresholds {
  readonly proximityPct: number;
  readonly rsiMin: number;
  readonly rsiMax: number;
  readonly atrMultiplier: number;
}

export interface BreakoutThresholds {
  readonly lookbackDays: number;
  readonly volumeMultiplier: number;
  readonly rsiMin: number;
  readonly atrMultiplier: number;
}

export interface MeanReversionThresholds {
  readonly rsiMax: number;
  readonly belowSMA200Pct: number;
  readonly atrMultiplier: number;
}

export interface GapAndGoThresholds {
  readonly gapPct: number;
  readonly volumeMultiplier: number;
  readonly atrMultiplier: number;
}

export interface TrendingMomentumThresholds {
  readonly rsiMin: number;
  readonly rsiMax: number;
  readonly maxDistAboveSMA50Pct: number;
  readonly atrMultiplier: number;
}

export interface PatternThresholdOverrides {
  readonly 'pullback-to-sma'?: Partial<PullbackToSMAThresholds>;
  readonly 'breakout'?: Partial<BreakoutThresholds>;
  readonly 'mean-reversion'?: Partial<MeanReversionThresholds>;
  readonly 'gap-and-go'?: Partial<GapAndGoThresholds>;
  readonly 'trending-momentum'?: Partial<TrendingMomentumThresholds>;
}

// ── Fundamental Analysis Types (Phase 3 Plan 01) ────────────────────

export interface FundamentalScore {
  readonly total: number;
  readonly quality: number;
  readonly growth: number;
  readonly valuation: number;
  readonly fcfYield?: number | null;
  readonly sectorRelativePE?: { readonly zScore: number; readonly sectorMedian: number } | null;
}

export interface RedFlag {
  readonly type: 'negative_fcf' | 'rising_debt' | 'margin_erosion';
  readonly description: string;
  readonly severity: 'warning' | 'critical';
}

export interface FundamentalResult {
  readonly ticker: string;
  readonly score: FundamentalScore;
  readonly redFlags: readonly RedFlag[];
  readonly nextEarningsDate: string | null;
}

// ── Regime Analysis Types (stub for Plan 02) ────────────────────────

export interface RegimeResult {
  readonly ticker: string;
  readonly score: number;
}

// ── Sentiment Analysis Types (stub for Plan 03) ─────────────────────

export interface SentimentResult {
  readonly ticker: string;
  readonly score: number;
}
