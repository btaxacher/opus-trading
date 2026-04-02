# Phase 9: Backtesting - Research

**Researched:** 2026-03-16
**Domain:** Historical data caching, technical scoring replay, backtest reporting
**Confidence:** HIGH

## Summary

Phase 9 implements a backtesting engine that replays technical scoring on historical data. The key constraint is that backtesting uses a **technical-only replay** with reweighted scores (Technical 58% + Regime 42%), explicitly excluding fundamental and sentiment factors. This is NOT a full composite scoring backtest -- the methodology disclosure is mandatory on every output.

The implementation builds on three pillars already in the codebase: (1) `yahoo-finance2` chart API for OHLCV data, (2) `analyzeTechnical()` pure function from `src/analysis/technical.ts`, and (3) the existing cache infrastructure in `src/data/cache.ts`. The main new work is: a bulk historical data downloader (5-year range), a sliding-window replay engine that scores each trading day, and a report generator that computes hit rates, forward returns, and max drawdown by score band.

**Primary recommendation:** Build three modules: `src/data/history-cache.ts` (bulk download + permanent cache), `src/backtest/engine.ts` (pure in-memory replay), `src/backtest/report.ts` (statistics + bias warnings). Add two CLI commands: `cache-history` and `backtest`.

<phase_requirements>
## Phase Requirements

| ID | Description | Research Support |
|----|-------------|-----------------|
| BACK-01 | `cache-history` bulk downloads 5-year OHLCV for all universe tickers | Yahoo Finance `chart()` supports `period1` up to 10+ years; use `data/backtest-cache/` directory with permanent TTL |
| BACK-02 | Historical data cached to `data/backtest-cache/` with permanent TTL | Extend existing `getCached()` with `TTL.PERMANENT = Infinity` or use a dedicated write/read without TTL check |
| BACK-03 | `backtest <ticker> [--from] [--to]` replays technical scoring on historical data | Sliding window over OHLCV array, calling `analyzeTechnical()` with 200-bar lookback at each step |
| BACK-04 | Technical-only replay (Technical 58% + Regime 42%) with methodology disclosure | Reweight composite: `tech * 0.58 + regime * 0.42`. Regime derived from S&P 500 historical data via `classifyRegimeFromSignals()` |
| BACK-05 | Report shows hit rate by score band, average forward return, max drawdown | Bin scores into bands (0-20, 20-40, 40-60, 60-80, 80-100), compute forward N-day return and drawdown per band |
| BACK-06 | Every output includes mandatory survivorship bias warning | Hardcoded warning text appended to every `formatBacktestReport()` output |
| BACK-07 | Backtest runs entirely in memory, never touches `state/portfolio.json` | Engine operates on `readonly OHLCV[]` arrays, returns pure result objects, no file I/O |
</phase_requirements>

## Standard Stack

### Core
| Library | Version | Purpose | Why Standard |
|---------|---------|---------|--------------|
| yahoo-finance2 | ^3.13.2 | Historical OHLCV data (5-year) | Already used; `chart()` supports arbitrary `period1` dates |
| vitest | ^3.0.0 | Test framework | Already the project standard |
| zod | ^3.24.0 | Schema validation for backtest config/results | Already used throughout |
| commander | ^14.0.3 | CLI commands | Already the CLI framework |

### Supporting
| Library | Version | Purpose | When to Use |
|---------|---------|---------|-------------|
| write-file-atomic | ^7.0.1 | Atomic cache writes | Already used; for history cache persistence |

### Alternatives Considered
| Instead of | Could Use | Tradeoff |
|------------|-----------|----------|
| Custom sliding window | backtesting.js | Overkill -- we only replay technical scoring, not full order simulation |
| In-memory only | SQLite/DuckDB | The data fits in memory (~128 tickers * 1260 bars * ~50 bytes = ~8MB); no DB needed |

**Installation:**
No new packages required. All dependencies already in `package.json`.

## Architecture Patterns

