---
phase: 09-backtesting
plan: 02
subsystem: backtest
tags: [technical-analysis, regime-scoring, sliding-window, SMA200, composite-scoring]

requires:
  - phase: 09-backtesting plan-01
    provides: BacktestConfig, DailySignal, BacktestResult types and history cache
  - phase: analysis
    provides: analyzeTechnical, computeSMA indicator functions
provides:
  - Sliding window replay engine (replayTechnical)
  - Historical regime scoring from S&P 500 SMA200 (computeHistoricalRegimeScores)
  - Backtest orchestration function (runBacktest)
affects: [09-backtesting plan-03]

tech-stack:
  added: []
  patterns: [sliding-window-replay, regime-sma200-classification, date-indexed-map-lookup]

key-files:
  created: []
  modified:
    - src/backtest/engine.ts
    - tests/backtest/engine.test.ts

key-decisions:
  - "Composite weighting: technical * 0.58 + regime * 0.42 (derived from live 4-factor ratios)"
  - "Regime classification: >2% above SMA200 = 90 (RISK_ON), within 2% = 50 (VOLATILE), >2% below = 15 (RISK_OFF)"
  - "Last-known regime fallback: if S&P 500 date missing, carry forward previous score; default 50"
  - "201-bar window: analyzeTechnical needs >= 200 bars, so slice [i-200..i] inclusive"

patterns-established:
  - "Sliding window: loop from MIN_LOOKBACK to end, slice [i-200..i+1] for each bar"
  - "Date-indexed Map: build Map<string, number> for O(1) regime lookups"
  - "Pure engine: no state imports, readonly inputs, new output objects"

requirements-completed: [BACK-03, BACK-04, BACK-07]

duration: 3min
completed: 2026-03-16
---

# Phase 9 Plan 02: Backtest Replay Engine Summary

**Sliding window replay engine with SMA200-based regime scoring, composite weighting (58% tech + 42% regime), and date-filtered backtest orchestration**

## Performance

- **Duration:** 3 min
- **Started:** 2026-03-16T09:31:13Z
- **Completed:** 2026-03-16T09:35:00Z
- **Tasks:** 2
- **Files modified:** 2

## Accomplishments
- Historical regime scoring from S&P 500 SMA200 with 3-tier classification (90/50/15)
- Sliding window technical replay calling analyzeTechnical on 201-bar windows
- runBacktest orchestration with date filtering and empty bands placeholder for Plan 03
- Engine purity enforced: no state-writing imports, verified by automated test

## Task Commits

Each task was committed atomically:

1. **Task 1: Implement historical regime scores from S&P 500 data** - `82ce30b` (feat)
2. **Task 2: Implement sliding window replay and runBacktest orchestration** - `2a80767` (feat)

## Files Created/Modified
- `src/backtest/engine.ts` - Core replay engine: computeHistoricalRegimeScores, replayTechnical, runBacktest
- `tests/backtest/engine.test.ts` - 14 tests covering regime classification, composite scoring, date filtering, purity

## Decisions Made
- Composite weighting exactly 0.58/0.42: derived from live weights tech/(tech+regime) = 0.35/0.60
- Regime SMA200 thresholds at +/-2%: matches existing regime module classification boundaries
- Last-known regime fallback prevents gaps when S&P 500 and ticker trading days differ
- Window size 201 bars (indices i-200 to i inclusive): analyzeTechnical requires >= 200 bars minimum

## Deviations from Plan

None - plan executed exactly as written.

## Issues Encountered
- Test date mismatch: makeBar helper offset vs Date constructor produced off-by-one dates; fixed by using actual bar dates from test data

## User Setup Required

None - no external service configuration required.

## Next Phase Readiness
- Engine exports ready for Plan 03 (CLI + report generation) to consume
- runBacktest returns BacktestResult with empty bands array, to be filled by report module
- All 14 engine tests green, no regressions in full suite (503 passed, 1 pre-existing unrelated failure)

---
*Phase: 09-backtesting*
*Completed: 2026-03-16*
