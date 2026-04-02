# Phase 6: Performance Analytics + Currency Fix - Research

**Researched:** 2026-03-15
**Domain:** Portfolio performance metrics, FX conversion, benchmark comparison
**Confidence:** HIGH

## Summary

Phase 6 adds two orthogonal capabilities to the Opus Trading system: (1) EUR/USD currency conversion to fix the fundamental correctness issue where USD stock prices are summed with EUR cash, and (2) a full performance analytics suite with Sharpe, Sortino, Max Drawdown, Calmar, Trade Expectancy, benchmark comparison, and equity curve export.

The currency fix is a prerequisite for all metrics -- without it, NAV history is meaningless. The fix requires fetching EURUSD=X via the existing yahoo-finance2 library (which already supports forex pairs as regular quote symbols) and multiplying all USD-denominated position values by the inverse rate before summing with EUR cash. The analytics suite is pure math on NAV history and trade history arrays, requiring no new dependencies.

**Primary recommendation:** Implement FX conversion as a standalone utility module (`src/data/fx.ts`) that all NAV-touching code calls, then build analytics as pure functions in `src/analysis/performance.ts` consuming NAV history and trade history arrays. No new npm dependencies needed.

<phase_requirements>
## Phase Requirements

| ID | Description | Research Support |
|----|-------------|-----------------|
| PERF-01 | USD to EUR conversion using daily EURUSD=X rate for all NAV calculations | yahoo-finance2 `quote('EURUSD=X')` returns live rate; `chart('EURUSD=X')` returns historical rates. Inverse (1/rate) converts USD to EUR. |
| PERF-02 | Sharpe Ratio from NAV history (annualized, 30-day data gate) | Pure math: `(mean_daily_return - rf_daily) / std_daily_return * sqrt(252)`. RF rate ~3.5% (ECB deposit facility). |
| PERF-03 | Sortino Ratio from NAV history (downside deviation, 30-day data gate) | Same as Sharpe but denominator uses only negative returns' std dev. |
| PERF-04 | Max Drawdown with peak/trough dates and recovery status | Track running peak, compute `(peak - trough) / peak`, record dates, check if current NAV >= peak for recovery. |
| PERF-05 | Calmar Ratio (annualized return / max drawdown) | `annualized_return / abs(max_drawdown)`. Undefined when max_drawdown is 0 -- return null with explanation. |
| PERF-06 | Benchmark comparison vs S&P 500 and MSCI World | Fetch `^GSPC` and `IWDA.AS` via yahoo-finance2 `chart()`, compute returns over matching date range. IWDA.AS is EUR-denominated, ^GSPC needs FX conversion. |
| PERF-07 | Trade Expectancy from trade history | `(winRate * avgWin) - (lossRate * avgLoss)`. Pure function on trade-history.json. |
| PERF-08 | Export equity curve as CSV/JSON | Serialize NAV history array to CSV (date,nav,cash,invested) or JSON. No library needed. |
| PERF-09 | CLI command `performance-report` with progressive data gates | Commander subcommand that orchestrates all metrics, shows warnings when < 30 days data. |
</phase_requirements>

## Standard Stack

### Core
| Library | Version | Purpose | Why Standard |
|---------|---------|---------|--------------|
| yahoo-finance2 | ^3.13.2 | FX rates (EURUSD=X), benchmark prices (^GSPC, IWDA.AS) | Already in project, supports forex pairs as regular symbols |
| zod | ^3.24.0 | Schema validation for new types | Already in project, used everywhere |
| commander | ^14.0.3 | CLI command registration | Already in project |
| vitest | ^3.0.0 | Testing | Already in project |

### Supporting
| Library | Version | Purpose | When to Use |
|---------|---------|---------|-------------|
| write-file-atomic | ^7.0.1 | Safe file writes for CSV export | Already in project |

