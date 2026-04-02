# Phase 10: Backtest Infrastructure - Research

**Researched:** 2026-03-16
**Domain:** Portfolio-level backtesting, walk-forward analysis, structured logging, feature flags
**Confidence:** HIGH

## Summary

Phase 10 transforms the existing single-ticker score-band backtest (Phase 9) into a portfolio-level simulator with position sizing, slippage modeling, and walk-forward validation. The existing `src/backtest/engine.ts` replays a simplified 2-factor model (Technical 58% + Regime 42%) and outputs score bands -- it has no concept of portfolio state, cash, positions, or trade execution. This phase must build a full portfolio simulator that tracks equity over time, applies the same risk rules as live trading, and produces standard performance metrics.

Additionally, this phase introduces structured logging via Pino (replacing ad-hoc console.log/console.error), feature flags for toggling v2.0 changes, and walk-forward analysis for validating strategy robustness on out-of-sample data.

**Primary recommendation:** Build the portfolio simulator as a pure-function engine operating on historical OHLCV arrays (no I/O), reusing existing `applyBuyTrade`/`applySellTrade` from `src/portfolio/execution.ts` and `computePositionSize` from `src/decision/scoring.ts`. Keep the walk-forward engine as a thin orchestrator that calls the simulator repeatedly with different date windows.

<phase_requirements>
## Phase Requirements

| ID | Description | Research Support |
|----|-------------|-----------------|
| BT-01 | Portfolio simulation with position sizing (2% risk, 15% cap) and slippage (0.1%/leg) on historical data | Reuse existing `computePositionSize()` and `applyBuyTrade()`/`applySellTrade()` from execution.ts; add slippage as `price * (1 + 0.001)` on BUY, `price * (1 - 0.001)` on SELL; simulate using existing `PortfolioState` shape |
| BT-02 | Equity curve with Sharpe, Sortino, Max Drawdown, Win Rate, avg R:R per pattern | Reuse existing `sharpeRatio()`, `sortinoRatio()`, `maxDrawdown()` from performance.ts; add win-rate and per-pattern R:R aggregation from simulated trade log |
| BT-03 | Walk-forward analysis (504d train / 63d test, rolling) with WFE | New engine: roll windows across historical data, run simulator on each train window to calibrate threshold, test on OOS window, compute WFE = OOS_metric / IS_metric |
| BT-04 | Feature flags per phase in config.json with v1.1 baseline restore in <30s | Extend ConfigSchema with `featureFlags` object, add `isFeatureEnabled()` helper, wrap v2.0 code paths with flag checks |
| BT-05 | Pino structured logging with child loggers per module (stderr only) | Install pino v10, create `src/utils/logger.ts` with stderr destination, export child logger factory, replace console.log in all modules |
</phase_requirements>

## Standard Stack

### Core
| Library | Version | Purpose | Why Standard |
|---------|---------|---------|--------------|
| pino | ^10.3 | Structured JSON logging | De facto Node.js structured logger, 5x faster than Winston, built-in TypeScript types, child logger support |
| pino-pretty | ^13.0 | Dev-time log formatting | Human-readable output during development, zero-cost in production |

### Already in Project (reuse, do not add)
| Library | Version | Purpose | Reuse For |
|---------|---------|---------|-----------|
| zod | ^3.24 | Schema validation | Config schema extension for feature flags |
| vitest | ^3.0 | Testing | All new test files |
| commander | ^14.0 | CLI | New `backtest-portfolio` and `walk-forward` commands |
| yahoo-finance2 | ^3.13 | Historical data | Via existing `history-cache.ts` bulk download |

### Alternatives Considered
| Instead of | Could Use | Tradeoff |
|------------|-----------|----------|
| pino | winston | Winston is 5x slower, more features than needed; Pino is the requirement |
| config.json flags | LaunchDarkly/Flagsmith | Massive overkill for a CLI tool with 1 operator; simple JSON is correct here |
| Custom WFA | backtrader.js | No mature TS library exists; WFA is simple enough to implement (~100 lines) |

**Installation:**
```bash
npm install pino
npm install --save-dev pino-pretty
```

## Architecture Patterns

