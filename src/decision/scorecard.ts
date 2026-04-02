import type { TechnicalResult, FundamentalResult } from '../analysis/types.js';
import type { SentimentResult } from '../analysis/sentiment.js';
import type { InsiderActivity } from '../analysis/insider.js';
import { checkEarningsDate } from '../analysis/fundamental.js';
import type { RegimeState } from '../analysis/regime.js';
import type { Config } from '../config/schema.js';
import type { Scorecard, RankedIdea, ScoringDecision } from './types.js';
import { convertUSDtoEUR } from '../data/fx.js';
import {
  regimeToScore,
  normalizeSentiment,
  computeCompositeScore,
  computePositionSize,
} from './scoring.js';

// ── Scorecard Builder ───────────────────────────────────────────────

/**
 * Build a complete scorecard from all analysis modules.
 *
 * Assembles composite score, position sizing, and trade parameters
 * into a single actionable recommendation.
 *
 * @param ticker - Stock ticker symbol
 * @param sector - Stock sector classification
 * @param technical - Technical analysis result
 * @param fundamental - Fundamental analysis result (null if unavailable)
 * @param sentiment - Sentiment analysis result (null if unavailable)
 * @param regimeState - Current market regime state
 * @param nav - Current portfolio NAV in EUR
 * @param config - Application config with scoring weights and risk limits
 * @param insiderActivity - Optional insider trading activity
 * @param fxRate - EURUSD exchange rate for converting USD prices to EUR
 * @param previousDecision - Previous scoring decision for GO-threshold hysteresis
 * @param maxSpend - Max EUR available for new position (cash minus reserve)
 */
export function buildScorecard(
  ticker: string,
  sector: string,
  technical: TechnicalResult,
  fundamental: FundamentalResult | null,
  sentiment: SentimentResult | null,
  regimeState: RegimeState,
  nav: number,
  config: Config,
  insiderActivity?: InsiderActivity | null,
  fxRate?: number,
  previousDecision?: ScoringDecision | null,
  maxSpend?: number,
): Scorecard {
  // Extract sub-scores, defaulting to 0 for missing modules
  const technicalScore = technical.score.total;
  const fundamentalScore = fundamental !== null ? fundamental.score.total : 0;
  const sentimentNormalized = sentiment !== null
    ? normalizeSentiment(sentiment.score)
    : 0;
  const regScore = regimeToScore(regimeState.currentRegime);

  // Compute composite (with hysteresis if previousDecision provided)
  const compositeScore = computeCompositeScore(
    technicalScore,
    fundamentalScore,
    sentimentNormalized,
    regScore,
    config.scoringWeights,
    regimeState.currentRegime,
    insiderActivity?.score ?? null,
    previousDecision ?? null,
  );

  // Position sizing — convert USD prices to EUR if FX rate provided
  const shouldConvert = fxRate !== undefined && fxRate > 0;
  const entryPrice = shouldConvert
    ? convertUSDtoEUR(technical.bestEntry, fxRate)
    : technical.bestEntry;
  const stopLoss = shouldConvert
    ? convertUSDtoEUR(technical.bestStopLoss, fxRate)
    : technical.bestStopLoss;
  const targetPrice = shouldConvert
    ? convertUSDtoEUR(technical.bestTarget, fxRate)
    : technical.bestTarget;
  const recommendedShares = computePositionSize(
    nav,
    config.riskLimits.maxRiskPerTradePct,
    entryPrice,
    stopLoss,
    config.riskLimits.maxPositionPct,
    maxSpend,
  );
  const riskPerShare = Math.abs(entryPrice - stopLoss);
  const positionValue = recommendedShares * entryPrice;
  const riskAmount = recommendedShares * riskPerShare;

  return {
    ticker,
    sector,
    compositeScore,
    technical,
    fundamental,
    sentiment,
    regimeScore: regScore,
    entryPrice,
    stopLoss,
    targetPrice,
    riskRewardRatio: technical.bestRiskRewardRatio,
    recommendedShares,
    positionValue,
    riskAmount,
    entryVetoed:
      (sentiment !== null && sentiment.entryVetoed) ||
      (fundamental !== null && checkEarningsDate(fundamental.nextEarningsDate)),
    redFlags: fundamental !== null ? [...fundamental.redFlags] : [],
    nextEarningsDate: fundamental !== null ? fundamental.nextEarningsDate : null,
    insiderActivity: insiderActivity,
  };
}

// ── Ranking ─────────────────────────────────────────────────────────

/**
 * Identify the highest-weighted contributing factor for reasoning text.
 */
function identifyTopFactor(scorecard: Scorecard): string {
  const { components, weights } = scorecard.compositeScore;

  const contributions = [
    { name: 'technical', weighted: components.technical * weights.technical, raw: components.technical },
    { name: 'fundamental', weighted: components.fundamental * weights.fundamental, raw: components.fundamental },
    { name: 'sentiment', weighted: components.sentiment * weights.sentiment, raw: components.sentiment },
    { name: 'regime', weighted: components.regime * weights.regime, raw: components.regime },
  ];

  contributions.sort((a, b) => b.weighted - a.weighted);
  const top = contributions[0];

  return `Strong ${top.name} setup (${Math.round(top.raw)}/100) drives recommendation`;
}

/**
 * Sort scorecards by composite score descending, assign ranks 1..N,
 * and generate per-idea reasoning text.
 *
 * Vetoed scorecards are still ranked but reasoning mentions the veto.
 */
export function rankScorecards(
  scorecards: readonly Scorecard[],
): readonly RankedIdea[] {
  if (scorecards.length === 0) return [];

  const sorted = [...scorecards].sort(
    (a, b) => b.compositeScore.total - a.compositeScore.total,
  );

  return sorted.map((scorecard, index) => {
    const basedReasoning = identifyTopFactor(scorecard);
    const reasoning = scorecard.entryVetoed
      ? `VETOED: material event detected. ${basedReasoning}`
      : basedReasoning;

    return {
      rank: index + 1,
      scorecard,
      reasoning,
    };
  });
}
