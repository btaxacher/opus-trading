# Architecture Patterns

**Domain:** AI Trading System v2.0 "Smarter Trading Engine"
**Researched:** 2026-03-16
**Confidence:** HIGH (based on deep codebase analysis of all 9 modules + existing integration patterns)

## Current Architecture Summary

The v1.1 system has 9 top-level modules under `src/`, a Commander CLI orchestrator, JSON persistence, and a file-based cache layer:

```
src/
  analysis/    -- technical.ts (5 patterns, 454 LOC), fundamental.ts (224 LOC),
                  sentiment.ts (keyword-based, 242 LOC), regime.ts (5-state, 245 LOC),
                  insider.ts, screener.ts, performance.ts, indicators.ts, types.ts
  backtest/    -- engine.ts (signal replay, 172 LOC), report.ts (score bands, 205 LOC), types.ts
  data/        -- yahoo.ts, fmp.ts, finnhub.ts, fx.ts, cache.ts, history-cache.ts
  decision/    -- scorecard.ts (4-factor composite), scoring.ts (weights + sizing), types.ts
  portfolio/   -- state.ts (atomic JSON R/W), risk.ts (8 rules, 413 LOC), nav.ts,
                  execution.ts, pending-orders.ts, nav-history.ts, types.ts
  journal/     -- trade journal, reviews, learning, handoff, scorecard-cache
  universe/    -- stock universe management
  config/      -- Zod schema (ConfigSchema)
  utils/       -- format.ts, fs.ts
  cli.ts       -- 18 Commander commands (1076 LOC, sole orchestration layer)
```

**Key architectural properties:**
- All analysis modules are pure functions (no side effects, no I/O)
- State lives in JSON files under `state/` with atomic writes
- `cli.ts` is the sole orchestrator -- wires modules together, handles all I/O
- Backtest engine is 2-factor only (Tech 58% + Regime 42%); live uses 4-factor
- No dependency injection -- modules import each other directly
- `Config` object threaded through all functions requiring API keys/paths
- Immutable patterns throughout (Object.freeze, readonly types, spread operators)
- Nullable module pattern: missing data returns null, scorecard handles gracefully

---

## Recommended Architecture for v2.0

### Principle: New Files Over Modified Files

Each v2.0 feature should be a NEW file in its existing module directory. Modifications to existing files should be minimal -- primarily adding imports and wiring in `cli.ts`. This preserves the 519 passing tests and avoids regression risk.

### Component Integration Map

