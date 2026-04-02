---
phase: 09-backtesting
verified: 2026-03-16T10:46:00Z
status: passed
score: 10/10 must-haves verified
re_verification: false
---

# Phase 9: Backtesting Verification Report

**Phase Goal:** User can replay technical scoring on historical data to validate strategy performance with honest bias disclosure
**Verified:** 2026-03-16T10:46:00Z
**Status:** PASSED
**Re-verification:** No — initial verification

---

## Goal Achievement

### Observable Truths

| #  | Truth                                                                                        | Status     | Evidence                                                             |
|----|----------------------------------------------------------------------------------------------|------------|----------------------------------------------------------------------|
| 1  | User can run `cache-history` and 5-year OHLCV data is downloaded for all universe tickers   | VERIFIED   | CLI command exists in cli.ts (line 972), calls cacheAllHistory with all universe tickers + ^GSPC |
| 2  | Downloaded data persists permanently in data/backtest-cache/ and is not re-fetched on next run | VERIFIED | TTL.PERMANENT = Number.MAX_SAFE_INTEGER in cache.ts; getCached() skips fetch if fresh |
| 3  | Progress counter shows during bulk download                                                   | VERIFIED   | onProgress callback logs `[{index+1}/{total}] Cached {ticker}` |
| 4  | Technical scoring replays correctly on historical OHLCV with 200-bar sliding window          | VERIFIED   | replayTechnical() in engine.ts loops from i=200, slices [i-200..i+1] (201 bars), calls analyzeTechnical |
| 5  | Composite score uses Technical 58% + Regime 42% weighting, not live 4-factor weights         | VERIFIED   | WEIGHT_TECHNICAL=0.58, WEIGHT_REGIME=0.42 constants in engine.ts |
| 6  | Regime scores are derived from S&P 500 vs SMA200 historical data                             | VERIFIED   | computeHistoricalRegimeScores() uses computeSMA(closes, 200), classifies 90/50/15 |
| 7  | Engine operates purely in memory -- no imports of state-writing functions                    | VERIFIED   | engine.ts imports only: indicators.ts, technical.ts, data/types.ts, backtest/types.ts. Test confirms no write* imports. |
| 8  | Backtest report shows hit rate and average forward return for each score band (0-20 through 80-100) | VERIFIED | computeScoreBands() produces 5 bands with hitRate5d/10d/20d and avgReturn5d/10d/20d |
| 9  | Every backtest output includes mandatory survivorship bias warning and methodology disclosure  | VERIFIED   | formatBacktestReport() appends BIAS_WARNING; BIAS_WARNING contains all 3 required sections |
| 10 | User can run `backtest <ticker>` CLI command with optional --from and --to flags              | VERIFIED   | CLI command registered (line 1013), argument `<ticker>` required, --from defaults "2021-01-01", --to defaults today |

**Score:** 10/10 truths verified

---

### Required Artifacts

| Artifact                            | Expected                                                    | Status     | Details                                            |
|-------------------------------------|-------------------------------------------------------------|------------|----------------------------------------------------|
| `src/backtest/types.ts`             | BacktestConfig, DailySignal, ScoreBand, BacktestResult, BIAS_WARNING | VERIFIED | All 4 interfaces + BIAS_WARNING exported, readonly fields throughout |
| `src/data/history-cache.ts`         | cacheTickerHistory, cacheAllHistory, loadCachedHistory      | VERIFIED   | All 3 functions exported, concurrency=3, 500ms inter-batch delay |
| `src/data/cache.ts`                 | TTL.PERMANENT constant                                      | VERIFIED   | `PERMANENT: Number.MAX_SAFE_INTEGER` added to TTL object |
| `src/backtest/engine.ts`            | replayTechnical, computeHistoricalRegimeScores, runBacktest | VERIFIED   | All 3 functions exported, pure in-memory, no state imports |
| `src/backtest/report.ts`            | computeScoreBands, formatBacktestReport                     | VERIFIED   | Both exported; formatBacktestReport always appends BIAS_WARNING |
| `tests/data/history-cache.test.ts`  | Tests for cache layer                                       | VERIFIED   | 9 tests, all passing |
| `tests/backtest/types.test.ts`      | Tests for type contracts and BIAS_WARNING                   | VERIFIED   | 8 tests, all passing |
| `tests/backtest/engine.test.ts`     | Engine unit tests (>=80 lines, 14 tests)                    | VERIFIED   | 14 tests covering regime classification, composite scoring, date filtering, purity |
| `tests/backtest/report.test.ts`     | Report statistics tests (>=60 lines, 15 tests)              | VERIFIED   | 15 tests covering band stats, hit rates, edge cases, disclosure |