### Recommended Project Structure
```
src/
  backtest/
    types.ts              # (existing) Extend with PortfolioSimConfig, SimulationResult, WFAResult
    engine.ts             # (existing) Keep single-ticker replay unchanged
    portfolio-simulator.ts # (NEW) Portfolio-level simulation engine
    walk-forward.ts       # (NEW) Walk-forward analysis orchestrator
    report.ts             # (existing) Extend with portfolio sim report formatting
  utils/
    logger.ts             # (NEW) Pino logger factory with stderr + child loggers
    feature-flags.ts      # (NEW) Feature flag reader + isFeatureEnabled()
  config/
    schema.ts             # (EXTEND) Add featureFlags to ConfigSchema
```

### Pattern 1: Portfolio Simulator as Pure Function
**What:** The simulator takes historical data + config and returns a SimulationResult with equity curve, trade log, and metrics. No I/O, no side effects.
**When to use:** Always for backtesting -- deterministic, testable, composable.
**Example:**
```typescript
// src/backtest/portfolio-simulator.ts
interface PortfolioSimConfig {
  readonly startingCash: number;        // e.g., 45000
  readonly slippagePct: number;         // 0.001 (0.1% per leg)
  readonly maxRiskPerTradePct: number;  // 2
  readonly maxPositionPct: number;      // 15
  readonly goThreshold: number;         // regime-dependent
  readonly scoringWeights: ScoringWeights;
}

interface SimulatedTrade {
  readonly date: string;
  readonly ticker: string;
  readonly side: 'BUY' | 'SELL';
  readonly shares: number;
  readonly price: number;           // after slippage
  readonly pattern: PatternName | null;
  readonly compositeScore: number;
  readonly pnl?: number;            // filled on SELL
  readonly rMultiple?: number;      // filled on SELL
}

interface SimulationResult {
  readonly equityCurve: readonly NAVSnapshot[];
  readonly trades: readonly SimulatedTrade[];
  readonly metrics: SimulationMetrics;
}

interface SimulationMetrics {
  readonly sharpe: number | null;
  readonly sortino: number | null;
  readonly maxDrawdownPct: number;
  readonly winRate: number;
  readonly avgRR: number;
  readonly totalReturn: number;
  readonly patternStats: ReadonlyMap<PatternName, PatternMetrics>;
}

function simulatePortfolio(
  config: PortfolioSimConfig,
  tickerData: ReadonlyMap<string, readonly OHLCV[]>,
  regimeScores: readonly { date: string; score: number }[],
): SimulationResult { /* ... */ }
```

### Pattern 2: Walk-Forward Rolling Windows
**What:** Slice historical data into overlapping train/test windows, run simulator on each, aggregate OOS results.
**When to use:** BT-03 walk-forward analysis.
**Example:**
```typescript
// src/backtest/walk-forward.ts
interface WFAConfig {
  readonly trainDays: number;    // 504 (2 years trading days)
  readonly testDays: number;     // 63 (1 quarter)
  readonly stepDays: number;     // 63 (roll forward by test period)
}

interface WFAWindowResult {
  readonly windowIndex: number;
  readonly trainRange: { from: string; to: string };
  readonly testRange: { from: string; to: string };
  readonly inSampleSharpe: number | null;
  readonly outOfSampleSharpe: number | null;
  readonly wfe: number | null;  // OOS Sharpe / IS Sharpe
  readonly outOfSampleTrades: number;
}

interface WFAResult {
  readonly windows: readonly WFAWindowResult[];
  readonly avgWFE: number | null;
  readonly totalOOSTrades: number;
  readonly aggregateOOSMetrics: SimulationMetrics;
}

function runWalkForward(
  config: WFAConfig,
  simConfig: PortfolioSimConfig,
  tickerData: ReadonlyMap<string, readonly OHLCV[]>,
  spyOhlcv: readonly OHLCV[],
): WFAResult { /* ... */ }
```

