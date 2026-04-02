# Phase 4: Decision Engine, Risk Management & Trade Execution - Research

**Researched:** 2026-03-15
**Domain:** Composite scoring, position sizing, risk management, trade recording
**Confidence:** HIGH

## Summary

Phase 4 builds the decision-making and risk management layer on top of the analysis modules completed in Phases 2-3. The primary challenge is integration: combining four independent scores (fundamental, technical, sentiment, regime) into a composite scorecard, enforcing nine distinct risk rules with circuit breakers, and recording trade executions that mutate portfolio state.

This phase is entirely computation and state management -- no new external APIs are needed. All inputs come from existing modules (analyzeFundamental, analyzeTechnical, analyzeSentiment, analyzeRegime) and existing state (portfolio.json, nav-history.json, regime.json). The key architectural decision is keeping pure computation functions separate from I/O orchestrators, following the established pattern in the codebase.

**Primary recommendation:** Structure as three modules (decision.ts, risk.ts, execution.ts) with pure scoring/validation functions unit-testable without I/O, and thin orchestrator functions that wire data fetching to computation.

<phase_requirements>
## Phase Requirements

| ID | Description | Research Support |
|----|-------------|-----------------|
| DECS-01 | Composite Score: Fundamental(0.30) + Technical(0.35) + Sentiment(0.10) + Regime(0.25) | Weights already in ConfigSchema scoringWeights; normalize each sub-score to 0-100 before weighting |
| DECS-02 | Min score 65 for new position, under 40 = exit review | Pure threshold check on composite score output |
| DECS-03 | Full scorecard per idea (all scores, entry, stop, target, size, sector) | Aggregate TechnicalResult + FundamentalResult + SentimentResult + RegimeState into Scorecard type |
| DECS-04 | Rank all ideas, present top recommendations with rationale | Sort scorecards by composite, format top N with per-category reasoning |
| RISK-01 | Max single position 10% NAV | Position value / NAV check; already in config maxPositionPct |
| RISK-02 | Max sector exposure 30% NAV | Sum position values by sector / NAV; already in config maxSectorPct |
| RISK-03 | Max risk per trade 2% NAV per stop-out | Position sizing formula: shares = (NAV * 0.02) / (entry - stopLoss) |
| RISK-04 | Gross exposure limit regime-dependent (40-90%) | Total invested / NAV vs regime.exposureCap from RegimeState |
| RISK-05 | Drawdown circuit breaker >10% from peak -> -50% positions | Compare current NAV to peak NAV from nav-history.json |
| RISK-06 | Monthly loss limit >5% -> trading halt | Compare current NAV to month-start NAV from nav-history.json |
| RISK-07 | Min cash reserve 20% NAV | cash / NAV check; already in config minCashReservePct |
| RISK-08 | Max 3 correlated positions (r > 0.7) | Compute Pearson correlation from cached OHLCV data for held tickers |
| RISK-09 | Daily loss >3% -> 48h pause for new entries | Compare current NAV to previous day NAV, track pause state |
| EXEC-01 | Operator reports trade execution (ticker, side, shares, price, timestamp) | CLI argument parsing via commander, Zod validation |
| EXEC-02 | System updates portfolio state after reported execution | Immutable state update: add/remove position, adjust cash |
| EXEC-03 | System tracks pending orders with expiry | Pending orders state file with expiry dates, cleanup on check |
| EXEC-04 | System detects slippage (execution vs recommended price) | Compare recorded price to scorecard's bestEntry |
</phase_requirements>

## Standard Stack

### Core
| Library | Version | Purpose | Why Standard |
|---------|---------|---------|--------------|
| zod | ^3.24 | Schema validation for trade records, risk state, scorecards | Already used throughout; Zod schemas for all new state types |
| commander | ^14.0 | CLI argument parsing for record-trade command | Already used; extend with new subcommand + arguments |
| write-file-atomic | ^7.0 | Atomic writes for portfolio state updates | Already used; critical for trade execution state consistency |

### Supporting
| Library | Version | Purpose | When to Use |
|---------|---------|---------|-------------|
| (none new) | - | - | All functionality uses existing dependencies |

### Alternatives Considered
| Instead of | Could Use | Tradeoff |
|------------|-----------|----------|
| Manual correlation | simple-statistics npm | Overkill for Pearson on 3-5 stocks; 10 lines of code suffices |
| JSON state files | SQLite | Unnecessary; portfolio has <20 positions, JSON reads are <1ms |

