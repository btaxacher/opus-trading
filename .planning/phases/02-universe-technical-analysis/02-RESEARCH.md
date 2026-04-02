# Phase 2: Universe & Technical Analysis - Research

**Researched:** 2026-03-15
**Domain:** Stock universe filtering, technical indicator computation, setup pattern detection
**Confidence:** HIGH

## Summary

Phase 2 implements two distinct but related modules: (1) a universe filter that reads a static JSON stock list and applies market cap and volume thresholds, producing a tradeable universe of 50-100 stocks with 5 wildcard slots; and (2) a technical analysis engine that computes SMA(20/50/200), RSI(14), MACD(12,26,9), ATR(14), detects setup patterns, and outputs a technical score (0-100) with entry/stop/target levels.

The user has decided to use pure TypeScript computation for all indicators (no external TA library). This is a sound decision -- SMA, RSI, MACD, and ATR are well-defined mathematical formulas that do not justify a dependency. The indicators module becomes the most testable code in the system since every function is a pure transform from OHLCV arrays to numbers.

**Primary recommendation:** Build `src/analysis/indicators.ts` as pure stateless functions over OHLCV arrays, `src/analysis/technical.ts` for scoring/patterns, and `src/analysis/universe.ts` for filtering. Each function takes data in, returns frozen results out. All computation is deterministic and testable without mocks.

<user_constraints>

## User Constraints (from CONTEXT.md)

### Locked Decisions
- Static JSON file with Scalable Capital-available tickers, sector, market cap, exchange
- Filter: Market Cap > 5 Mrd EUR, Avg Volume > 500K
- Refreshed manually (edit JSON) -- no scraping needed for MVP
- 5 wildcard slots stored in separate section of same file with rationale field
- SMA(20, 50, 200), RSI(14), MACD(12,26,9), ATR(14) -- all computed from cached Yahoo OHLCV data
- Pure TypeScript computation, no external TA library
- 4 patterns equally weighted: Pullback-to-SMA, Breakout, Mean-Reversion, Gap-and-Go
- Each pattern outputs confidence level and specific entry/stop/target levels
- Pattern-dependent stop placement (ATR-based): typically 1.5-2x ATR below entry
- Target based on R:R minimum 2:1
- Technical score formula: Trend alignment 30pts, Momentum 25pts, Setup quality 30pts, Risk/Reward 15pts
- `opus universe` -- compact table output
- `opus score-idea AAPL` -- detailed scorecard output

### Claude's Discretion
- Exact pattern detection thresholds (e.g., how close to SMA for "pullback")
- ATR multiplier fine-tuning for stop/target per pattern
- Universe JSON file structure and initial stock selection
- Output formatting details (colors, alignment, separators)

### Deferred Ideas (OUT OF SCOPE)
None -- discussion stayed within phase scope

</user_constraints>

<phase_requirements>

## Phase Requirements

| ID | Description | Research Support |
|----|-------------|-----------------|
| UNIV-01 | System filtert handelbares Aktienuniversum aus statischer Scalable-Capital-Liste (Market Cap > 5 Mrd, Avg Volume > 500K) | Universe module reads `data/universe.json`, applies threshold filters, returns filtered list |
| UNIV-02 | Universe enthaelt 50-100 Aktien mit Ticker, Sektor, Market Cap, Exchange | Static JSON schema includes all four fields; filter produces subset |
| UNIV-03 | 5 Wildcard-Slots fuer begruendete Ausnahmen unter den Filterschwellen | Same JSON file with `wildcards` array section, each entry has rationale field |
| TECH-01 | System berechnet SMA(20,50,200), RSI(14), MACD, ATR(14) fuer jede Aktie | Pure TS indicator functions over OHLCV arrays; formulas documented below |
| TECH-02 | System erkennt Setup-Patterns: Pullback-to-SMA, Breakout, Mean-Reversion, Gap-and-Go | Pattern detection functions with documented thresholds |
| TECH-03 | System generiert Technical Score (0-100) mit Entry, Stop, Target-Preisen | Composite scorer using weighted formula (30+25+30+15) |
| TECH-04 | System berechnet Risk/Reward Ratio basierend auf Stop und Target | R:R = (target - entry) / (entry - stop), minimum 2:1 for full points |