### Pattern 3: Pino Logger with stderr + Child Loggers
**What:** Central logger writes structured JSON to stderr only, child loggers per module add context.
**When to use:** All modules, replacing console.log/console.error.
**Example:**
```typescript
// src/utils/logger.ts
import pino from 'pino';

// ALL logging goes to stderr -- stdout reserved for data output
const rootLogger = pino({
  level: process.env.LOG_LEVEL ?? 'info',
  timestamp: pino.stdTimeFunctions.isoTime,
}, pino.destination(2)); // fd 2 = stderr

export function createLogger(module: string): pino.Logger {
  return rootLogger.child({ module });
}

// Usage in any module:
// import { createLogger } from '../utils/logger.js';
// const log = createLogger('backtest');
// log.info({ ticker: 'AAPL', score: 72 }, 'signal generated');
```

### Pattern 4: Feature Flags in config.json
**What:** Simple boolean flags in config.json keyed by phase/feature name.
**When to use:** Every v2.0 feature that changes behavior vs v1.1.
**Example:**
```typescript
// Extension to config.json:
{
  "featureFlags": {
    "v2_sentiment_nlp": true,
    "v2_pattern_calibration": true,
    "v2_fcf_yield": false,
    "v2_trailing_stops": false,
    "v2_vix_sizing": false
  }
}

// src/utils/feature-flags.ts
import type { Config } from '../config/schema.js';

export function isFeatureEnabled(config: Config, flag: string): boolean {
  return config.featureFlags?.[flag] ?? false;
}

// Usage:
if (isFeatureEnabled(config, 'v2_sentiment_nlp')) {
  // new AFINN-165 path
} else {
  // v1.1 keyword path
}
```

### Anti-Patterns to Avoid
- **Mutable simulation state:** NEVER mutate portfolio state in-place during simulation. Use the existing immutable `applyBuyTrade`/`applySellTrade` which return new objects.
- **I/O in simulation loop:** The simulator must be pure. Load all historical data upfront, pass as arguments. No fetch calls inside the simulation loop.
- **Logging to stdout:** ALL log output goes to stderr (fd 2). stdout is reserved for CLI data output (JSON, tables). Mixing them breaks piping (`opus backtest AAPL | jq`).
- **Complex feature flag logic:** Flags are simple booleans. No percentage rollout, no A/B testing. This is a single-operator CLI tool.
- **Over-engineering WFE:** WFE is simply OOS_Sharpe / IS_Sharpe for each window. Do not add optimization loops inside train windows -- that is Phase 15's job.

## Don't Hand-Roll

| Problem | Don't Build | Use Instead | Why |
|---------|-------------|-------------|-----|
| Structured JSON logging | Custom JSON serializer | pino v10 | Handles log levels, child contexts, serializers, async writing, redaction |
| Sharpe/Sortino/MaxDD | New metric functions | Existing `src/analysis/performance.ts` | Already tested, handles edge cases (zero stddev, insufficient data) |
| Position sizing | New sizing logic | Existing `computePositionSize()` in scoring.ts | Already handles 2% risk + 15% cap |
| Trade application | New portfolio math | Existing `applyBuyTrade`/`applySellTrade` in execution.ts | Already handles weighted avg cost, insufficient cash errors |
| Date formatting | Custom date utils | Existing `formatDate()` in backtest/engine.ts | Already used in backtest module |

**Key insight:** Phase 9 already built the data pipeline (history cache, regime computation, technical replay). Phase 10 adds a portfolio simulation layer ON TOP of Phase 9's signal generation, plus cross-cutting concerns (logging, flags). The simulation logic is new, but nearly all building blocks exist.

## Common Pitfalls

### Pitfall 1: Look-Ahead Bias in Simulation
**What goes wrong:** Simulator uses future data to make entry/exit decisions (e.g., using tomorrow's close to decide today's trade).
**Why it happens:** Array indexing errors, using `signal[i+1]` for decisions at time `i`.
**How to avoid:** At each simulation step, only data up to and including the current bar is available. Entry signals are generated on bar `i`, execution happens at bar `i+1` open (or close with slippage).
**Warning signs:** Unrealistically high Sharpe ratios (> 3.0), win rates above 70%.