### Alternatives Considered
| Instead of | Could Use | Tradeoff |
|------------|-----------|----------|
| Hand-rolled metrics | npm `portfolio-analytics` | Adds dependency for ~50 lines of math; not worth it for 5 formulas |
| yahoo-finance2 for FX | ECB API | ECB is free but adds HTTP client dependency; yahoo-finance2 already handles FX |

**Installation:**
```bash
# No new dependencies required -- everything is in the existing stack
```

## Architecture Patterns

### Recommended Project Structure
```
src/
  data/
    fx.ts              # NEW: fetchEURUSD(), convertUSDtoEUR() -- FX utility
  analysis/
    performance.ts     # NEW: sharpeRatio(), sortinoRatio(), maxDrawdown(), calmarRatio(), tradeExpectancy(), benchmarkComparison()
  portfolio/
    nav.ts             # MODIFIED: calculateNAV() accepts optional fxRate parameter
    nav-history.ts     # MODIFIED: NAVSnapshot schema adds optional fxRate field
    types.ts           # MODIFIED: NAVSnapshot adds fxRate field
  utils/
    format.ts          # MODIFIED: add formatPerformanceReport()
    csv.ts             # NEW: toCSV() generic helper
  cli.ts               # MODIFIED: add 'performance-report' and 'export-equity' commands
```

### Pattern 1: FX Conversion Layer
**What:** A thin module that fetches the EURUSD=X rate and provides conversion functions.
**When to use:** Every time NAV is calculated or displayed.
**Example:**
```typescript
// src/data/fx.ts
import { fetchQuote, fetchDailyOHLCV } from './yahoo.js';
import { getCached, TTL } from './cache.js';
import type { Config } from '../config/schema.js';

export interface FXRate {
  readonly rate: number;      // EURUSD rate (e.g., 1.08 means 1 EUR = 1.08 USD)
  readonly timestamp: Date;
}

export async function fetchEURUSD(config: Config): Promise<FXRate> {
  const quote = await fetchQuote('EURUSD=X', config);
  return {
    rate: quote.regularMarketPrice,
    timestamp: quote.regularMarketTime,
  };
}

export function convertUSDtoEUR(usdAmount: number, eurusdRate: number): number {
  // 1 EUR = eurusdRate USD, so USD / rate = EUR
  return usdAmount / eurusdRate;
}
```

### Pattern 2: Pure Analytics Functions
**What:** All performance metrics as pure functions taking arrays of numbers, returning typed results.
**When to use:** Computing any metric from NAV history or trade history.
**Example:**
```typescript
// src/analysis/performance.ts
export interface PerformanceMetrics {
  readonly sharpeRatio: number | null;
  readonly sortinoRatio: number | null;
  readonly maxDrawdown: MaxDrawdownResult;
  readonly calmarRatio: number | null;
  readonly tradeExpectancy: number | null;
  readonly dataGateWarnings: readonly string[];
}

// Each metric is a separate pure function for testability
export function computeDailyReturns(navHistory: readonly NAVSnapshot[]): number[] {
  // Returns array of daily percentage returns
}

export function sharpeRatio(dailyReturns: number[], riskFreeRate: number): number | null {
  // Returns null if insufficient data
}
```

### Pattern 3: Progressive Data Gates
**What:** Each metric checks whether sufficient data exists before computing, returning null with a warning message instead of garbage results.
**When to use:** All metric computations.
**Example:**
```typescript
const MIN_DAYS_FOR_RATIO = 30;

export function sharpeRatio(
  dailyReturns: number[],
  riskFreeRate: number,
): { value: number | null; warning: string | null } {
  if (dailyReturns.length < MIN_DAYS_FOR_RATIO) {
    return {
      value: null,
      warning: `Sharpe Ratio requires ${MIN_DAYS_FOR_RATIO} days of data (have ${dailyReturns.length})`,
    };
  }
  // ... compute
}
```

### Anti-Patterns to Avoid
- **Mixed currency arithmetic:** NEVER add USD position values to EUR cash directly. Always convert first.
- **Mutating NAV history:** Always create new arrays; never modify existing snapshots.
- **Hardcoded risk-free rate:** Store in config.json, not in code. ECB rate changes.
- **Computing metrics without data gates:** A Sharpe ratio from 3 data points is meaningless noise.