</phase_requirements>

## Standard Stack

### Core
| Library | Version | Purpose | Why Standard |
|---------|---------|---------|--------------|
| TypeScript | 5.7+ | All computation code | Already in project |
| Zod | 3.24+ | Schema validation for universe JSON and indicator outputs | Already in project, boundary validation pattern |
| vitest | 3.0+ | Unit tests for pure indicator functions | Already in project |

### Supporting
| Library | Version | Purpose | When to Use |
|---------|---------|---------|-------------|
| yahoo-finance2 | 3.13+ | OHLCV data source (already exists) | Fetching price data for indicator computation |
| commander | 14.0+ | CLI commands (already exists) | `universe` and `score-idea` commands |

### Alternatives Considered
| Instead of | Could Use | Tradeoff |
|------------|-----------|----------|
| Pure TS indicators | technicalindicators npm | User explicitly chose pure TS; indicators are simple math; no dependency needed |
| Static JSON universe | Web scraping Scalable Capital | User explicitly chose static JSON; scraping is fragile and unnecessary for MVP |

**Installation:**
No new dependencies needed. All libraries already installed.

## Architecture Patterns

### Recommended Project Structure
```
src/
  analysis/
    indicators.ts      # Pure functions: SMA, RSI, MACD, ATR
    technical.ts        # Score computation, pattern detection, entry/stop/target
    universe.ts         # Universe loading, filtering, wildcard handling
    types.ts            # Zod schemas and types for analysis module
data/
  universe.json         # Static stock list with wildcards
tests/
  analysis/
    indicators.test.ts  # Unit tests for each indicator (pure math, no mocks)
    technical.test.ts   # Score computation and pattern detection tests
    universe.test.ts    # Universe filtering tests
```

### Pattern 1: Pure Indicator Functions
**What:** Each indicator is a pure function: `OHLCV[] -> number | number[]`
**When to use:** All indicator computations
**Example:**
```typescript
// Pure function - no side effects, no state, fully testable
export function computeSMA(closes: readonly number[], period: number): readonly number[] {
  if (closes.length < period) return [];
  const result: number[] = [];
  for (let i = period - 1; i < closes.length; i++) {
    let sum = 0;
    for (let j = i - period + 1; j <= i; j++) {
      sum += closes[j];
    }
    result.push(sum / period);
  }
  return result;
}
```

### Pattern 2: Immutable Result Objects
**What:** All analysis functions return `Object.freeze()` results matching the Phase 1 pattern
**When to use:** Any function returning structured results
**Example:**
```typescript
export interface TechnicalResult {
  readonly ticker: string;
  readonly indicators: IndicatorValues;
  readonly patterns: readonly DetectedPattern[];
  readonly score: TechnicalScore;
  readonly entry: number;
  readonly stopLoss: number;
  readonly target: number;
  readonly riskRewardRatio: number;
}
```

### Pattern 3: Zod Schema at Boundary
**What:** Universe JSON is validated with Zod on load, but internal computation uses plain types
**When to use:** `loadUniverse()` parses and validates the JSON file; indicator functions work with already-validated OHLCV data

### Anti-Patterns to Avoid
- **Stateful indicator classes:** Do NOT create OOP indicator objects with internal state. Use pure functions.
- **Computing indicators one-by-one per API call:** Compute ALL indicators for a ticker in one pass from the same OHLCV dataset fetched once via the existing `fetchDailyOHLCV`.
- **Hardcoded thresholds scattered in code:** Collect pattern detection thresholds in a dedicated constants object for easy tuning.

## Don't Hand-Roll

| Problem | Don't Build | Use Instead | Why |
|---------|-------------|-------------|-----|
| OHLCV data fetching | Custom HTTP fetcher | Existing `fetchDailyOHLCV()` | Already built, cached, Zod-validated |
| File caching | Custom cache | Existing `getCached()` | Already built with TTL support |
| CLI command wiring | Manual arg parsing | Existing Commander setup + stubCommand replacement | Pattern established in Phase 1 |
| Atomic file writes | Manual write | Existing `write-file-atomic` | Already a dependency |