### Pitfall 2: Survivorship Bias
**What goes wrong:** Only testing current universe members, which excludes delisted/bankrupt companies.
**Why it happens:** Historical data is only cached for current universe tickers.
**How to avoid:** Already acknowledged in `BIAS_WARNING` constant. Include the warning in all portfolio sim reports. Cannot fully fix without paid delisted-ticker data.
**Warning signs:** Results that look too good compared to benchmark.

### Pitfall 3: Slippage Double-Counting
**What goes wrong:** Applying slippage to both the score calculation price AND the execution price, or forgetting it entirely.
**Why it happens:** Slippage should only affect execution price, not signal generation.
**How to avoid:** Signals are generated on raw close prices. Slippage is applied only when converting a signal into a simulated trade: `buyPrice = close * (1 + slippagePct)`, `sellPrice = close * (1 - slippagePct)`.
**Warning signs:** Drastically different results with 0% vs 0.1% slippage.

### Pitfall 4: Walk-Forward Window Edge Cases
**What goes wrong:** Insufficient data in early windows, overlapping train/test periods, off-by-one in date slicing.
**Why it happens:** Trading days vs calendar days confusion, boundary conditions.
**How to avoid:** Use trading-day indices (array positions) not calendar dates for window boundaries. First window requires 504 + 200 = 704 trading days of lookback (504 train + 200 for SMA200 warmup). Validate each window has minimum signal count before computing WFE.
**Warning signs:** First WFE window showing wildly different results, NaN values.

### Pitfall 5: Pino stderr vs stdout Confusion
**What goes wrong:** Pino writes to stdout by default, contaminating CLI data output.
**Why it happens:** Pino defaults to `process.stdout`.
**How to avoid:** Explicitly pass `pino.destination(2)` (fd 2 = stderr) when creating the logger. Verify with `npx tsx src/cli.ts portfolio-status 2>/dev/null` to confirm stdout is clean JSON.
**Warning signs:** `| jq` pipeline fails, mixed JSON/log output.

### Pitfall 6: Feature Flags Breaking Existing Tests
**What goes wrong:** Adding feature flag checks to existing code paths causes tests to fail because test configs don't include featureFlags.
**Why it happens:** Zod schema change requires defaults for backward compatibility.
**How to avoid:** Make `featureFlags` optional in ConfigSchema with `.default({})`. Use `isFeatureEnabled()` which returns `false` for missing flags. Existing tests pass without changes.
**Warning signs:** Widespread test failures after adding featureFlags to schema.

## Code Examples

### Portfolio Simulation Loop (Core Algorithm)
```typescript
// Simplified core loop - actual implementation will be more detailed
function simulateDay(
  state: Readonly<PortfolioState>,
  signals: ReadonlyMap<string, DailySignal>,
  config: PortfolioSimConfig,
  regimeScore: number,
): { state: PortfolioState; trades: SimulatedTrade[] } {
  const trades: SimulatedTrade[] = [];
  let currentState = state;

  // 1. Check exits first (stop-loss, target hit)
  for (const pos of currentState.positions) {
    const signal = signals.get(pos.ticker);
    if (!signal) continue;

    const sellPrice = signal.close * (1 - config.slippagePct);
    // Exit if score drops below threshold or stop hit
    if (signal.compositeScore < 40) {
      const trade: SimulatedTrade = { /* ... */ };
      currentState = applySellTrade(currentState, /* ... */);
      trades.push(trade);
    }
  }

  // 2. Check entries (composite > GO threshold, within risk limits)
  for (const [ticker, signal] of signals) {
    if (signal.compositeScore < config.goThreshold) continue;
    if (currentState.positions.some(p => p.ticker === ticker)) continue;

    const buyPrice = signal.close * (1 + config.slippagePct);
    const shares = computePositionSize(
      /* nav */ currentState.cash + /* invested value */,
      config.maxRiskPerTradePct,
      buyPrice,
      /* stopLoss from technical analysis */,
      config.maxPositionPct,
    );
    if (shares <= 0) continue;

    // Apply trade immutably
    currentState = applyBuyTrade(currentState, /* ... */);
    trades.push(/* ... */);
  }

  return { state: currentState, trades };
}
```