**Installation:**
```bash
# No new packages needed
```

## Architecture Patterns

### Recommended Project Structure
```
src/
  decision/
    scoring.ts        # computeCompositeScore, computePositionSize (pure)
    scorecard.ts       # buildScorecard, rankScorecards (pure)
    types.ts           # Scorecard, CompositeScore, ScoringDecision types
  portfolio/
    risk.ts            # validateRiskLimits, checkCircuitBreakers (pure)
    execution.ts       # recordTrade, updatePortfolioForTrade (pure state transforms)
    pending-orders.ts  # managePendingOrders, cleanExpired (pure)
    types.ts           # Extend with PendingOrder, TradeRecord, RiskState
```

### Pattern 1: Pure Computation + Thin Orchestrator
**What:** Separate pure scoring/validation functions from I/O. All risk checks and score computations are pure functions taking data in, returning results out. Orchestrator functions handle file reads/writes.
**When to use:** Every module in this phase.
**Example:**
```typescript
// Pure function - no I/O, fully testable
export function computeCompositeScore(
  technical: number,
  fundamental: number,
  sentiment: number,
  regimeScore: number,
  weights: ScoringWeights,
): CompositeScore {
  // Normalize sentiment from [-100,100] to [0,100]
  const normalizedSentiment = (sentiment + 100) / 2;

  const weighted =
    fundamental * weights.fundamental +
    technical * weights.technical +
    normalizedSentiment * weights.sentiment +
    regimeScore * weights.regime;

  return {
    total: Math.round(weighted),
    components: { technical, fundamental, sentiment: normalizedSentiment, regime: regimeScore },
    weights,
    decision: weighted >= 65 ? 'go' : weighted < 40 ? 'exit-review' : 'hold',
  };
}
```

### Pattern 2: Risk Check Result Aggregation
**What:** Each risk rule returns a typed result (pass/fail/violation details). The risk-check command aggregates all results into a single report.
**When to use:** For the `risk-check` CLI command.
**Example:**
```typescript
export interface RiskCheckResult {
  readonly rule: string;
  readonly passed: boolean;
  readonly currentValue: number;
  readonly limit: number;
  readonly description: string;
  readonly severity: 'warning' | 'critical' | 'circuit-breaker';
}

export function checkAllRiskLimits(
  portfolio: PortfolioState,
  prices: PriceMap,
  navHistory: NAVSnapshot[],
  regimeState: RegimeState,
  config: Config,
): readonly RiskCheckResult[] {
  return [
    checkMaxPosition(portfolio, prices, config),
    checkSectorExposure(portfolio, prices, config),
    checkCashReserve(portfolio, prices, config),
    checkGrossExposure(portfolio, prices, regimeState),
    checkDrawdownBreaker(portfolio, prices, navHistory, config),
    checkMonthlyLoss(portfolio, prices, navHistory, config),
    checkDailyLoss(portfolio, prices, navHistory, config),
    checkCorrelatedPositions(portfolio, config),
  ].flat();
}
```

### Pattern 3: Immutable Portfolio State Transforms
**What:** Trade execution produces a new PortfolioState, never mutating the existing one. This follows the established readPortfolio/writePortfolio pattern.
**When to use:** record-trade command.
**Example:**
```typescript
export function applyBuyTrade(
  state: Readonly<PortfolioState>,
  trade: TradeRecord,
): PortfolioState {
  const existingIdx = state.positions.findIndex(p => p.ticker === trade.ticker);
  const cost = trade.shares * trade.price;

  if (state.cash < cost) {
    throw new Error(`Insufficient cash: ${state.cash} < ${cost}`);
  }

  const updatedPositions = existingIdx >= 0
    ? state.positions.map((p, i) => i === existingIdx
        ? {
            ...p,
            shares: p.shares + trade.shares,
            avgCost: ((p.shares * p.avgCost) + cost) / (p.shares + trade.shares),
          }
        : p)
    : [...state.positions, {
        ticker: trade.ticker,
        shares: trade.shares,
        avgCost: trade.price,
        sector: trade.sector,
        entryDate: trade.timestamp,
      }];

  return {
    cash: state.cash - cost,
    positions: updatedPositions,
    lastUpdated: new Date().toISOString(),
  };
}
```

### Anti-Patterns to Avoid
- **Mutating portfolio state in place:** Always create new state objects; the existing `readPortfolio` returns `Object.freeze()`.
- **Mixing risk checks with trade execution:** Risk checks should be advisory/reporting; the operator decides. Never auto-reject a trade record (the trade already happened at Scalable Capital).
- **Hardcoding risk limits:** All limits come from ConfigSchema.riskLimits; never use magic numbers.