### Recommended Project Structure
```
src/
  data/
    history-cache.ts    # Bulk OHLCV download + permanent disk cache
  backtest/
    engine.ts           # Sliding-window replay, pure functions
    report.ts           # Statistics computation + formatting
    types.ts            # BacktestConfig, BacktestResult, ScoreBand types
  cli.ts                # Add cache-history + backtest commands
tests/
  backtest/
    engine.test.ts      # Core replay logic tests
    report.test.ts      # Statistics computation tests
  data/
    history-cache.test.ts  # Cache read/write tests
```

### Pattern 1: Sliding Window Replay
**What:** For each trading day `t` (starting at bar 200), extract the 200-bar lookback window `[t-199..t]`, call `analyzeTechnical(ticker, window)`, record the score. Then measure the forward return at `t+5`, `t+10`, `t+20` days.
**When to use:** Every backtest run.
**Example:**
```typescript
interface DailySignal {
  readonly date: string;
  readonly technicalScore: number;
  readonly regimeScore: number;
  readonly compositeScore: number; // tech * 0.58 + regime * 0.42
  readonly close: number;
}

function replayTechnical(
  ticker: string,
  ohlcv: readonly OHLCV[],
  regimeScores: readonly { date: string; score: number }[],
): readonly DailySignal[] {
  const MIN_LOOKBACK = 200;
  const signals: DailySignal[] = [];

  for (let i = MIN_LOOKBACK; i < ohlcv.length; i++) {
    const window = ohlcv.slice(i - MIN_LOOKBACK, i + 1);
    const result = analyzeTechnical(ticker, window);
    const dateStr = ohlcv[i].date.toISOString().slice(0, 10);
    const regimeEntry = regimeScores.find(r => r.date === dateStr);
    const regScore = regimeEntry?.score ?? 50; // default VOLATILE

    signals.push({
      date: dateStr,
      technicalScore: result.score.total,
      regimeScore: regScore,
      compositeScore: result.score.total * 0.58 + regScore * 0.42,
      close: ohlcv[i].close,
    });
  }
  return signals;
}
```

### Pattern 2: Regime Replay from S&P 500 History
**What:** Pre-compute daily regime scores from historical S&P 500 OHLCV. For each day, check if close > SMA200. Use simplified regime classification (no VIX/yield/breadth in historical context -- only index vs SMA200 available).
**When to use:** Required for the regime component of the backtest composite.
**Example:**
```typescript
function computeHistoricalRegimeScores(
  spyOhlcv: readonly OHLCV[],
): readonly { date: string; score: number }[] {
  const closes = spyOhlcv.map(q => q.close);
  const sma200 = computeSMA(closes, 200);
  const results: { date: string; score: number }[] = [];

  for (let i = 199; i < spyOhlcv.length; i++) {
    const smaIdx = i - 199;
    const aboveSMA200 = closes[i] > sma200[smaIdx];
    // Simplified: above SMA200 = RISK_ON (90), below = RISK_OFF (15)
    // Middle ground: within 2% = VOLATILE (50)
    const pctFromSMA = (closes[i] - sma200[smaIdx]) / sma200[smaIdx];
    let score: number;
    if (pctFromSMA > 0.02) score = 90;      // RISK_ON
    else if (pctFromSMA > -0.02) score = 50; // VOLATILE
    else score = 15;                          // RISK_OFF

    results.push({
      date: spyOhlcv[i].date.toISOString().slice(0, 10),
      score,
    });
  }
  return results;
}
```

### Pattern 3: Score Band Statistics
**What:** Group daily signals by composite score bands, compute forward returns.
**Example:**
```typescript
interface ScoreBand {
  readonly band: string;        // "0-20", "20-40", etc.
  readonly count: number;
  readonly hitRate5d: number;    // % of signals with positive 5-day return
  readonly hitRate10d: number;
  readonly hitRate20d: number;
  readonly avgReturn5d: number;
  readonly avgReturn10d: number;
  readonly avgReturn20d: number;
  readonly maxDrawdown: number;  // worst peak-to-trough within 20d window
}
```