**Key insight:** Phase 2 consumes Phase 1 infrastructure. The only new code is pure computation (indicators, patterns, scoring) and data (universe JSON). No new I/O patterns needed.

## Common Pitfalls

### Pitfall 1: Off-by-one in indicator lookback periods
**What goes wrong:** SMA(20) computed with 19 data points, or RSI starting at wrong index
**Why it happens:** Indicator formulas use different indexing conventions
**How to avoid:** Each indicator function must validate `data.length >= period` and return empty/null for insufficient data. Write tests with known reference values.
**Warning signs:** Indicator values differ from TradingView/Yahoo Finance by more than rounding error

### Pitfall 2: RSI Wilder smoothing vs simple average
**What goes wrong:** RSI values differ from industry standard because simple average is used instead of Wilder's smoothing (exponential)
**Why it happens:** The first RSI period uses simple average, subsequent periods use `prevAvg * (period-1) + current) / period`
**How to avoid:** Use Wilder's smoothing method (also called Modified Moving Average). First period: simple average of gains/losses. Subsequent: `(prevAvg * 13 + currentGainOrLoss) / 14` for RSI(14).
**Warning signs:** RSI values diverge significantly from TradingView reference

### Pitfall 3: MACD signal line calculation
**What goes wrong:** MACD signal line uses wrong EMA period or starts from wrong point
**Why it happens:** MACD has three components: MACD line (EMA12 - EMA26), Signal line (EMA9 of MACD), Histogram (MACD - Signal)
**How to avoid:** Compute EMA12 and EMA26 first, then MACD line, then EMA9 of the MACD line values. EMA multiplier = 2/(period+1).
**Warning signs:** Signal line values don't track MACD line smoothly

### Pitfall 4: Pattern detection over-triggering
**What goes wrong:** Every stock shows every pattern because thresholds are too loose
**Why it happens:** Not enough constraints on what constitutes a valid pattern
**How to avoid:** Use multiple confirmation criteria per pattern (see Code Examples section). Each pattern should trigger on roughly 10-20% of stocks, not 80%.
**Warning signs:** `opus score-idea` shows all 4 patterns detected for most stocks

### Pitfall 5: Division by zero in R:R calculation
**What goes wrong:** Entry equals stop-loss, causing division by zero
**Why it happens:** ATR is zero (no price movement) or entry/stop computed identically
**How to avoid:** Guard against zero ATR (return NaN or skip pattern). Always validate `entry !== stopLoss` before R:R computation.
**Warning signs:** NaN or Infinity in output

## Code Examples

### Indicator Formulas (verified against standard definitions)

#### SMA (Simple Moving Average)
```typescript
// SMA(period) = sum of last N closes / N
export function computeSMA(closes: readonly number[], period: number): readonly number[] {
  if (closes.length < period) return [];
  const result: number[] = [];
  let sum = 0;
  // Initial window
  for (let i = 0; i < period; i++) sum += closes[i];
  result.push(sum / period);
  // Slide window
  for (let i = period; i < closes.length; i++) {
    sum += closes[i] - closes[i - period];
    result.push(sum / period);
  }
  return result;
}
```

#### EMA (Exponential Moving Average) -- needed for MACD
```typescript
// EMA multiplier = 2 / (period + 1)
export function computeEMA(values: readonly number[], period: number): readonly number[] {
  if (values.length < period) return [];
  const multiplier = 2 / (period + 1);
  const result: number[] = [];
  // Seed with SMA of first 'period' values
  let sum = 0;
  for (let i = 0; i < period; i++) sum += values[i];
  let ema = sum / period;
  result.push(ema);
  for (let i = period; i < values.length; i++) {
    ema = (values[i] - ema) * multiplier + ema;
    result.push(ema);
  }
  return result;
}
```