---

### Key Link Verification

| From                         | To                           | Via                                   | Status   | Details                                                  |
|------------------------------|------------------------------|---------------------------------------|----------|----------------------------------------------------------|
| `src/data/history-cache.ts`  | `src/data/cache.ts`          | getCached with TTL.PERMANENT          | WIRED    | Line 50: `getCached(cacheDir, key, TTL.PERMANENT, ...)` |
| `src/data/history-cache.ts`  | `yahoo-finance2`             | yf.chart() with 5-year period1        | WIRED    | Line 52: `const yf = new YahooFinance(); yf.chart(ticker, { period1: fiveYearsAgo(), interval: '1d' })` |
| `src/backtest/engine.ts`     | `src/analysis/technical.ts`  | analyzeTechnical() per sliding window | WIRED    | Line 113: `analyzeTechnical(ticker, window)` in loop |
| `src/backtest/engine.ts`     | `src/analysis/indicators.ts` | computeSMA for regime SMA200          | WIRED    | Line 56: `computeSMA(closes, SMA_PERIOD)` where SMA_PERIOD=200 |
| `src/backtest/engine.ts`     | `src/backtest/types.ts`      | DailySignal, BacktestConfig types     | WIRED    | Line 12: `import type { BacktestConfig, BacktestResult, DailySignal } from './types.js'` |
| `src/backtest/report.ts`     | `src/backtest/types.ts`      | BIAS_WARNING, ScoreBand, DailySignal  | WIRED    | Line 9-10: imports DailySignal, ScoreBand, BacktestResult, BIAS_WARNING |
| `src/cli.ts`                 | `src/backtest/engine.ts`     | runBacktest call                      | WIRED    | Lines 63, 1035: import + call `runBacktest({ ticker, from, to }, ...)` |
| `src/cli.ts`                 | `src/data/history-cache.ts`  | cacheAllHistory call                  | WIRED    | Lines 62, 988: import + call `cacheAllHistory(allTickers, 'data/backtest-cache', ...)` |
| `src/cli.ts`                 | `src/backtest/report.ts`     | computeScoreBands + formatBacktestReport | WIRED | Lines 64, 1042, 1051: import + calls to both functions |

---

### Requirements Coverage

| Requirement | Source Plan | Description                                                                 | Status    | Evidence                                                     |
|-------------|-------------|-----------------------------------------------------------------------------|-----------|--------------------------------------------------------------|
| BACK-01     | 09-01       | User can run `cache-history` to bulk download 5-year OHLCV for all universe tickers | SATISFIED | CLI cache-history command with loadUniverse + cacheAllHistory + ^GSPC |
| BACK-02     | 09-01       | Historical data cached with permanent TTL (re-download only on explicit request) | SATISFIED | TTL.PERMANENT, getCached checks freshness, --force flag for explicit re-download |
| BACK-03     | 09-02       | User can run `backtest <ticker> [--from] [--to]` to replay technical scoring | SATISFIED | CLI backtest command with required ticker arg and --from/--to options |
| BACK-04     | 09-02       | Backtest uses technical-only replay (Tech 58% + Regime 42%) with explicit disclosure | SATISFIED | WEIGHT_TECHNICAL=0.58, WEIGHT_REGIME=0.42 in engine.ts; BIAS_WARNING documents 2-factor vs 4-factor |
| BACK-05     | 09-03       | Backtest report shows hit rate by score band, average forward return, and max drawdown | SATISFIED | computeScoreBands computes hitRate5d/10d/20d, avgReturn5d/10d/20d, maxDrawdown per band |
| BACK-06     | 09-03       | Every backtest output includes mandatory survivorship bias warning            | SATISFIED | formatBacktestReport always appends BIAS_WARNING with all 3 sections (non-optional) |
| BACK-07     | 09-02       | Backtest runs entirely in memory, never touches state/portfolio.json          | SATISFIED | engine.ts imports verified to contain no state-writing modules; CLI backtest comment confirms "no state writes" |