### Walk-Forward Efficiency Calculation
```typescript
function computeWFE(
  isSharpe: number | null,
  oosSharpe: number | null,
): number | null {
  if (isSharpe === null || oosSharpe === null) return null;
  if (isSharpe <= 0) return null; // No meaningful WFE if IS performance is negative
  return oosSharpe / isSharpe;
}
// WFE > 0.5 is generally considered robust
// WFE > 1.0 means OOS outperformed IS (rare but possible)
// WFE < 0.3 suggests overfitting
```

### Pino Logger Setup
```typescript
// src/utils/logger.ts
import pino from 'pino';

const rootLogger = pino(
  {
    level: process.env.LOG_LEVEL ?? 'info',
    timestamp: pino.stdTimeFunctions.isoTime,
    // Redact sensitive fields
    redact: ['config.api.fmpApiKey', 'config.api.finnhubApiKey'],
  },
  pino.destination(2), // stderr
);

export function createLogger(module: string): pino.Logger {
  return rootLogger.child({ module });
}

// Per-module usage:
// const log = createLogger('portfolio-sim');
// log.info({ ticker, shares, price }, 'simulated buy');
// log.warn({ wfe: 0.2 }, 'low walk-forward efficiency');
```

### Feature Flags Schema Extension
```typescript
// Addition to src/config/schema.ts
const FeatureFlagsSchema = z.record(z.string(), z.boolean()).default({});

export const ConfigSchema = z.object({
  // ... existing fields ...
  featureFlags: FeatureFlagsSchema,
});

// src/utils/feature-flags.ts
import type { Config } from '../config/schema.js';

export function isFeatureEnabled(config: Config, flag: string): boolean {
  return config.featureFlags[flag] ?? false;
}

export function listEnabledFlags(config: Config): string[] {
  return Object.entries(config.featureFlags)
    .filter(([_, enabled]) => enabled)
    .map(([flag]) => flag);
}
```

## State of the Art

| Old Approach (Phase 9) | New Approach (Phase 10) | Impact |
|------------------------|------------------------|--------|
| Single-ticker score bands | Multi-ticker portfolio simulation | Tests strategy holistically with position sizing, cash constraints, correlation |
| 2-factor model only | Full 4-factor composite (via feature flags) | Enables calibration of actual live strategy |
| No walk-forward | 504d/63d rolling WFA | Validates strategy is not overfit to in-sample |
| console.log everywhere | Pino structured JSON to stderr | Enables log analysis, keeps stdout clean for data |
| No rollback mechanism | Feature flags per phase | Each v2.0 change can be reverted in <30s |

## Open Questions

1. **Multi-ticker signal generation scope**
   - What we know: Phase 9 replays technical signals for a single ticker. Portfolio sim needs signals for ALL universe tickers simultaneously.
   - What's unclear: Should we replay all 148 tickers daily (computationally expensive) or start with top-N from screener?
   - Recommendation: Start with a configurable subset (default 20-30 tickers, matching `screen-universe -n 20` behavior). Full universe can be enabled via config for overnight runs.

2. **Entry/Exit Rules for Simulation**
   - What we know: Live trading uses composite score > GO threshold for entry and manual human review.
   - What's unclear: What exact mechanical rules should the simulator use for exits? (Stop-loss hit? Score drops below threshold? Time-based exit after N days?)
   - Recommendation: Use simple rules: enter when composite > GO threshold, exit when stop-loss hit OR holding period exceeds 30 days OR score drops below 40. These match the swing-trading strategy (5-30 day hold).

3. **Fundamental/Sentiment in Historical Replay**
   - What we know: Phase 9 only replays technical + regime (2 of 4 factors) because historical fundamental/sentiment data is unavailable.
   - What's unclear: Phase 10 mentions "position sizing and slippage" but not whether fundamental/sentiment should be simulated.
   - Recommendation: Keep 2-factor model for initial simulator (tech + regime, same as Phase 9). Feature flags will enable switching to 4-factor when Phases 12-13 add historical sentiment/fundamental replay. Document the limitation clearly.

## Validation Architecture

### Test Framework
| Property | Value |
|----------|-------|
| Framework | vitest ^3.0 |
| Config file | vitest.config.ts |
| Quick run command | `npx vitest run tests/backtest/` |
| Full suite command | `npx vitest run` |