### Anti-Patterns to Avoid
- **Mutating live state:** Backtest MUST NOT import `writePortfolio`, `writeRegimeState`, or any state-writing functions. All state is virtual.
- **Look-ahead bias:** Never use data from `t+1` to compute the signal at `t`. The sliding window must end at `t`, and forward returns are measured separately.
- **Survivorship bias silence:** Every output must include the warning. Tickers in the current universe may not have existed 5 years ago.
- **Full composite scoring:** Do NOT attempt to backtest fundamental or sentiment. FMP/Finnhub have no historical scoring data. The technical-only replay is the honest approach.

## Don't Hand-Roll

| Problem | Don't Build | Use Instead | Why |
|---------|-------------|-------------|-----|
| Technical indicators | Custom SMA/RSI/MACD/ATR | Existing `src/analysis/indicators.ts` | Already tested, 358 tests in suite |
| Technical scoring | Custom pattern detection | Existing `analyzeTechnical()` | Exact same logic as live scoring |
| OHLCV fetching | Custom Yahoo API calls | Existing `yahoo-finance2` chart API | Already wrapped in `src/data/yahoo.ts` |
| Cache infrastructure | Custom file I/O | Extend `src/data/cache.ts` pattern | Same CacheEntry format, just permanent TTL |
| CLI framework | Custom arg parsing | Commander (existing) | Consistent with all other commands |

**Key insight:** The backtest engine's value is in the replay orchestration and statistics. All the scoring logic already exists and is tested.

## Common Pitfalls

### Pitfall 1: Look-Ahead Bias
**What goes wrong:** Using future data in signal computation (e.g., using bar `t+1` close to compute indicators at `t`).
**Why it happens:** Off-by-one errors in sliding window slicing.
**How to avoid:** The window for day `t` is `ohlcv.slice(startIdx, t + 1)` -- inclusive of `t`, nothing beyond. Forward returns measured from `t+1` onward. Test with known data where answer is deterministic.
**Warning signs:** Unrealistically high hit rates (>80%) or returns.

### Pitfall 2: Survivorship Bias
**What goes wrong:** Backtesting only on stocks that survived to today (current universe). Delisted/bankrupt stocks excluded.
**Why it happens:** We only have the current universe; no historical constituent data.
**How to avoid:** Cannot avoid in v1.1 -- hence the mandatory disclosure. The warning text must state: "Results reflect survivorship bias. Tickers that were delisted, merged, or went bankrupt during the test period are excluded."
**Warning signs:** N/A -- this is a known limitation, not a bug.

### Pitfall 3: Yahoo Finance Rate Limiting on Bulk Downloads
**What goes wrong:** Downloading 128 tickers * 5 years in rapid succession causes HTTP 429 errors.
**Why it happens:** Yahoo Finance has undocumented rate limits.
**How to avoid:** Use batch processing with concurrency=3 and a 500ms delay between batches (same pattern as `screenUniverse`). Show progress counter during download.
**Warning signs:** Frequent "Failed to fetch OHLCV" errors during `cache-history`.

### Pitfall 4: Regime Data Alignment
**What goes wrong:** Regime scores and ticker OHLCV dates don't align (weekends, holidays, different exchanges).
**Why it happens:** S&P 500 trades on US holidays when European exchanges might be open, and vice versa.
**How to avoid:** Use "last known" regime score for dates where S&P 500 data is missing. Build a date-indexed map and fall back to the previous available date.
**Warning signs:** Many days with default VOLATILE regime score.

### Pitfall 5: Memory Usage on Full Universe Backtest
**What goes wrong:** Loading 128 tickers * 1260 days of OHLCV into memory simultaneously.
**Why it happens:** Naive implementation loads all data upfront.
**How to avoid:** Process one ticker at a time. Load from disk cache, compute, release. Only aggregate statistics are kept in memory. ~8MB per ticker is fine; 128 * 8MB = 1GB is not.
**Warning signs:** Node.js heap out-of-memory errors.