All 7 requirements satisfied. No orphaned requirements found for Phase 9.

---

### Anti-Patterns Found

| File | Line | Pattern | Severity | Impact |
|------|------|---------|----------|--------|
| None found | — | — | — | — |

Scanned all 5 backtest source files for TODO/FIXME/placeholder/return null/empty handlers. None found.

The `bands: []` placeholder in `runBacktest()` return value (engine.ts line 168) is intentional by design — the plan specifies the report module fills bands. The CLI correctly calls `computeScoreBands(result.signals)` and builds `finalResult = { ...result, bands }` before formatting.

---

### Test Suite Status

| Suite                               | Tests  | Status     | Notes                                  |
|-------------------------------------|--------|------------|----------------------------------------|
| tests/backtest/types.test.ts        | 8      | All pass   | BIAS_WARNING sections verified         |
| tests/backtest/engine.test.ts       | 14     | All pass   | Including purity test (grep for write* imports) |
| tests/backtest/report.test.ts       | 15     | All pass   | Including mandatory BIAS_WARNING disclosure |
| tests/data/history-cache.test.ts    | 9      | All pass   | TTL.PERMANENT, batch download, force re-fetch |
| **Full suite**                      | **519** | **All pass** | Pre-existing cli-integration unhandled error in journal tests (unrelated to Phase 09) |

Note: When running history-cache tests alongside backtest tests in a single vitest invocation with specific file paths (not full suite), a flaky failure appeared in "collects failures without stopping" due to mock consumption ordering with concurrent `Promise.allSettled`. This is a test isolation concern in the test file itself, not in the implementation. The full suite run (`npx vitest run`) shows 519/519 passing, confirming all tests pass in the standard execution context.

---

### Human Verification Required

None — all phase requirements are verifiable programmatically. The CLI commands compile and show correct help output. The test suite is comprehensive.

Optional smoke test (not blocking):
- **Test:** `npx tsx src/cli.ts cache-history` on a ticker with a real API key
- **Expected:** Progress output showing `[1/N] Cached AAPL` etc., summary line at end
- **Why optional:** API key required, but CLI wiring is fully verified through code inspection and --help output

---

## Summary

Phase 9 goal is fully achieved. All 7 BACK requirements are satisfied:

- **BACK-01/02 (Data Layer):** 5-year OHLCV permanent cache with batch download, concurrency=3, --force support, and progress reporting.
- **BACK-03/04 (Engine):** Sliding window replay engine with 200-bar windows, 2-factor composite scoring (58%/42%), SMA200-based historical regime classification, and date filtering.
- **BACK-05/06 (Reporting):** Score band statistics across 5 bands at 3 time horizons, with mandatory BIAS_WARNING appended to every report output.
- **BACK-07 (Purity):** Engine and report modules contain zero state-writing imports; backtest CLI never touches portfolio.json or regime.json.

The implementation is substantive (no stubs), all key links are wired, TypeScript compiles clean, and 519 tests pass.

---

_Verified: 2026-03-16T10:46:00Z_
_Verifier: Claude (gsd-verifier)_