| Feature | Module | Strategy | New Files | Modified Files |
|---------|--------|----------|-----------|----------------|
| Portfolio Simulator | backtest/ | NEW file | `simulator.ts` | `types.ts` (add SimConfig/SimResult) |
| Walk-Forward | backtest/ | NEW file | `walk-forward.ts` | `types.ts` (add WalkForwardConfig) |
| AFINN NLP Sentiment | analysis/ | NEW file + swap | `sentiment-nlp.ts` | `sentiment.ts` (swap scoring fn) |
| Parameter Optimizer | backtest/ | NEW file | `optimizer.ts` | `types.ts` (add OptConfig) |
| Regime Improvements | analysis/ | MODIFY existing | -- | `regime.ts` (hysteresis, breadth) |
| Trailing Stops | portfolio/ | NEW file | `trailing-stop.ts` | `risk.ts` (add rule #9) |
| Fundamental Extensions | analysis/ | MODIFY existing | -- | `fundamental.ts` (FCF, sector PE) |
| Alerting/Webhooks | NEW module | NEW module | `src/alerting/*` | `cli.ts`, `config/schema.ts` |
| Pattern Calibration | analysis/ | MODIFY thresholds | -- | `technical.ts` (injectable thresholds) |

---

## Detailed Integration Plans

### 1. Portfolio Simulator (`backtest/simulator.ts`) -- NEW FILE

**Why new file, not extending engine.ts:**
The existing `engine.ts` (172 LOC) is a pure signal replay engine. It produces `DailySignal[]` -- composite scores per day with no concept of positions, cash, or P&L. The portfolio simulator needs to maintain virtual state (cash, holdings, equity curve) and make buy/sell decisions based on signals. These are fundamentally different responsibilities. Merging them would violate the single-responsibility principle that keeps engine.ts testable.

**Architecture:**

```typescript
// backtest/simulator.ts -- NEW FILE

interface SimConfig {
  readonly startingCash: number;          // e.g., 20000
  readonly maxPositionPct: number;        // reuse from Config.riskLimits
  readonly maxRiskPerTradePct: number;    // reuse from Config.riskLimits
  readonly goThreshold: number;           // score threshold to enter
  readonly exitThreshold: number;         // score threshold to exit
  readonly maxPositions: number;          // portfolio concentration limit
  readonly slippageBps: number;           // basis points slippage estimate
  readonly commissionPerTrade: number;    // EUR per trade (Scalable: 0.99)
}

interface SimTrade {
  readonly ticker: string;
  readonly side: 'BUY' | 'SELL';
  readonly entryDate: string;
  readonly entryPrice: number;
  readonly exitDate: string;
  readonly exitPrice: number;
  readonly shares: number;
  readonly pnl: number;
  readonly holdingDays: number;
}

interface SimResult {
  readonly equityCurve: readonly { date: string; equity: number }[];
  readonly trades: readonly SimTrade[];
  readonly totalReturn: number;
  readonly annualizedReturn: number;
  readonly sharpeRatio: number;
  readonly maxDrawdown: number;
  readonly winRate: number;
  readonly profitFactor: number;
  readonly totalTrades: number;
  readonly avgHoldingDays: number;
}

// Pure function: signals in, SimResult out. No I/O.
function simulatePortfolio(
  signals: readonly DailySignal[],
  config: SimConfig,
): SimResult;
```

**Data flow:**
```
engine.replayTechnical() -> DailySignal[]
  -> simulator.simulatePortfolio(signals, simConfig) -> SimResult
    -> report.formatSimReport(simResult) -> string (human-readable)
```

**Integration with existing code:**
- Consumes `DailySignal[]` from `engine.ts` (read-only, zero changes to engine)
- Reuses `computePositionSize()` from `decision/scoring.ts` for sizing logic
- SimConfig mirrors `Config.riskLimits` fields so live and backtest share the same risk parameters
- Equity curve uses same `{ date, equity }` format compatible with `performance.ts` analytics

### 2. Walk-Forward Splitting (`backtest/walk-forward.ts`) -- NEW FILE

Walk-forward splits the OHLCV timeline into rolling train/test windows. For each window: replay signals on train period, then simulate on test period, collecting only out-of-sample results.

**Architecture:**

```typescript
// backtest/walk-forward.ts -- NEW FILE

interface WalkForwardConfig {
  readonly trainDays: number;    // e.g., 504 (2 trading years)
  readonly testDays: number;     // e.g., 63 (1 quarter)
  readonly stepDays: number;     // e.g., 63 (slide by test window size)
}

interface WalkForwardWindow {
  readonly windowIndex: number;
  readonly trainFrom: string;
  readonly trainTo: string;
  readonly testFrom: string;
  readonly testTo: string;
  readonly inSampleResult: SimResult;
  readonly outOfSampleResult: SimResult;
}

interface WalkForwardResult {
  readonly windows: readonly WalkForwardWindow[];
  readonly aggregateOOS: SimResult;    // combined out-of-sample results
  readonly robustnessRatio: number;    // OOS Sharpe / IS Sharpe
  readonly totalWindowCount: number;
}

function runWalkForward(
  ticker: string,
  ohlcv: readonly OHLCV[],
  spyOhlcv: readonly OHLCV[],
  wfConfig: WalkForwardConfig,
  simConfig: SimConfig,
): WalkForwardResult;
```

**Data flow per window:**
```
For each window [i]:
  OHLCV[trainStart..trainEnd] -> engine.replayTechnical() -> trainSignals
    -> simulator.simulatePortfolio(trainSignals) -> inSampleResult
  OHLCV[testStart..testEnd]   -> engine.replayTechnical() -> testSignals
    -> simulator.simulatePortfolio(testSignals) -> outOfSampleResult
Aggregate all OOS results -> WalkForwardResult
```

**Critical design decision:** Walk-forward does NOT modify `engine.ts`. It calls `replayTechnical()` repeatedly with different OHLCV slices. The sliding-window splitting logic lives entirely in `walk-forward.ts`. The engine remains a pure function from OHLCV data to signals.

**Window sizing rationale:** 504 train days (2 years) captures at least one full market cycle. 63 test days (1 quarter) matches the system's swing-trading horizon (5-30 day holds). Step = test window size gives non-overlapping OOS periods.

### 3. NLP Sentiment (`analysis/sentiment-nlp.ts`) -- NEW FILE + MODIFY sentiment.ts

**Why a new file:**
The current `sentiment.ts` (242 LOC) has a clean layered architecture: keyword lists, scoring functions, material event detection, and the `analyzeSentiment()` orchestrator. The NLP upgrade replaces only the keyword scoring internals while keeping material events, entry veto, and the `SentimentResult` contract completely unchanged.

**Architecture:**

```typescript
// analysis/sentiment-nlp.ts -- NEW FILE

// Uses 'sentiment' npm package (AFINN-165, 2477 words, zero deps, <1ms per call)
import Sentiment from 'sentiment';

interface NLPSentimentConfig {
  readonly temporalDecayHalfLifeDays: number;  // default: 3 days
  readonly sourceWeights: Record<string, number>;  // { 'reuters': 1.5, 'default': 1.0 }
  readonly earningsSurpriseBoost: number;  // default: 20 points for earnings beat
  readonly financialLexicon: Record<string, number>;  // custom word scores for finance
}

// Replaces scoreSentiment() from sentiment.ts
function scoreNLPSentiment(
  headlines: readonly { text: string; datetime: number; source: string }[],
  config: NLPSentimentConfig,
): number;  // returns -100 to +100, same scale as current scoreSentiment()
```

**Temporal decay formula:** `weight = 2^(-ageDays / halfLife)` where halfLife=3 means 3-day-old headline has 50% the weight of today's. This addresses a major weakness of the current system where a 7-day-old headline counts equally with today's.

**Source weighting:** Reuters/Bloomberg = 1.5x, MarketWatch = 1.2x, unknown sources = 0.8x. Configurable via NLPSentimentConfig.

**Financial lexicon overlay:** The base AFINN-165 doesn't know financial terms. Add custom scores: `{ 'buyback': 3, 'dividend': 2, 'restructuring': -2, 'delisting': -4, ... }`. The `sentiment` package natively supports custom word injection via its `extras` option.

**Integration with existing `sentiment.ts` (minimal changes):**

```typescript
// sentiment.ts modifications:
// 1. Import scoreNLPSentiment from './sentiment-nlp.js'
// 2. In analyzeSentiment(), replace:
//      const score = scoreSentiment(headlineTexts);
//    with:
//      const score = scoreNLPSentiment(newsWithTimestamps, nlpConfig);
// 3. Keep detectMaterialEvents(), computeEntryVeto(), formatHeadlines() UNCHANGED
// 4. SentimentResult interface stays identical -- zero downstream breakage
// 5. Export scoreSentiment() as deprecated (tests still pass)
```

**Package choice:** Use `sentiment` npm package (AFINN-165). Rationale:
- 800k+ weekly downloads, stable since 2018, TypeScript types via `@types/sentiment`
- Supports custom word injection for financial terminology
- Zero network dependencies (no API calls needed)
- Sub-millisecond per analysis call
- NOT `afinn.ts` -- lower adoption, less battle-tested

### 4. Parameter Optimizer (`backtest/optimizer.ts`) -- NEW FILE

The optimizer runs parameter sweeps over the backtest pipeline, varying scoring weights and pattern thresholds, selecting the combination that maximizes a target metric (Sharpe ratio by default).

**Architecture:**

```typescript
// backtest/optimizer.ts -- NEW FILE

interface ParamRange {
  readonly name: string;       // e.g., 'weights.technical'
  readonly min: number;
  readonly max: number;
  readonly step: number;
}

interface OptimizationConfig {
  readonly paramRanges: readonly ParamRange[];
  readonly targetMetric: 'sharpe' | 'totalReturn' | 'winRate' | 'profitFactor';
  readonly useWalkForward: boolean;  // if true, evaluate on OOS data only
}

interface OptimizationResult {
  readonly bestParams: Record<string, number>;
  readonly bestMetricValue: number;
  readonly allRuns: readonly { params: Record<string, number>; metric: number }[];
  readonly totalCombinations: number;
  readonly durationMs: number;
  readonly overfitWarning: boolean;  // true if IS >> OOS performance
}

function optimizeParameters(
  ticker: string,
  ohlcv: readonly OHLCV[],
  spyOhlcv: readonly OHLCV[],
  optConfig: OptimizationConfig,
  simConfig: SimConfig,
): OptimizationResult;
```

**Key constraint -- parameterization without breaking existing code:**

The optimizer needs `replayTechnical()` and scoring functions to accept variable parameters. The approach uses optional override parameters:

```typescript
// Existing function gains optional parameter (backward compatible):
// engine.ts:
export function replayTechnical(
  ticker: string,
  ohlcv: readonly OHLCV[],
  regimeScores: readonly { date: string; score: number }[],
  overrides?: { weightTechnical?: number; weightRegime?: number },
): readonly DailySignal[];
// If overrides not provided, uses existing WEIGHT_TECHNICAL/WEIGHT_REGIME constants
```

Similarly for `analyzeTechnical()` in technical.ts -- accepting optional threshold overrides.

**Existing callers pass no override and get current behavior.** This is the critical backward-compatibility guarantee.

**Data flow:**
```
For each param combination:
  engine.replayTechnical(ticker, ohlcv, regime, { overrides }) -> signals
  simulator.simulatePortfolio(signals, simConfig) -> SimResult
  Extract targetMetric from SimResult
Select best combination -> OptimizationResult
```

**Output is advisory only.** The optimizer produces a report with recommended params. Human reviews and manually updates `config.json`. Auto-writing results to config risks overfitting.

### 5. Regime Improvements (MODIFY `analysis/regime.ts`)

Three changes, all backward-compatible with the existing 5-state classification:

**5a. Replace breadthRatio source:**
Current `breadthRatio` uses RSP/SPY price ratio, which is a cap-weight vs equal-weight proxy, not true market breadth. Replace the data source while keeping the `RegimeSignals.breadthRatio` field name:

```typescript
// New helper in regime.ts:
function computeUniverseBreadth(
  todayPrices: Record<string, number>,
  yesterdayPrices: Record<string, number>,
): number {
  let advancing = 0, total = 0;
  for (const ticker of Object.keys(todayPrices)) {
    if (yesterdayPrices[ticker] !== undefined) {
      total++;
      if (todayPrices[ticker] > yesterdayPrices[ticker]) advancing++;
    }
  }
  return total > 0 ? advancing / total : 0.5;
}
```

**Impact:** `classifyRegimeFromSignals()` threshold changes from `> 0.98` (ratio-based) to `> 0.60` (advance-decline semantics). The `computeRegimeSignals()` signature gains a universe breadth parameter (optional, falls back to RSP/SPY if not provided). This means existing callers that pass 6 args still work.

**5b. Hysteresis (asymmetric confirmation):**
Currently 3-day confirmation for all transitions. Change to asymmetric:
- Upgrade (toward RISK_ON): 3 days (unchanged -- don't rush into risk)
- Downgrade (toward RISK_OFF): 2 days (faster reaction to deterioration -- capital preservation priority)

```typescript
// Modify updateRegimeState():
const REGIME_RANK: Record<RegimeName, number> = {
  RISK_OFF: 1, TRANSITION_DOWN: 2, VOLATILE: 3, TRANSITION_UP: 4, RISK_ON: 5,
};

const isDowngrade = REGIME_RANK[newRegime] < REGIME_RANK[currentState.currentRegime];
const requiredDays = isDowngrade ? 2 : 3;
// Replace the hardcoded `>= 3` check with `>= requiredDays`
```

**5c. Historical regime for backtest:**
The current `computeHistoricalRegimeScores()` in `engine.ts` uses a simplified SMA200-only classification (3 levels: 90/50/15). For v2.0, add an optional enhanced historical regime function that uses VIX data for the full 5-state classification. This is additive (new export in engine.ts or a helper in regime.ts), not a modification of the existing function.

### 6. Trailing Stops (`portfolio/trailing-stop.ts`) -- NEW FILE

**Architecture:**

```typescript
// portfolio/trailing-stop.ts -- NEW FILE

type TrailingStopType = 'atr' | 'percentage' | 'chandelier';

interface TrailingStopConfig {
  readonly type: TrailingStopType;
  readonly atrMultiplier: number;      // e.g., 2.5x ATR
  readonly percentageTrail: number;    // e.g., 0.08 for 8%
  readonly lookbackBars: number;       // for chandelier exit
}

interface TrailingStopState {
  readonly ticker: string;
  readonly highWaterMark: number;      // highest price since entry
  readonly currentStopPrice: number;   // trailing stop level (only goes up)
  readonly initialStopPrice: number;   // original stop from scorecard
  readonly lastUpdated: string;
}

// Pure function: compute new stop from latest price
function updateTrailingStop(
  current: TrailingStopState,
  latestPrice: number,
  atr: number,
  config: TrailingStopConfig,
): TrailingStopState;

// Pure function: check if stop is hit
function checkTrailingStopHit(
  state: TrailingStopState,
  currentPrice: number,
): { hit: boolean; stopPrice: number; distancePct: number };

// Persistence (same atomic pattern as portfolio state)
function readTrailingStops(path: string): Promise<readonly TrailingStopState[]>;
function writeTrailingStops(path: string, stops: readonly TrailingStopState[]): Promise<void>;
```

**Integration with `risk.ts` (minimal change):**

```typescript
// risk.ts additions:
// 1. Import checkTrailingStopHit from './trailing-stop.js'
// 2. Add checkTrailingStops() function that iterates positions
// 3. Add to checkAllRiskLimits() return array:
//    ...checkTrailingStops(trailingStopStates, prices)
// Existing 8 risk checks untouched -- trailing stop becomes rule #9
```

**State persistence:** New file `state/trailing-stops.json` following the same pattern as other state files. Uses `writeFileAtomic` via the existing `writeJsonFile` utility.

**CLI integration:**
- `record-trade BUY`: Initializes trailing stop state from scorecard's stop-loss price
- `record-trade SELL`: Removes trailing stop state for that ticker
- `fetch-prices`: Updates trailing stop high-water marks for all positions
- `risk-check`: Includes trailing stop proximity warnings (< 2% distance)
- New `trailing-status` command: Shows all trailing stop levels

### 7. Fundamental Extensions (MODIFY `analysis/fundamental.ts`)

**Three additions to the existing 224 LOC file:**

**7a. FCF Yield in valuation score:**
Currently `computeValuationScore()` uses P/E, P/B, P/FCF. Add FCF Yield (FCF/MarketCap) as a cross-check. FMP's `priceToFreeCashFlowsRatio` is already fetched -- compute its inverse for yield.

**7b. Sector-adjusted P/E:**
Current P/E thresholds are absolute (< 15 = good). Tech stocks routinely trade at 30x. Add sector median lookup and score relative to sector median instead of absolute.

**7c. Insider signal in scorecard (advisory):**
Already built in v1.1 as `InsiderActivity` in scorecard. v2.0 adds it as a composite component at 0 weight initially, with config to enable a small weight (e.g., 0.05) once validated.

**Impact:** All changes are within `fundamental.ts` scoring functions. Return types unchanged. FundamentalScore interface may gain optional sub-fields but total is still 0-100.

### 8. Alerting & Monitoring (`src/alerting/`) -- NEW MODULE

**Why new module:** Alerting is cross-cutting -- fires from risk checks, regime changes, stop proximity, and price movements. A separate module with a clean interface keeps concerns separated and prevents alerting failures from affecting trading operations.

**File structure:**

```
src/alerting/
  types.ts       -- Alert, AlertChannel, AlertConfig interfaces
  webhook.ts     -- Discord/Telegram HTTP POST via native fetch()
  formatter.ts   -- Format alerts per channel (Discord embeds, Telegram markdown)
  logger.ts      -- Pino structured logging setup
  index.ts       -- sendAlert() orchestrator
```

```typescript
// alerting/types.ts
type AlertSeverity = 'info' | 'warning' | 'critical';
type AlertChannel = 'discord' | 'telegram' | 'log';

interface Alert {
  readonly severity: AlertSeverity;
  readonly title: string;
  readonly message: string;
  readonly data?: Record<string, unknown>;
  readonly timestamp: string;
}

interface AlertConfig {
  readonly enabled: boolean;
  readonly channels: readonly AlertChannel[];
  readonly discordWebhookUrl?: string;
  readonly telegramBotToken?: string;
  readonly telegramChatId?: string;
  readonly minSeverity: AlertSeverity;
}
```

**Critical design: best-effort, never-throw:**
```typescript
// alerting/index.ts
export async function sendAlert(alert: Alert, config: AlertConfig): Promise<void> {
  if (!config.enabled) return;
  // Each channel wrapped in try-catch, failures logged, never thrown
  // Same pattern as journal hooks: alerting failure must NEVER block trading
}
```

**Integration points in CLI:**
- `risk-check`: Alert on any failed rule (severity: critical)
- `analyze-regime`: Alert on regime transition (severity: warning)
- `fetch-prices`: Alert when trailing stop within 2% (severity: warning)
- `record-trade`: Alert on trade execution (severity: info)

**Dependencies:** `pino` for structured logging (replaces console.log in new code). Native `fetch()` for webhooks (no axios/got needed -- Node 18+ built-in).

---

## Data Flow: Complete v2.0 Pipeline

### Backtest pipeline (new):
```
                    OHLCV Data (yahoo/history-cache)
                           |
                    +------+------+
                    |             |
              engine.ts     walk-forward.ts
            (DailySignal[])  (train/test splits)
                    |             |
                    v             v
             simulator.ts    optimizer.ts
           (virtual P&L)    (param sweep)
                    |             |
                    v             v
              SimResult     OptimizationResult
                    |             |
                    +------+------+
                           |
                     report.ts (extended)
                     formatSimReport()
                     formatWalkForwardReport()
                     formatOptimizationReport()
```

### Live scoring pipeline (enhanced):
```
CLI command (score-idea)
  -> analyzeTechnical()       [analysis/technical.ts -- unchanged]
  -> analyzeFundamental()     [analysis/fundamental.ts -- FCF yield, sector PE]
  -> analyzeSentiment()       [analysis/sentiment.ts -- now with AFINN NLP]
  -> analyzeInsiderActivity() [analysis/insider.ts -- unchanged from v1.1]
  -> buildScorecard()         [decision/scorecard.ts -- unchanged]
  -> checkAllRiskLimits()     [portfolio/risk.ts -- now with trailing stops]
  -> sendAlert()              [alerting/ -- new, on violations]
```

---

## Component Boundaries

| Component | Responsibility | Communicates With |
|-----------|---------------|-------------------|
| `backtest/engine.ts` | Signal replay (OHLCV -> DailySignal[]) | technical.ts, indicators.ts |
| `backtest/simulator.ts` (NEW) | Virtual portfolio P&L from signals | engine.ts output, scoring.ts sizing |
| `backtest/walk-forward.ts` (NEW) | Train/test window splitting | engine.ts, simulator.ts |
| `backtest/optimizer.ts` (NEW) | Parameter sweep over backtest | engine.ts, simulator.ts, walk-forward.ts |
| `backtest/report.ts` | Format all backtest results to text | All backtest modules (read-only) |
| `analysis/sentiment-nlp.ts` (NEW) | AFINN-165 NLP scoring with decay | `sentiment` npm package |
| `analysis/sentiment.ts` | Orchestrate sentiment analysis | sentiment-nlp.ts (swap), finnhub.ts |
| `analysis/regime.ts` | 5-state regime, hysteresis | yahoo.ts, universe data |
| `analysis/fundamental.ts` | Quality/growth/valuation scoring | fmp.ts, yahoo-fundamentals.ts |
| `analysis/technical.ts` | 5 patterns, injectable thresholds | indicators.ts |
| `portfolio/trailing-stop.ts` (NEW) | Track and check trailing stops | state/ files |
| `portfolio/risk.ts` | 9 risk rules (becomes 10) | trailing-stop.ts, state/ files |
| `alerting/` (NEW module) | Cross-cutting notifications | webhooks, pino logger |
| `cli.ts` | Command orchestration | All modules |

---

## Patterns to Follow

### Pattern 1: Pure function composition (continue existing pattern)
**What:** Analysis and backtest modules are pure functions consuming data and returning frozen results.
**When:** All new backtest modules (simulator, walk-forward, optimizer).
**Example:** `simulatePortfolio(signals, config) -> SimResult` -- no side effects, no I/O.

### Pattern 2: Optional parameter overrides for backward compatibility
**What:** Add optional `overrides` parameter to existing functions rather than changing signatures.
**When:** Making pattern thresholds and scoring weights injectable for optimizer.
**Example:**
```typescript
// Before: analyzeTechnical(ticker, ohlcv)
// After:  analyzeTechnical(ticker, ohlcv, thresholdOverrides?)
// All existing callers unchanged -- no overrides means current behavior.
```

### Pattern 3: State file per concern
**What:** Each new stateful feature gets its own JSON file under `state/`.
**When:** Trailing stops, optimizer results.
**Files:** `state/trailing-stops.json`, `state/last-optimization.json`.

### Pattern 4: Report module as formatter, not computer
**What:** `report.ts` formats pre-computed results into human-readable strings. It does not compute statistics -- that happens in simulator.ts and walk-forward.ts.
**When:** All new report formatting functions.

### Pattern 5: Best-effort hooks for non-critical operations
**What:** Alerting, journal writes, and logging must never block or throw from the critical path.
**When:** All alerting integration, pino logger setup.
**Existing precedent:** Journal hooks in `cli.ts` already follow this pattern.

---

## Anti-Patterns to Avoid

### Anti-Pattern 1: Merging simulator into engine.ts
**What:** Adding portfolio state tracking to the existing signal replay engine.
**Why bad:** engine.ts is pure (signals in, signals out). Adding mutable portfolio state breaks its testability and composability. Walk-forward and optimizer both need to call engine.ts independently of simulation.
**Instead:** Keep engine.ts as signal generator. simulator.ts consumes signals as a separate layer.

### Anti-Pattern 2: Global mutable state for trailing stops
**What:** Storing trailing stop state in a module-level variable or singleton.
**Why bad:** Breaks testability, creates hidden coupling, makes parallel operations impossible.
**Instead:** Persist in `state/trailing-stops.json` using the same atomic read/write pattern as `state/portfolio.json`. Pass state explicitly to all functions.

### Anti-Pattern 3: Modifying SentimentResult interface
**What:** Changing the `SentimentResult` type to add NLP-specific fields.
**Why bad:** Every consumer of SentimentResult (scorecard.ts, cli.ts, 15+ tests) would need updating.
**Instead:** Keep the interface identical. NLP details are internal to sentiment-nlp.ts. If additional data is needed later, add optional fields only.

### Anti-Pattern 4: Optimizer auto-writing to config.json
**What:** Having the optimizer write best parameters directly to the config file.
**Why bad:** Optimizer results need human review before adoption. Auto-writing risks overfitting to historical data.
**Instead:** Optimizer outputs a report with recommended params and an overfit warning. Human reviews and manually updates config.json.

### Anti-Pattern 5: Alerting that throws on webhook failure
**What:** Making `sendAlert()` throw when Discord/Telegram is unreachable.
**Why bad:** Alerting failure must never block trading operations.
**Instead:** Log errors via Pino, return void, never throw. Same design as journal hooks.

### Anti-Pattern 6: Duplicating scoring logic for backtest
**What:** Creating a separate "backtest version" of `computeCompositeScore` or `computeTechnicalScore`.
**Why bad:** Logic drift -- bug fixes in one version don't propagate to the other.
**Instead:** Feed overrides to the same functions via optional parameters. Single source of truth for all scoring.

---

## Suggested Build Order (dependency-driven)

The build order is driven by strict dependencies between features:

```
Phase 1: Portfolio Simulator (backtest/simulator.ts)
  Dependencies: None (consumes existing DailySignal[])
  Unlocks: Walk-forward, optimizer, pattern calibration
  Estimated: ~300 LOC production + ~500 LOC tests

Phase 2: Walk-Forward (backtest/walk-forward.ts)
  Dependencies: Phase 1 (simulator)
  Unlocks: Optimizer, proper OOS validation
  Estimated: ~250 LOC production + ~400 LOC tests

Phase 3: Pattern Calibration (technical.ts threshold injection)
  Dependencies: Phase 1 (needs simulator to measure impact)
  Unlocks: Optimizer can sweep pattern params
  Estimated: ~100 LOC changes + ~200 LOC tests

Phase 4: Parameter Optimizer (backtest/optimizer.ts)
  Dependencies: Phases 1 + 2 + 3 (needs all three)
  Unlocks: Data-driven scoring weight optimization
  Estimated: ~350 LOC production + ~400 LOC tests

Phase 5: Sentiment NLP Upgrade (analysis/sentiment-nlp.ts)
  Dependencies: None (independent of backtest pipeline)
  CAN PARALLELIZE with Phases 1-4
  Estimated: ~200 LOC production + ~300 LOC tests

Phase 6: Regime Improvements (analysis/regime.ts)
  Dependencies: None (but Phase 2 needed to validate via WF)
  CAN PARALLELIZE with Phase 5
  Estimated: ~150 LOC changes + ~250 LOC tests

Phase 7: Risk Engine Upgrades (portfolio/trailing-stop.ts + fundamental.ts)
  Dependencies: None (independent risk/fundamental features)
  CAN PARALLELIZE with Phases 5-6
  Estimated: ~400 LOC production + ~500 LOC tests

Phase 8: Alerting & Monitoring (src/alerting/)
  Dependencies: Phases 5-7 should be complete (alert on all new features)
  Final integration phase
  Estimated: ~400 LOC production + ~300 LOC tests
```

**Parallelism opportunities:**
- Phases 5, 6, 7 are fully independent and can be built simultaneously
- Phases 1-4 are strictly sequential (each builds on the prior)
- Phase 8 is the integration/polish phase after all feature modules exist

**Total estimated v2.0 addition:** ~2,150 LOC production + ~2,850 LOC tests

---

## Config Schema Extensions

All new config sections use `.default({})` ensuring full backward compatibility:

```typescript
// Additions to ConfigSchema in src/config/schema.ts

backtest: z.object({
  defaultTrainDays: z.number().default(504),
  defaultTestDays: z.number().default(63),
  slippageBps: z.number().default(10),
  commissionPerTrade: z.number().default(0.99),
  goThreshold: z.number().default(65),
  exitThreshold: z.number().default(40),
  maxPositions: z.number().default(5),
}).default({}),

alerting: z.object({
  enabled: z.boolean().default(false),
  channels: z.array(z.enum(['discord', 'telegram', 'log'])).default(['log']),
  discordWebhookUrl: z.string().optional(),
  telegramBotToken: z.string().optional(),
  telegramChatId: z.string().optional(),
  minSeverity: z.enum(['info', 'warning', 'critical']).default('warning'),
}).default({}),

trailingStop: z.object({
  type: z.enum(['atr', 'percentage', 'chandelier']).default('atr'),
  atrMultiplier: z.number().default(2.5),
  percentageTrail: z.number().default(0.08),
}).default({}),

sentimentNlp: z.object({
  temporalDecayHalfLifeDays: z.number().default(3),
  earningsSurpriseBoost: z.number().default(20),
}).default({}),
```

---

## CLI Command Extensions

| New Command | Phase | Description |
|-------------|-------|-------------|
| `simulate <ticker>` | 1 | Run portfolio simulation on historical signals |
| `walk-forward <ticker>` | 2 | Run walk-forward analysis with train/test splits |
| `optimize <ticker>` | 4 | Run parameter sweep, report best params |
| `trailing-status` | 7 | Show trailing stop levels for all positions |
| `alert-test` | 8 | Send test alert to configured channels |

All 18 existing commands remain unchanged -- zero breaking changes.

---

## Modified File Impact Matrix

| Existing File | Modification | Risk Level |
|---------------|-------------|------------|
| `cli.ts` | Add 5 new commands, wire new modules | Low -- additive |
| `config/schema.ts` | Add 4 optional config sections | Low -- all have defaults |
| `analysis/sentiment.ts` | Swap `scoreSentiment()` call to NLP version | Medium -- core scoring change |
| `analysis/regime.ts` | Hysteresis + breadth source change | Medium -- affects regime timing |
| `analysis/technical.ts` | Make thresholds injectable (optional param) | Low -- backward compatible |
| `analysis/fundamental.ts` | Add FCF yield, sector-adjusted PE | Low -- additive scoring |
| `portfolio/risk.ts` | Add trailing stop to checkAllRiskLimits() | Low -- additive rule |
| `backtest/engine.ts` | Add optional weight overrides to replayTechnical() | Low -- backward compatible |
| `backtest/types.ts` | Add SimConfig, WalkForwardConfig, OptConfig types | Low -- additive |

**Files NOT modified (stability guarantee):**
- `portfolio/state.ts` -- portfolio state format unchanged
- `portfolio/execution.ts` -- trade execution unchanged
- `portfolio/nav.ts` -- NAV calculation unchanged
- `decision/scorecard.ts` -- scorecard builder unchanged
- `decision/scoring.ts` -- composite scoring unchanged (weights via config)
- `data/yahoo.ts` -- data fetching unchanged
- `data/cache.ts` -- caching unchanged
- All existing test files -- no test modifications required

---

## Scalability Considerations

| Concern | Current System | After v2.0 |
|---------|---------------|------------|
| Backtest (1 ticker, 3yr) | ~5s (signal replay) | ~15s (+ simulation + WF) |
| Optimizer (1 ticker, 100 combos) | N/A | ~25min (100 x 15s per combo) |
| Trailing stop state | N/A | ~1 KB (5 positions) |
| Alerting latency | N/A | <500ms per webhook call |
| NLP sentiment per headline | ~0.1ms (keyword match) | ~0.5ms (AFINN lookup) |
| cli.ts size | 1076 LOC | ~1300 LOC (needs monitoring) |

The optimizer is the only computationally expensive operation. For 100+ combinations, consider:
- Parallel ticker processing (different tickers run independently)
- Coarser step sizes for initial sweep, then refine around best area
- Caching intermediate results (same OHLCV data, different params)

---

## Sources

- [sentiment npm package (AFINN-165)](https://www.npmjs.com/package/sentiment) -- 800k+ weekly downloads, custom word injection support
- [afinn.ts TypeScript port](https://github.com/cmpadden/afinn.ts) -- Alternative considered, lower adoption
- [Walk-Forward Optimization methodology (QuantInsti)](https://blog.quantinsti.com/walk-forward-optimization-introduction/) -- WFO implementation patterns
- [Walk Forward Optimization (Wikipedia)](https://en.wikipedia.org/wiki/Walk_forward_optimization) -- Formal definition, limitations
- [Walk Forward Analysis deep dive (PyQuant News)](https://www.pyquantnews.com/free-python-resources/the-future-of-backtesting-a-deep-dive-into-walk-forward-analysis) -- Practical implementation
- [Walk Forward vs Train-Test Split](https://abouttrading.substack.com/p/walk-forward-validation-vs-train) -- When to use each approach

---
*Architecture research for: Opus Trading v2.0 "Smarter Trading Engine"*
*Researched: 2026-03-16*