## Code Examples

### Fetching 5-Year Historical Data
```typescript
// yahoo-finance2 chart() already supports arbitrary period1
async function fetch5YearOHLCV(ticker: string): Promise<ChartResult> {
  const yf = new YahooFinance();
  const fiveYearsAgo = new Date();
  fiveYearsAgo.setFullYear(fiveYearsAgo.getFullYear() - 5);

  const raw = await yf.chart(ticker, {
    period1: fiveYearsAgo,
    interval: '1d',
  });

  const filtered = {
    ...raw,
    quotes: (raw as { quotes: unknown[] }).quotes.filter(
      (q: unknown) => {
        const rec = q as Record<string, unknown>;
        return rec.open != null && rec.close != null;
      },
    ),
  };
  return ChartResultSchema.parse(filtered);
}
```

### Permanent Cache with Existing Pattern
```typescript
// Extend TTL constants
export const TTL = {
  PRICES: 15 * 60 * 1000,
  FUNDAMENTALS: 24 * 60 * 60 * 1000,
  NEWS: 60 * 60 * 1000,
  PERMANENT: Number.MAX_SAFE_INTEGER, // Never expires (~285 million years)
} as const;

// Usage in history-cache.ts
async function cacheHistoricalData(
  ticker: string,
  cacheDir: string,
): Promise<ChartResult> {
  const cacheKey = `history-5y-${ticker}`;
  return getCached(cacheDir, cacheKey, TTL.PERMANENT, async () => {
    return fetch5YearOHLCV(ticker);
  });
}
```

### Backtest CLI Command Pattern
```typescript
program
  .command('backtest')
  .description('Replay technical scoring on historical data')
  .argument('<ticker>', 'Ticker symbol to backtest')
  .option('--from <date>', 'Start date (YYYY-MM-DD)', '2021-01-01')
  .option('--to <date>', 'End date (YYYY-MM-DD)')
  .action(async (ticker: string, opts: { from: string; to?: string }) => {
    // 1. Load cached historical data (or fetch if not cached)
    // 2. Load S&P 500 historical data for regime
    // 3. Run replay engine (pure, in-memory)
    // 4. Compute band statistics
    // 5. Format and print with mandatory bias warning
  });
```

### Mandatory Bias Warning Text
```typescript
const BIAS_WARNING = `
--- METHODOLOGY DISCLOSURE ---
This backtest uses TECHNICAL-ONLY replay (Technical 58% + Regime 42%).
It does NOT include fundamental analysis, sentiment analysis, or insider signals.
Live scoring uses all 4 factors (Tech 35% + Fundamental 30% + Regime 25% + Sentiment 10%).
Results are NOT directly comparable to live composite scores.

--- SURVIVORSHIP BIAS WARNING ---
This analysis only includes tickers in the CURRENT investment universe.
Stocks that were delisted, merged, acquired, or went bankrupt during the
test period are excluded. This systematically overstates historical returns.

--- NOT INVESTMENT ADVICE ---
Past performance does not predict future results.
`;
```

## State of the Art

| Old Approach | Current Approach | When Changed | Impact |
|--------------|------------------|--------------|--------|
| Backtest all 4 factors | Technical-only replay | Design decision (v1.1) | Honest -- FMP/Finnhub have no historical scoring data |
| Walk-forward optimization | Deferred to v1.2 (BACK-08) | Design decision | <20 live trades, overfitting risk too high |
| Custom indicator library | Reuse existing `indicators.ts` | v1.0 | All indicators already tested and proven |

**Deprecated/outdated:**
- yahoo-finance2 v2.x API (project uses v3.x with class instantiation `new YahooFinance()`)

## Open Questions

1. **Forward Return Horizons**
   - What we know: 5-day, 10-day, 20-day are standard for swing trading evaluation
   - What's unclear: Whether additional horizons (1-day, 40-day) would be valuable
   - Recommendation: Start with 5/10/20, add more in v1.2 if needed