## Don't Hand-Roll

| Problem | Don't Build | Use Instead | Why |
|---------|-------------|-------------|-----|
| FX rate fetching | Custom HTTP to ECB API | yahoo-finance2 `fetchQuote('EURUSD=X')` | Already in stack, handles caching, retries |
| CSV generation | Complex CSV library | Simple `array.map(row => fields.join(',')).join('\n')` | Data is flat numbers/dates, no escaping needed |
| Date math | Manual date arithmetic | `Date` API with ISO strings | NAV history already uses ISO date strings |

**Key insight:** This phase is almost entirely pure math and data transformation. The only external dependency is yahoo-finance2 for FX rates and benchmark prices, which is already integrated.

## Common Pitfalls

### Pitfall 1: FX Rate Direction Confusion
**What goes wrong:** Using EURUSD rate as multiplier instead of divisor (or vice versa).
**Why it happens:** EURUSD=X returns "1 EUR = X USD" (e.g., 1.08). To convert USD to EUR you divide, not multiply.
**How to avoid:** Name the function `convertUSDtoEUR(usdAmount, eurusdRate)` and document that `result = usdAmount / eurusdRate`. Write explicit test: `convertUSDtoEUR(108, 1.08)` should return `100`.
**Warning signs:** NAV jumps by ~1.08x or drops to ~0.93x after enabling FX.

### Pitfall 2: Division by Zero in Metrics
**What goes wrong:** Calmar ratio when max drawdown is 0, Sharpe when std dev is 0, Sortino when downside deviation is 0.
**Why it happens:** New portfolio with no drawdown yet, or flat returns period.
**How to avoid:** Every metric function returns `{ value: number | null; warning: string | null }`. Check denominator before dividing.
**Warning signs:** NaN or Infinity in output.

### Pitfall 3: Annualization Factor Mismatch
**What goes wrong:** Using 365 instead of 252 trading days for annualization, or forgetting sqrt for volatility.
**Why it happens:** Calendar days vs trading days confusion.
**How to avoid:** Define `const TRADING_DAYS_PER_YEAR = 252` as a constant. Annualize returns: `dailyReturn * 252`. Annualize volatility: `dailyVol * sqrt(252)`.
**Warning signs:** Sharpe ratio ~1.4x too high (sqrt(365/252) factor).

### Pitfall 4: Benchmark Date Range Mismatch
**What goes wrong:** Comparing portfolio returns over 45 days against benchmark returns over 252 days.
**Why it happens:** Fetching benchmark data without filtering to portfolio's actual date range.
**How to avoid:** Always align benchmark data to portfolio's first and last NAV snapshot dates. Compute returns over identical date ranges.
**Warning signs:** Benchmark returns look unreasonably high or low compared to portfolio.

### Pitfall 5: NAV History FX Retroactivity
**What goes wrong:** Old NAV entries (before FX fix) are in mixed USD+EUR. New entries are correct EUR.
**Why it happens:** Historical NAV was computed with USD prices added to EUR cash.
**How to avoid:** Since the system has only 1 day of history (2026-03-15, all cash, no positions), this is a non-issue. If positions existed, would need to recompute historical NAV with historical FX rates. Document this as a known limitation for future.
**Warning signs:** NAV series has a discontinuity at the FX-fix date.

### Pitfall 6: IWDA.AS Currency Already EUR
**What goes wrong:** Double-converting IWDA.AS benchmark returns through FX conversion.
**Why it happens:** IWDA.AS trades on Euronext Amsterdam in EUR. Applying USD-to-EUR conversion corrupts the data.
**How to avoid:** Check `meta.currency` from yahoo-finance2 chart response. Only convert if currency is 'USD'. IWDA.AS returns 'EUR', ^GSPC returns 'USD'.
**Warning signs:** MSCI World benchmark returns look ~8% off (FX drift applied twice).