## Don't Hand-Roll

| Problem | Don't Build | Use Instead | Why |
|---------|-------------|-------------|-----|
| Atomic file writes | Manual write-then-rename | write-file-atomic (already used) | Windows has unique rename semantics |
| Schema validation | Manual if/else chains | Zod schemas (already used) | Consistent with codebase, handles edge cases |
| CLI parsing | Manual process.argv parsing | commander (already used) | Handles help text, argument validation |

**Key insight:** This phase is pure business logic. No new external dependencies are needed. The complexity is in getting the math right and handling edge cases in risk rules.

## Common Pitfalls

### Pitfall 1: Sentiment Score Range Mismatch
**What goes wrong:** Sentiment score is [-100, +100] while other scores are [0, 100]. Forgetting to normalize before weighting produces incorrect composite scores.
**Why it happens:** The SentimentResult.score range differs from FundamentalScore.total and TechnicalScore.total.
**How to avoid:** Normalize sentiment to [0, 100] via `(score + 100) / 2` before applying weight.
**Warning signs:** Negative composite scores, or sentiment consistently dragging score down.

### Pitfall 2: Regime Score vs Exposure Cap Confusion
**What goes wrong:** The regime module returns `exposureCap` (a percentage limit) not a score. Using exposureCap directly as the regime component in composite scoring is wrong.
**Why it happens:** RegimeState has no explicit 0-100 score field.
**How to avoid:** Map regime to a score: RISK_ON=90, TRANSITION_UP=70, VOLATILE=50, TRANSITION_DOWN=30, RISK_OFF=15.
**Warning signs:** Regime contribution to composite score is always very high (because exposure caps are 40-90).

### Pitfall 3: NAV Peak Calculation for Drawdown
**What goes wrong:** Using the initial NAV as peak instead of the all-time high from NAV history.
**Why it happens:** NAV history might be empty or have gaps.
**How to avoid:** Read nav-history.json, find max NAV value. If empty, use current NAV as peak (no drawdown).
**Warning signs:** Circuit breaker never triggers even with significant losses.

### Pitfall 4: Position Size Producing Fractional Shares
**What goes wrong:** `(NAV * 0.02) / (entry - stop)` produces a non-integer number of shares.
**Why it happens:** Math rarely produces whole numbers.
**How to avoid:** Floor the result. Never round up (that would exceed risk budget).
**Warning signs:** Shares field with decimals in portfolio state.

### Pitfall 5: Average Cost on Position Add
**What goes wrong:** When buying more of an existing position, the average cost must be recalculated as weighted average, not simple average.
**Why it happens:** Easy to use `(oldCost + newCost) / 2` instead of proper weighted average.
**How to avoid:** `newAvgCost = (oldShares * oldAvgCost + newShares * newPrice) / (oldShares + newShares)`.
**Warning signs:** Portfolio P&L calculations are wrong after adding to positions.

### Pitfall 6: Sell More Shares Than Held
**What goes wrong:** A SELL trade for more shares than the position holds produces negative shares.
**Why it happens:** No validation on sell quantity.
**How to avoid:** Validate `trade.shares <= position.shares` before applying. If equal, remove position entirely.
**Warning signs:** Negative share counts in portfolio state.

### Pitfall 7: Correlation Calculation with Insufficient Data
**What goes wrong:** Pearson correlation with <30 data points produces unreliable results, or division by zero with constant price series.
**Why it happens:** New positions may have little overlapping price history.
**How to avoid:** Require minimum 30 overlapping data points. Return r=0 (no correlation) for insufficient data.
**Warning signs:** Correlation values of exactly 1.0 or NaN.

## Code Examples

### Position Sizing Formula (RISK-03)
```typescript
// Source: Standard Kelly-adjacent fixed-fractional position sizing
export function computePositionSize(
  nav: number,
  maxRiskPct: number,
  entryPrice: number,
  stopLossPrice: number,
): number {
  const riskPerShare = Math.abs(entryPrice - stopLossPrice);
  if (riskPerShare <= 0) return 0;

  const maxRiskAmount = nav * (maxRiskPct / 100);
  const shares = Math.floor(maxRiskAmount / riskPerShare);

  return Math.max(0, shares);
}
```