### Phase Requirements to Test Map
| Req ID | Behavior | Test Type | Automated Command | File Exists? |
|--------|----------|-----------|-------------------|-------------|
| BT-01 | Portfolio sim with sizing + slippage produces equity curve | unit | `npx vitest run tests/backtest/portfolio-simulator.test.ts -x` | Wave 0 |
| BT-02 | Metrics (Sharpe, Sortino, MaxDD, WinRate, per-pattern R:R) computed correctly | unit | `npx vitest run tests/backtest/portfolio-simulator.test.ts -x` | Wave 0 |
| BT-03 | Walk-forward rolling windows produce WFE | unit | `npx vitest run tests/backtest/walk-forward.test.ts -x` | Wave 0 |
| BT-04 | Feature flags toggle behavior, missing flags default false | unit | `npx vitest run tests/utils/feature-flags.test.ts -x` | Wave 0 |
| BT-05 | Pino logs to stderr, child loggers add module context | unit | `npx vitest run tests/utils/logger.test.ts -x` | Wave 0 |

### Sampling Rate
- **Per task commit:** `npx vitest run tests/backtest/ tests/utils/logger.test.ts tests/utils/feature-flags.test.ts`
- **Per wave merge:** `npx vitest run`
- **Phase gate:** Full suite green before `/gsd:verify-work`

### Wave 0 Gaps
- [ ] `tests/backtest/portfolio-simulator.test.ts` -- covers BT-01, BT-02
- [ ] `tests/backtest/walk-forward.test.ts` -- covers BT-03
- [ ] `tests/utils/feature-flags.test.ts` -- covers BT-04
- [ ] `tests/utils/logger.test.ts` -- covers BT-05
- [ ] Framework install: `npm install pino && npm install --save-dev pino-pretty` -- new dependency

## Sources

### Primary (HIGH confidence)
- Existing codebase: `src/backtest/engine.ts`, `src/backtest/types.ts`, `src/backtest/report.ts` -- Phase 9 implementation
- Existing codebase: `src/portfolio/execution.ts` -- applyBuyTrade/applySellTrade
- Existing codebase: `src/decision/scoring.ts` -- computePositionSize, computeCompositeScore
- Existing codebase: `src/analysis/performance.ts` -- sharpeRatio, sortinoRatio, maxDrawdown
- [Pino GitHub](https://github.com/pinojs/pino) -- v10.3.1, built-in TypeScript types, child loggers, destination(fd)
- [Pino npm](https://www.npmjs.com/package/pino) -- v10.3.1 latest

### Secondary (MEDIUM confidence)
- [BetterStack Pino Guide](https://betterstack.com/community/guides/logging/how-to-install-setup-and-use-pino-to-log-node-js-applications/) -- stderr configuration, child loggers, pino-pretty
- [SigNoz Pino Guide](https://signoz.io/guides/pino-logger/) -- Pino v10 TypeScript patterns
- [IBKR Walk-Forward Analysis](https://www.interactivebrokers.com/campus/ibkr-quant-news/the-future-of-backtesting-a-deep-dive-into-walk-forward-analysis/) -- WFA methodology and WFE calculation
- [QuantInsti WFA Guide](https://blog.quantinsti.com/walk-forward-optimization-introduction/) -- Rolling window algorithm

### Tertiary (LOW confidence)
- [OneUptime Feature Flag Service](https://oneuptime.com/blog/post/2026-01-25-feature-flag-service-typescript/view) -- TypeScript feature flag patterns (simple config approach verified against project needs)

## Metadata

**Confidence breakdown:**
- Standard stack: HIGH - Pino is explicitly required by BT-05, verified current version and API
- Architecture: HIGH - Building on existing proven codebase patterns, well-understood domain
- Pitfalls: HIGH - Common backtesting pitfalls are well-documented in quant literature
- Walk-forward: MEDIUM - Algorithm is straightforward but implementation details (window boundaries, warmup) need careful testing

**Research date:** 2026-03-16
**Valid until:** 2026-04-16 (stable domain, pino unlikely to break)