## Code Examples

### Daily Returns from NAV History
```typescript
// Source: standard financial math
export function computeDailyReturns(snapshots: readonly NAVSnapshot[]): number[] {
  if (snapshots.length < 2) return [];

  const sorted = [...snapshots].sort((a, b) => a.date.localeCompare(b.date));
  const returns: number[] = [];

  for (let i = 1; i < sorted.length; i++) {
    const prev = sorted[i - 1].nav;
    const curr = sorted[i].nav;
    if (prev > 0) {
      returns.push((curr - prev) / prev);
    }
  }

  return returns;
}
```

### Sharpe Ratio
```typescript
// Source: standard financial formula
// Sharpe = (mean_excess_return) / std_dev * sqrt(252)
const TRADING_DAYS = 252;

export function sharpeRatio(
  dailyReturns: readonly number[],
  annualRiskFreeRate: number,
): number | null {
  if (dailyReturns.length < 30) return null;

  const dailyRf = annualRiskFreeRate / TRADING_DAYS;
  const excessReturns = dailyReturns.map(r => r - dailyRf);
  const mean = excessReturns.reduce((s, r) => s + r, 0) / excessReturns.length;
  const variance = excessReturns.reduce((s, r) => s + (r - mean) ** 2, 0) / (excessReturns.length - 1);
  const stdDev = Math.sqrt(variance);

  if (stdDev === 0) return null;

  return (mean / stdDev) * Math.sqrt(TRADING_DAYS);
}
```

### Sortino Ratio
```typescript
// Source: standard financial formula
// Sortino = (mean_excess_return) / downside_deviation * sqrt(252)
export function sortinoRatio(
  dailyReturns: readonly number[],
  annualRiskFreeRate: number,
): number | null {
  if (dailyReturns.length < 30) return null;

  const dailyRf = annualRiskFreeRate / TRADING_DAYS;
  const excessReturns = dailyReturns.map(r => r - dailyRf);
  const mean = excessReturns.reduce((s, r) => s + r, 0) / excessReturns.length;

  // Downside deviation: only negative excess returns
  const downsideReturns = excessReturns.filter(r => r < 0);
  if (downsideReturns.length === 0) return null; // No downside = infinite Sortino

  const downsideVariance = downsideReturns.reduce((s, r) => s + r ** 2, 0) / downsideReturns.length;
  const downsideDev = Math.sqrt(downsideVariance);

  if (downsideDev === 0) return null;

  return (mean / downsideDev) * Math.sqrt(TRADING_DAYS);
}
```

### Max Drawdown
```typescript
// Source: standard financial formula
export interface MaxDrawdownResult {
  readonly maxDrawdownPct: number;   // e.g., 0.15 for 15%
  readonly peakDate: string;
  readonly troughDate: string;
  readonly peakNav: number;
  readonly troughNav: number;
  readonly recovered: boolean;       // current NAV >= peak
  readonly recoveryDate: string | null;
}

export function maxDrawdown(snapshots: readonly NAVSnapshot[]): MaxDrawdownResult {
  const sorted = [...snapshots].sort((a, b) => a.date.localeCompare(b.date));
  let peak = sorted[0].nav;
  let peakDate = sorted[0].date;
  let maxDD = 0;
  let ddPeakDate = sorted[0].date;
  let ddTroughDate = sorted[0].date;
  let ddPeakNav = sorted[0].nav;
  let ddTroughNav = sorted[0].nav;

  for (const snap of sorted) {
    if (snap.nav > peak) {
      peak = snap.nav;
      peakDate = snap.date;
    }
    const dd = (peak - snap.nav) / peak;
    if (dd > maxDD) {
      maxDD = dd;
      ddPeakDate = peakDate;
      ddTroughDate = snap.date;
      ddPeakNav = peak;
      ddTroughNav = snap.nav;
    }
  }

  const lastNav = sorted[sorted.length - 1].nav;
  const recovered = lastNav >= ddPeakNav;
  let recoveryDate: string | null = null;
  if (recovered && maxDD > 0) {
    for (const snap of sorted) {
      if (snap.date > ddTroughDate && snap.nav >= ddPeakNav) {
        recoveryDate = snap.date;
        break;
      }
    }
  }

  return { maxDrawdownPct: maxDD, peakDate: ddPeakDate, troughDate: ddTroughDate, peakNav: ddPeakNav, troughNav: ddTroughNav, recovered, recoveryDate };
}
```