### Pearson Correlation (RISK-08)
```typescript
// Source: Standard statistics formula
export function pearsonCorrelation(x: readonly number[], y: readonly number[]): number {
  const n = Math.min(x.length, y.length);
  if (n < 30) return 0; // Insufficient data

  const xs = x.slice(-n);
  const ys = y.slice(-n);

  const meanX = xs.reduce((s, v) => s + v, 0) / n;
  const meanY = ys.reduce((s, v) => s + v, 0) / n;

  let num = 0;
  let denomX = 0;
  let denomY = 0;

  for (let i = 0; i < n; i++) {
    const dx = xs[i] - meanX;
    const dy = ys[i] - meanY;
    num += dx * dy;
    denomX += dx * dx;
    denomY += dy * dy;
  }

  const denom = Math.sqrt(denomX * denomY);
  if (denom === 0) return 0;

  return num / denom;
}
```

### Trade Record Schema
```typescript
export const TradeRecordSchema = z.object({
  id: z.string().uuid(),
  ticker: z.string().min(1),
  side: z.enum(['BUY', 'SELL']),
  shares: z.number().positive().int(),
  price: z.number().positive(),
  sector: z.string(),
  timestamp: z.string().datetime(),
  recommendedPrice: z.number().positive().optional(),
  slippage: z.number().optional(),
});
```

### Pending Order Schema
```typescript
export const PendingOrderSchema = z.object({
  id: z.string().uuid(),
  ticker: z.string(),
  side: z.enum(['BUY', 'SELL']),
  shares: z.number().positive().int(),
  targetPrice: z.number().positive(),
  stopLoss: z.number().positive(),
  target: z.number().positive(),
  createdAt: z.string().datetime(),
  expiresAt: z.string().datetime(),
  status: z.enum(['pending', 'executed', 'expired', 'cancelled']),
  compositeScore: z.number(),
});
```

### Circuit Breaker State
```typescript
export const CircuitBreakerStateSchema = z.object({
  drawdownBreaker: z.object({
    triggered: z.boolean(),
    triggeredAt: z.string().datetime().nullable(),
    peakNAV: z.number(),
  }),
  monthlyHalt: z.object({
    triggered: z.boolean(),
    triggeredAt: z.string().datetime().nullable(),
    monthStartNAV: z.number(),
    month: z.string(), // "2026-03"
  }),
  dailyPause: z.object({
    triggered: z.boolean(),
    pausedUntil: z.string().datetime().nullable(),
    previousDayNAV: z.number(),
  }),
});
```

## State of the Art

| Old Approach | Current Approach | When Changed | Impact |
|--------------|------------------|--------------|--------|
| CLI stubs for risk-check, record-trade | Full implementation | Phase 4 | Core trading functionality enabled |
| score-idea shows individual scores only | Composite scorecard with position sizing | Phase 4 | Actionable trade recommendations |
| No risk enforcement | Nine risk rules with circuit breakers | Phase 4 | Capital preservation layer active |

## Open Questions

1. **Regime score mapping**
   - What we know: RegimeState provides exposureCap and currentRegime name
   - What's unclear: Exact mapping from regime name to 0-100 score for composite calculation
   - Recommendation: Use RISK_ON=90, TRANSITION_UP=70, VOLATILE=50, TRANSITION_DOWN=30, RISK_OFF=15. These values roughly correspond to confidence in market conditions.

2. **Correlation data source**
   - What we know: OHLCV data is cached with 15min TTL, need daily closes for correlation
   - What's unclear: Whether to use cached data or force fresh fetch for correlation
   - Recommendation: Use cached data from fetchDailyOHLCV (already has 1yr history). The correlation check runs at risk-check time, not real-time.

3. **Pending order expiry default**
   - What we know: EXEC-03 requires expiry dates for pending orders
   - What's unclear: Default expiry period
   - Recommendation: 5 trading days (1 week) default. Configurable in the order.

4. **Sector for new trades**
   - What we know: PositionSchema requires sector field
   - What's unclear: How sector is provided during record-trade
   - Recommendation: Look up ticker in universe data. If not found, require --sector CLI flag.

## Validation Architecture

### Test Framework
| Property | Value |
|----------|-------|
| Framework | vitest ^3.0.0 |
| Config file | vitest implied from package.json |
| Quick run command | `npx vitest run tests/decision` |
| Full suite command | `npx vitest run` |