#### RSI (Relative Strength Index) with Wilder Smoothing
```typescript
// RSI(14): Uses Wilder's smoothing (Modified Moving Average)
export function computeRSI(closes: readonly number[], period: number): readonly number[] {
  if (closes.length < period + 1) return [];
  const result: number[] = [];
  let avgGain = 0;
  let avgLoss = 0;
  // First period: simple average
  for (let i = 1; i <= period; i++) {
    const change = closes[i] - closes[i - 1];
    if (change > 0) avgGain += change;
    else avgLoss += Math.abs(change);
  }
  avgGain /= period;
  avgLoss /= period;
  const firstRS = avgLoss === 0 ? 100 : avgGain / avgLoss;
  result.push(avgLoss === 0 ? 100 : 100 - 100 / (1 + firstRS));
  // Subsequent: Wilder smoothing
  for (let i = period + 1; i < closes.length; i++) {
    const change = closes[i] - closes[i - 1];
    const gain = change > 0 ? change : 0;
    const loss = change < 0 ? Math.abs(change) : 0;
    avgGain = (avgGain * (period - 1) + gain) / period;
    avgLoss = (avgLoss * (period - 1) + loss) / period;
    const rs = avgLoss === 0 ? 100 : avgGain / avgLoss;
    result.push(avgLoss === 0 ? 100 : 100 - 100 / (1 + rs));
  }
  return result;
}
```

#### ATR (Average True Range)
```typescript
// ATR(14): True Range = max(high-low, |high-prevClose|, |low-prevClose|)
// Uses Wilder smoothing same as RSI
export function computeATR(
  highs: readonly number[],
  lows: readonly number[],
  closes: readonly number[],
  period: number,
): readonly number[] {
  if (highs.length < period + 1) return [];
  const trueRanges: number[] = [];
  for (let i = 1; i < highs.length; i++) {
    const tr = Math.max(
      highs[i] - lows[i],
      Math.abs(highs[i] - closes[i - 1]),
      Math.abs(lows[i] - closes[i - 1]),
    );
    trueRanges.push(tr);
  }
  // First ATR: simple average of first 'period' TRs
  let atr = 0;
  for (let i = 0; i < period; i++) atr += trueRanges[i];
  atr /= period;
  const result: number[] = [atr];
  // Subsequent: Wilder smoothing
  for (let i = period; i < trueRanges.length; i++) {
    atr = (atr * (period - 1) + trueRanges[i]) / period;
    result.push(atr);
  }
  return result;
}
```

#### MACD (Moving Average Convergence Divergence)
```typescript
export interface MACDResult {
  readonly macdLine: readonly number[];
  readonly signalLine: readonly number[];
  readonly histogram: readonly number[];
}

// MACD(12,26,9): macdLine = EMA12 - EMA26, signalLine = EMA9(macdLine)
export function computeMACD(
  closes: readonly number[],
  fastPeriod = 12,
  slowPeriod = 26,
  signalPeriod = 9,
): MACDResult {
  const emaFast = computeEMA(closes, fastPeriod);
  const emaSlow = computeEMA(closes, slowPeriod);
  // Align: emaSlow starts later, so trim emaFast
  const offset = slowPeriod - fastPeriod;
  const macdLine: number[] = [];
  for (let i = 0; i < emaSlow.length; i++) {
    macdLine.push(emaFast[i + offset] - emaSlow[i]);
  }
  const signalLine = computeEMA(macdLine, signalPeriod);
  const sigOffset = signalPeriod - 1;
  const histogram: number[] = [];
  for (let i = 0; i < signalLine.length; i++) {
    histogram.push(macdLine[i + sigOffset] - signalLine[i]);
  }
  return { macdLine, signalLine, histogram };
}
```

### Pattern Detection Thresholds (Claude's Discretion)

Recommended thresholds based on standard trading practice:

```typescript
export const PATTERN_THRESHOLDS = {
  pullbackToSMA: {
    // Price within 1.5% of SMA20 or SMA50, with SMA20 > SMA50 (uptrend)
    proximityPct: 1.5,
    // RSI between 40-55 (pulled back but not oversold)
    rsiMin: 40,
    rsiMax: 55,
    // ATR multiplier for stop: 1.5x ATR below entry
    stopAtrMultiplier: 1.5,
  },
  breakout: {
    // Price breaks above 20-day high
    lookbackPeriod: 20,
    // Volume > 1.5x average (confirmation)
    volumeMultiplier: 1.5,
    // RSI > 55 (momentum confirmation)
    rsiMin: 55,
    // ATR multiplier for stop: 2x ATR below breakout level
    stopAtrMultiplier: 2.0,
  },
  meanReversion: {
    // RSI < 30 (oversold)
    rsiThreshold: 30,
    // Price > 10% below SMA200 (significant discount)
    discountFromSMA200Pct: 10,
    // ATR multiplier for stop: 2x ATR below entry
    stopAtrMultiplier: 2.0,
  },
  gapAndGo: {
    // Gap up > 2% from previous close
    minGapPct: 2.0,
    // Volume on gap day > 2x average
    volumeMultiplier: 2.0,
    // ATR multiplier for stop: 1.5x ATR below gap low
    stopAtrMultiplier: 1.5,
  },
} as const;
```

### Universe JSON Structure (Claude's Discretion)
```json
{
  "lastUpdated": "2026-03-15",
  "stocks": [
    {
      "ticker": "AAPL",
      "name": "Apple Inc.",
      "sector": "Technology",
      "marketCapBln": 2800,
      "avgVolume": 55000000,
      "exchange": "NASDAQ"
    }
  ],
  "wildcards": [
    {
      "ticker": "PLTR",
      "name": "Palantir Technologies",
      "sector": "Technology",
      "marketCapBln": 4.5,
      "avgVolume": 80000000,
      "exchange": "NYSE",
      "rationale": "High momentum AI play, strong technical setup despite lower market cap"
    }
  ]
}
```

### Technical Score Breakdown
```typescript
export interface TechnicalScore {
  readonly total: number;           // 0-100
  readonly trendAlignment: number;  // 0-30
  readonly momentum: number;        // 0-25
  readonly setupQuality: number;    // 0-30
  readonly riskReward: number;      // 0-15
}

// Trend Alignment (30 points):
// - SMA20 > SMA50 > SMA200 (bullish stack): 30 pts
// - SMA20 > SMA50, price > SMA200: 20 pts
// - Price > SMA200 only: 10 pts
// - Bearish alignment: 0 pts

// Momentum (25 points):
// - RSI 50-70 (healthy uptrend): 15 pts
// - RSI 30-50 (neutral): 8 pts
// - RSI > 70 or < 30 (extreme): 3 pts
// - MACD above signal line: +10 pts
// - MACD below signal line: +0 pts

// Setup Quality (30 points):
// - Best pattern confidence * 30 (each pattern returns 0.0-1.0 confidence)

// Risk/Reward (15 points):
// - R:R >= 3:1: 15 pts
// - R:R >= 2:1: 10 pts
// - R:R >= 1.5:1: 5 pts
// - R:R < 1.5:1: 0 pts
```

## State of the Art

| Old Approach | Current Approach | When Changed | Impact |
|--------------|------------------|--------------|--------|
| External TA libraries (tulind, talib) | Pure TS for simple indicators | Always valid for SMA/RSI/MACD/ATR | No native bindings, no build issues on Windows |
| Class-based indicator objects | Pure functions over arrays | Functional programming trend | Easier testing, no state management |

**Deprecated/outdated:**
- `node-talib` / `tulind`: Require native compilation, problematic on Windows. Not needed for basic indicators.
- `technicalindicators` npm: Valid library but adds unnecessary dependency for 4 straightforward formulas.

## Open Questions

1. **Initial universe stock selection**
   - What we know: Need 50-100 stocks available on Scalable Capital with Market Cap > 5B EUR, Avg Volume > 500K
   - What's unclear: Exact starting list of tickers
   - Recommendation: Start with well-known large-cap stocks across sectors (US + EU). The file is manually maintained so imperfect initial list is fine. Include ~120 stocks in the raw JSON to filter down to 50-100.

2. **Pattern confidence calibration**
   - What we know: Each pattern returns 0.0-1.0 confidence
   - What's unclear: Whether proposed thresholds produce reasonable distribution across real stocks
   - Recommendation: Implement with proposed thresholds, then validate against a few known stocks (AAPL, MSFT, NVDA). Adjust if all stocks score identically.

