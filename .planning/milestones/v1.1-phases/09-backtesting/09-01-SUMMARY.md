---
phase: 09-backtesting
plan: 01
subsystem: backtest
tags: [yahoo-finance2, ohlcv, cache, types, backtesting]

requires:
  - phase: 06-performance-analytics
    provides: analytics.ts metrics used by future backtest reporting
provides:
  - Backtest type contracts (BacktestConfig, DailySignal, ScoreBand, BacktestResult)
  - BIAS_WARNING disclosure constant
  - Permanent history cache layer (cacheTickerHistory, cacheAllHistory, loadCachedHistory)
  - TTL.PERMANENT in cache.ts
affects: [09-backtesting plan-02, 09-backtesting plan-03]

tech-stack:
  added: []
  patterns: [permanent-cache, batch-with-concurrency, null-ohlcv-filtering]

key-files:
  created:
    - src/backtest/types.ts
    - src/data/history-cache.ts
    - tests/backtest/types.test.ts
    - tests/data/history-cache.test.ts
  modified:
    - src/data/cache.ts

key-decisions:
  - "TTL.PERMANENT = Number.MAX_SAFE_INTEGER for backtest data that never expires"
  - "Batch concurrency=3 with 500ms inter-batch delay to avoid API rate limits"
  - "BIAS_WARNING documents 2-factor (Tech 58% + Regime 42%) vs 4-factor live scoring difference"

patterns-established:
  - "Permanent cache: use TTL.PERMANENT for data that should persist indefinitely"
  - "Batch download: Promise.allSettled with concurrency limit and progress callback"

requirements-completed: [BACK-01, BACK-02]

duration: 4min
completed: 2026-03-16
---

# Phase 9 Plan 01: Backtest Types & History Cache Summary

**Backtest type contracts (4 interfaces + BIAS_WARNING) and permanent 5-year OHLCV cache layer with batch download**

## Performance

- **Duration:** 4 min
- **Started:** 2026-03-16T09:24:31Z
- **Completed:** 2026-03-16T09:28:30Z
- **Tasks:** 2
- **Files modified:** 5

## Accomplishments
- All backtest type contracts defined: BacktestConfig, DailySignal, ScoreBand, BacktestResult
- BIAS_WARNING constant with methodology disclosure, survivorship bias warning, not-investment-advice
- Permanent history cache with TTL.PERMANENT for 5-year OHLCV data
- Batch download with concurrency=3, 500ms delay, per-ticker failure collection

## Task Commits

Each task was committed atomically:

1. **Task 1: Define backtest type contracts and BIAS_WARNING** - `0be5fea` (feat)
2. **Task 2: Implement history cache with permanent TTL and bulk download** - `3fcfb97` (feat)

## Files Created/Modified
- `src/backtest/types.ts` - BacktestConfig, DailySignal, ScoreBand, BacktestResult interfaces + BIAS_WARNING
- `src/data/history-cache.ts` - cacheTickerHistory, loadCachedHistory, cacheAllHistory functions
- `src/data/cache.ts` - Added TTL.PERMANENT = Number.MAX_SAFE_INTEGER
- `tests/backtest/types.test.ts` - 8 tests for type contracts and BIAS_WARNING content
- `tests/data/history-cache.test.ts` - 9 tests for cache, persistence, null filtering, batching

## Decisions Made
- TTL.PERMANENT = Number.MAX_SAFE_INTEGER: effectively never expires, works with existing isFresh() check
- Batch concurrency=3 with 500ms inter-batch delay: balances speed vs API rate limits for yahoo-finance2
- BIAS_WARNING explicitly documents that backtest uses 2-factor (Tech 58% + Regime 42%) vs live 4-factor scoring

## Deviations from Plan

None - plan executed exactly as written.

## Issues Encountered
- Test variable name collision (`tickers` shadowed parameter) -- fixed in same commit
- Progress callback order within batch is nondeterministic with Promise.allSettled -- test adjusted to be order-independent

## User Setup Required

None - no external service configuration required.

## Next Phase Readiness
- Types ready for Plan 02 (signal replay engine) to build against
- History cache ready for Plan 02 to consume 5-year OHLCV data
- Plan 03 (CLI/reporting) depends on both Plan 01 types and Plan 02 engine

---
*Phase: 09-backtesting*
*Completed: 2026-03-16*