### Trade Expectancy
```typescript
// Source: standard trading metric
// Expectancy = (Win% * AvgWin) - (Loss% * AvgLoss)
export function tradeExpectancy(
  trades: readonly { pnl: number }[],
): number | null {
  if (trades.length === 0) return null;

  const wins = trades.filter(t => t.pnl > 0);
  const losses = trades.filter(t => t.pnl < 0);

  const winRate = wins.length / trades.length;
  const lossRate = losses.length / trades.length;
  const avgWin = wins.length > 0
    ? wins.reduce((s, t) => s + t.pnl, 0) / wins.length
    : 0;
  const avgLoss = losses.length > 0
    ? Math.abs(losses.reduce((s, t) => s + t.pnl, 0) / losses.length)
    : 0;

  return (winRate * avgWin) - (lossRate * avgLoss);
}
```

### CSV Export
```typescript
// Source: trivial utility
export function navHistoryToCSV(snapshots: readonly NAVSnapshot[]): string {
  const header = 'date,nav,cash,invested';
  const rows = snapshots.map(s => `${s.date},${s.nav.toFixed(2)},${s.cash.toFixed(2)},${s.invested.toFixed(2)}`);
  return [header, ...rows].join('\n');
}
```

## State of the Art

| Old Approach | Current Approach | When Changed | Impact |
|--------------|------------------|--------------|--------|
| Mixed USD+EUR NAV | FX-converted EUR NAV | This phase | All metrics become meaningful |
| No performance metrics | Sharpe/Sortino/Calmar/Expectancy | This phase | Quantitative portfolio evaluation |
| No benchmark comparison | vs S&P 500 + MSCI World | This phase | Relative performance assessment |

**Deprecated/outdated:**
- None -- this is new functionality

## Open Questions

1. **Risk-free rate source**
   - What we know: ECB deposit facility rate is ~3.5% as of early 2026. German 10Y Bund yield is another option.
   - What's unclear: Should this be hardcoded, configurable, or fetched?
   - Recommendation: Add `riskFreeRate` to config.json with default 0.035 (3.5%). Update manually when ECB changes rate. Not worth API complexity for this.

2. **Historical NAV recomputation**
   - What we know: Current NAV history has 1 entry (all cash, no positions). No FX correction needed.
   - What's unclear: What happens if user has accumulated weeks of mixed-currency NAV before installing FX fix?
   - Recommendation: Add a one-time migration note in CLI output if old NAV entries lack `fxRate` field. For now, document limitation. Full recomputation deferred.

3. **IWDA.AS availability**
   - What we know: IWDA.AS (iShares Core MSCI World, Euronext Amsterdam) is available on Yahoo Finance, trades in EUR.
   - What's unclear: Whether yahoo-finance2 reliably returns data for `.AS` suffixed tickers.
   - Recommendation: Add IWDA.L (London, USD) as fallback. Test both in integration tests.

## Validation Architecture

### Test Framework
| Property | Value |
|----------|-------|
| Framework | vitest 3.x |
| Config file | vitest.config.ts |
| Quick run command | `npx vitest run tests/analysis/performance.test.ts` |
| Full suite command | `npx vitest run` |