## Validation Architecture

### Test Framework
| Property | Value |
|----------|-------|
| Framework | vitest 3.0+ |
| Config file | Implicit (vitest reads from package.json scripts) |
| Quick run command | `npx vitest run tests/analysis/` |
| Full suite command | `npx vitest run` |

### Phase Requirements to Test Map
| Req ID | Behavior | Test Type | Automated Command | File Exists? |
|--------|----------|-----------|-------------------|-------------|
| UNIV-01 | Filter stocks by market cap and volume thresholds | unit | `npx vitest run tests/analysis/universe.test.ts -t "filter"` | No - Wave 0 |
| UNIV-02 | Filtered list contains ticker, sector, market cap, exchange | unit | `npx vitest run tests/analysis/universe.test.ts -t "fields"` | No - Wave 0 |
| UNIV-03 | 5 wildcard slots with rationale bypass filters | unit | `npx vitest run tests/analysis/universe.test.ts -t "wildcard"` | No - Wave 0 |
| TECH-01 | SMA, RSI, MACD, ATR computed correctly | unit | `npx vitest run tests/analysis/indicators.test.ts` | No - Wave 0 |
| TECH-02 | Setup patterns detected with correct thresholds | unit | `npx vitest run tests/analysis/technical.test.ts -t "pattern"` | No - Wave 0 |
| TECH-03 | Technical score 0-100 with entry/stop/target | unit | `npx vitest run tests/analysis/technical.test.ts -t "score"` | No - Wave 0 |
| TECH-04 | Risk/reward ratio computed from stop and target | unit | `npx vitest run tests/analysis/technical.test.ts -t "risk"` | No - Wave 0 |

### Sampling Rate
- **Per task commit:** `npx vitest run tests/analysis/`
- **Per wave merge:** `npx vitest run`
- **Phase gate:** Full suite green before `/gsd:verify-work`

### Wave 0 Gaps
- [ ] `tests/analysis/indicators.test.ts` -- covers TECH-01 (pure math tests with known reference values)
- [ ] `tests/analysis/technical.test.ts` -- covers TECH-02, TECH-03, TECH-04
- [ ] `tests/analysis/universe.test.ts` -- covers UNIV-01, UNIV-02, UNIV-03

## Sources

### Primary (HIGH confidence)
- Existing codebase: `src/data/yahoo.ts`, `src/data/types.ts`, `src/data/cache.ts` -- established patterns for data fetching
- Existing codebase: `src/config/schema.ts` -- Zod schema patterns
- Existing codebase: `tests/portfolio/state.test.ts` -- test patterns with temp dirs and vitest

### Secondary (MEDIUM confidence)
- [TradingSim - 20 Moving Average Pullback Strategy](https://www.tradingsim.com/blog/20-moving-average-pullback) -- pullback detection within 1% of SMA
- [TradeStation - Key Tools for Discovering Pullbacks](https://www.tradestation.com/insights/2021/03/23/key-tools-discovering-pullbacks-in-stock-market/) -- multi-factor pullback confirmation
- Standard indicator formulas (SMA, EMA, RSI, MACD, ATR) verified against [QuantConnect indicator examples](https://www.quantconnect.com/forum/discussion/416/indicator-examples-bb-macd-sma-ema-rsi-atr/)

### Tertiary (LOW confidence)
- Pattern detection thresholds are discretionary recommendations based on common trading practice. Should be validated against real data after implementation.

## Metadata

**Confidence breakdown:**
- Standard stack: HIGH - no new dependencies, all existing
- Architecture: HIGH - pure functions, follows Phase 1 patterns exactly
- Indicator formulas: HIGH - well-defined mathematical formulas, cross-verified
- Pattern detection thresholds: MEDIUM - reasonable defaults but need real-data validation
- Pitfalls: HIGH - common issues with indicator implementations are well-documented

**Research date:** 2026-03-15
**Valid until:** 2026-04-15 (stable domain, no library changes expected)