### Phase Requirements to Test Map
| Req ID | Behavior | Test Type | Automated Command | File Exists? |
|--------|----------|-----------|-------------------|-------------|
| DECS-01 | Composite score weighted correctly | unit | `npx vitest run tests/decision/scoring.test.ts -t "composite"` | No - Wave 0 |
| DECS-02 | Score thresholds (65 go, 40 exit) | unit | `npx vitest run tests/decision/scoring.test.ts -t "threshold"` | No - Wave 0 |
| DECS-03 | Full scorecard generation | unit | `npx vitest run tests/decision/scorecard.test.ts` | No - Wave 0 |
| DECS-04 | Ranking and top recommendations | unit | `npx vitest run tests/decision/scorecard.test.ts -t "rank"` | No - Wave 0 |
| RISK-01 | Max position 10% NAV | unit | `npx vitest run tests/portfolio/risk.test.ts -t "position"` | No - Wave 0 |
| RISK-02 | Max sector 30% NAV | unit | `npx vitest run tests/portfolio/risk.test.ts -t "sector"` | No - Wave 0 |
| RISK-03 | Position sizing 2% risk | unit | `npx vitest run tests/decision/scoring.test.ts -t "position size"` | No - Wave 0 |
| RISK-04 | Regime exposure cap | unit | `npx vitest run tests/portfolio/risk.test.ts -t "exposure"` | No - Wave 0 |
| RISK-05 | Drawdown circuit breaker | unit | `npx vitest run tests/portfolio/risk.test.ts -t "drawdown"` | No - Wave 0 |
| RISK-06 | Monthly loss halt | unit | `npx vitest run tests/portfolio/risk.test.ts -t "monthly"` | No - Wave 0 |
| RISK-07 | Cash reserve 20% | unit | `npx vitest run tests/portfolio/risk.test.ts -t "cash"` | No - Wave 0 |
| RISK-08 | Correlated positions max 3 | unit | `npx vitest run tests/portfolio/risk.test.ts -t "correlation"` | No - Wave 0 |
| RISK-09 | Daily loss 48h pause | unit | `npx vitest run tests/portfolio/risk.test.ts -t "daily"` | No - Wave 0 |
| EXEC-01 | Record trade CLI parsing | unit | `npx vitest run tests/portfolio/execution.test.ts -t "record"` | No - Wave 0 |
| EXEC-02 | Portfolio state update | unit | `npx vitest run tests/portfolio/execution.test.ts -t "apply"` | No - Wave 0 |
| EXEC-03 | Pending orders with expiry | unit | `npx vitest run tests/portfolio/execution.test.ts -t "pending"` | No - Wave 0 |
| EXEC-04 | Slippage detection | unit | `npx vitest run tests/portfolio/execution.test.ts -t "slippage"` | No - Wave 0 |

### Sampling Rate
- **Per task commit:** `npx vitest run tests/decision tests/portfolio/risk.test.ts tests/portfolio/execution.test.ts`
- **Per wave merge:** `npx vitest run`
- **Phase gate:** Full suite green before `/gsd:verify-work`

### Wave 0 Gaps
- [ ] `tests/decision/scoring.test.ts` -- covers DECS-01, DECS-02, RISK-03
- [ ] `tests/decision/scorecard.test.ts` -- covers DECS-03, DECS-04
- [ ] `tests/portfolio/risk.test.ts` -- covers RISK-01 through RISK-09
- [ ] `tests/portfolio/execution.test.ts` -- covers EXEC-01 through EXEC-04

## Sources

### Primary (HIGH confidence)
- Project codebase: src/analysis/*.ts, src/portfolio/*.ts, src/config/schema.ts -- established patterns
- Project codebase: src/portfolio/types.ts -- PositionSchema, PortfolioStateSchema
- Project codebase: src/analysis/regime.ts -- RegimeState, REGIME_EXPOSURE_CAP, RegimeSignals

### Secondary (MEDIUM confidence)
- Standard position sizing formulas (fixed-fractional method) -- widely documented in trading literature
- Pearson correlation formula -- standard statistics, verified against textbook definition

### Tertiary (LOW confidence)
- None

## Metadata

**Confidence breakdown:**
- Standard stack: HIGH - no new dependencies, all patterns from existing codebase
- Architecture: HIGH - follows established pure-function + orchestrator pattern from Phases 1-3
- Pitfalls: HIGH - identified from direct code analysis of existing types and interfaces
- Risk rules: HIGH - all limits defined in ConfigSchema and REQUIREMENTS.md with exact values

**Research date:** 2026-03-15
**Valid until:** 2026-04-15 (stable domain, no external API changes)