2. **Regime Replay Fidelity**
   - What we know: Live regime uses 4 signals (S&P vs SMA200, VIX, yield spread, breadth). Historical VIX data IS available from Yahoo (^VIX), but yield/breadth are harder.
   - What's unclear: Whether simplified S&P-only regime is good enough
   - Recommendation: Use S&P vs SMA200 only for v1.1. Historical VIX could be added as enhancement. This simplification MUST be mentioned in methodology disclosure.

3. **Backtest Cache Invalidation**
   - What we know: Permanent TTL means cache never auto-refreshes
   - What's unclear: How user refreshes stale cache
   - Recommendation: `cache-history --force` flag to re-download. Default permanent TTL is correct for immutable historical data.

## Validation Architecture

### Test Framework
| Property | Value |
|----------|-------|
| Framework | vitest ^3.0.0 |
| Config file | vitest.config.ts |
| Quick run command | `npx vitest run tests/backtest/` |
| Full suite command | `npx vitest run` |

### Phase Requirements -> Test Map
| Req ID | Behavior | Test Type | Automated Command | File Exists? |
|--------|----------|-----------|-------------------|-------------|
| BACK-01 | `cache-history` downloads 5-year OHLCV | integration | `npx vitest run tests/data/history-cache.test.ts -x` | Wave 0 |
| BACK-02 | Permanent TTL cache in `data/backtest-cache/` | unit | `npx vitest run tests/data/history-cache.test.ts -x` | Wave 0 |
| BACK-03 | `backtest <ticker>` replays technical scoring | unit | `npx vitest run tests/backtest/engine.test.ts -x` | Wave 0 |
| BACK-04 | Technical 58% + Regime 42% weighting | unit | `npx vitest run tests/backtest/engine.test.ts -x` | Wave 0 |
| BACK-05 | Hit rate by band, avg forward return, max DD | unit | `npx vitest run tests/backtest/report.test.ts -x` | Wave 0 |
| BACK-06 | Mandatory survivorship bias warning | unit | `npx vitest run tests/backtest/report.test.ts -x` | Wave 0 |
| BACK-07 | In-memory only, no state mutation | unit | `npx vitest run tests/backtest/engine.test.ts -x` | Wave 0 |

### Sampling Rate
- **Per task commit:** `npx vitest run tests/backtest/`
- **Per wave merge:** `npx vitest run`
- **Phase gate:** Full suite green before `/gsd:verify-work`

### Wave 0 Gaps
- [ ] `tests/backtest/engine.test.ts` -- covers BACK-03, BACK-04, BACK-07
- [ ] `tests/backtest/report.test.ts` -- covers BACK-05, BACK-06
- [ ] `tests/data/history-cache.test.ts` -- covers BACK-01, BACK-02

## Sources

### Primary (HIGH confidence)
- Project codebase: `src/analysis/technical.ts`, `src/data/yahoo.ts`, `src/data/cache.ts` -- verified API patterns
- Project codebase: `src/analysis/regime.ts` -- regime classification logic
- Project codebase: `src/decision/scoring.ts` -- composite scoring weights and regime score mapping
- yahoo-finance2 v3.13.2 -- `chart()` method confirmed to support arbitrary `period1` parameter

### Secondary (MEDIUM confidence)
- Yahoo Finance rate limiting -- undocumented, based on community experience (3-5 req/sec safe)

### Tertiary (LOW confidence)
- None

## Metadata

**Confidence breakdown:**
- Standard stack: HIGH -- all libraries already in use, no new dependencies
- Architecture: HIGH -- sliding window replay is well-understood, all scoring functions are pure and tested
- Pitfalls: HIGH -- look-ahead bias and survivorship bias are well-documented backtesting hazards

**Research date:** 2026-03-16
**Valid until:** 2026-04-16 (stable domain, no API changes expected)
