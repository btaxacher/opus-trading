import type { TechnicalResult, FundamentalResult, RedFlag } from '../analysis/types.js';
import type { SentimentResult } from '../analysis/sentiment.js';
import type { InsiderActivity } from '../analysis/insider.js';

// ── Scoring Decision ────────────────────────────────────────────────

export type ScoringDecision = 'go' | 'hold' | 'exit-review';

// ── Scoring Weights (mirrors Config.scoringWeights shape) ───────────

export interface ScoringWeights {
  readonly fundamental: number;
  readonly technical: number;
  readonly sentiment: number;
  readonly regime: number;
}

// ── Composite Score ─────────────────────────────────────────────────

export interface CompositeScoreComponents {
  readonly technical: number;
  readonly fundamental: number;
  readonly sentiment: number;
  readonly regime: number;
}

export interface CompositeScore {
  readonly total: number;
  readonly components: CompositeScoreComponents;
  readonly weights: ScoringWeights;
  readonly decision: ScoringDecision;
  readonly insiderBonus?: number;
}

// ── Scorecard ───────────────────────────────────────────────────────

export interface Scorecard {
  readonly ticker: string;
  readonly sector: string;
  readonly compositeScore: CompositeScore;
  readonly technical: TechnicalResult;
  readonly fundamental: FundamentalResult | null;
  readonly sentiment: SentimentResult | null;
  readonly regimeScore: number;
  readonly entryPrice: number;
  readonly stopLoss: number;
  readonly targetPrice: number;
  readonly riskRewardRatio: number;
  readonly recommendedShares: number;
  readonly positionValue: number;
  readonly riskAmount: number;
  readonly entryVetoed: boolean;
  readonly redFlags: readonly RedFlag[];
  readonly nextEarningsDate: string | null;
  readonly insiderActivity?: InsiderActivity | null;
}

// ── Ranked Idea ─────────────────────────────────────────────────────

export interface RankedIdea {
  readonly rank: number;
  readonly scorecard: Scorecard;
  readonly reasoning: string;
}