### Phase Requirements to Test Map
| Req ID | Behavior | Test Type | Automated Command | File Exists? |
|--------|----------|-----------|-------------------|-------------|
| PERF-01 | USD to EUR conversion | unit | `npx vitest run tests/data/fx.test.ts -x` | No -- Wave 0 |
| PERF-02 | Sharpe Ratio computation | unit | `npx vitest run tests/analysis/performance.test.ts -t "sharpe" -x` | No -- Wave 0 |
| PERF-03 | Sortino Ratio computation | unit | `npx vitest run tests/analysis/performance.test.ts -t "sortino" -x` | No -- Wave 0 |
| PERF-04 | Max Drawdown with dates | unit | `npx vitest run tests/analysis/performance.test.ts -t "drawdown" -x` | No -- Wave 0 |
| PERF-05 | Calmar Ratio | unit | `npx vitest run tests/analysis/performance.test.ts -t "calmar" -x` | No -- Wave 0 |
| PERF-06 | Benchmark comparison | unit+integration | `npx vitest run tests/analysis/performance.test.ts -t "benchmark" -x` | No -- Wave 0 |
| PERF-07 | Trade Expectancy | unit | `npx vitest run tests/analysis/performance.test.ts -t "expectancy" -x` | No -- Wave 0 |
| PERF-08 | CSV/JSON export | unit | `npx vitest run tests/utils/csv.test.ts -x` | No -- Wave 0 |
| PERF-09 | CLI performance-report | integration | `npx vitest run tests/cli.test.ts -t "performance" -x` | No -- Wave 0 |

### Sampling Rate
- **Per task commit:** `npx vitest run tests/data/fx.test.ts tests/analysis/performance.test.ts tests/utils/csv.test.ts`
- **Per wave merge:** `npx vitest run`
- **Phase gate:** Full suite green before `/gsd:verify-work`

### Wave 0 Gaps
- [ ] `tests/data/fx.test.ts` -- covers PERF-01 (FX fetching and conversion)
- [ ] `tests/analysis/performance.test.ts` -- covers PERF-02 through PERF-07 (all metrics)
- [ ] `tests/utils/csv.test.ts` -- covers PERF-08 (CSV export)
- [ ] CLI integration tests for `performance-report` in `tests/cli.test.ts` -- covers PERF-09

## Sources

### Primary (HIGH confidence)
- [yahoo-finance2 npm](https://www.npmjs.com/package/yahoo-finance2) -- FX support via EURUSD=X, chart/quote APIs
- [Yahoo Finance EURUSD=X](https://finance.yahoo.com/quote/EURUSD=X/) -- Confirmed live FX pair availability
- [Yahoo Finance IWDA.AS](https://finance.yahoo.com/quote/IWDA.AS/) -- Confirmed MSCI World ETF on Euronext Amsterdam, EUR-denominated
- Existing codebase analysis -- yahoo.ts, nav.ts, types.ts, cli.ts, cache.ts

### Secondary (MEDIUM confidence)
- [Sharpe, Sortino, Calmar formulas](https://medium.com/@williamchristianfowls/sharpe-ratio-sortino-ratio-and-calmar-ratio-4738a3574fdb) -- Standard financial formulas, cross-verified with multiple sources
- [Python implementations reference](https://www.codearmo.com/blog/sharpe-sortino-and-calmar-ratios-python) -- Formula verification
- [Advanced Trading Metrics guide](https://algostrategyanalyzer.com/en/blog/advanced-trading-metrics/) -- Trade expectancy formula confirmation

### Tertiary (LOW confidence)
- ECB deposit facility rate ~3.5% -- needs verification at implementation time; rates change quarterly

## Metadata

**Confidence breakdown:**
- Standard stack: HIGH -- no new dependencies, all capabilities verified in existing yahoo-finance2
- Architecture: HIGH -- pure functions on existing data structures, follows established project patterns
- Pitfalls: HIGH -- well-known financial computing gotchas, documented in multiple sources
- FX conversion: HIGH -- EURUSD=X confirmed working on Yahoo Finance, same API as existing quotes
- Benchmark tickers: MEDIUM -- IWDA.AS confirmed on Yahoo Finance but untested with yahoo-finance2 library

**Research date:** 2026-03-15
**Valid until:** 2026-04-15 (stable domain, no fast-moving dependencies)
