---
phase: 09-backtesting
plan: 03
subsystem: analysis
tags: [backtest, reporting, cli, score-bands, bias-warning]

requires:
  - phase: 09-backtesting-01
    provides: types.ts contracts (DailySignal, ScoreBand, BacktestResult, BIAS_WARNING)
  - phase: 09-backtesting-02
    provides: engine.ts runBacktest, history-cache.ts cacheAllHistory/loadCachedHistory
provides:
  - computeScoreBands for score band statistics at 5d/10d/20d horizons
  - formatBacktestReport with mandatory BIAS_WARNING disclosure
  - CLI cache-history command for bulk OHLCV download
  - CLI backtest command for historical signal replay and reporting
affects: []

tech-stack:
  added: []
  patterns: [score-band-aggregation, forward-return-horizons, mandatory-disclosure]

key-files:
  created:
    - src/backtest/report.ts
    - tests/backtest/report.test.ts
  modified:
    - src/cli.ts

key-decisions:
  - "Score band boundaries: [min, max) except 80-100 which uses [80, 100] inclusive upper bound"
  - "Forward return excludes signals that cannot reach horizon (edge exclusion, not NaN)"
  - "MaxDrawdown computed per band across all 20d windows from band signals"
  - "Backtest CLI auto-fetches missing cache on demand (no separate cache step required)"

patterns-established:
  - "Forward return horizons: 5d/10d/20d with edge exclusion for incomplete data"
  - "Mandatory disclosure: BIAS_WARNING always appended to report output"

requirements-completed: [BACK-05, BACK-06]

duration: 3min
completed: 2026-03-16
---

# Phase 09 Plan 03: Backtest Report & CLI Summary

**Score band statistics with hit rates at 5d/10d/20d horizons, formatted report with mandatory bias disclosure, and cache-history/backtest CLI commands**

## Performance

- **Duration:** 3 min
- **Started:** 2026-03-16T09:37:35Z
- **Completed:** 2026-03-16T09:41:23Z
- **Tasks:** 2
- **Files modified:** 3

## Accomplishments
- computeScoreBands groups signals into 5 bands (0-20 through 80-100) with hit rates, average returns, and max drawdown per horizon
- formatBacktestReport produces human-readable table with mandatory METHODOLOGY DISCLOSURE, SURVIVORSHIP BIAS, and NOT INVESTMENT ADVICE sections
- cache-history CLI command bulk-downloads 5-year OHLCV for entire universe with progress reporting
- backtest CLI command replays scoring and reports without touching any live state files

## Task Commits

Each task was committed atomically:

1. **Task 1: Score band statistics and formatted report (TDD)** - `fc11793` (test: RED) -> `a3104e4` (feat: GREEN)
2. **Task 2: Wire cache-history and backtest CLI commands** - `af0a4a8` (feat)

## Files Created/Modified
- `src/backtest/report.ts` - Score band computation and report formatting with BIAS_WARNING
- `tests/backtest/report.test.ts` - 15 tests covering band stats, hit rates, edge cases, and disclosure
- `src/cli.ts` - Added cache-history and backtest commands

## Decisions Made
- Score 80-100 band uses inclusive upper bound (<=100) while other bands use exclusive upper bound (<max)
- Forward return computation excludes signals that cannot reach the horizon rather than producing NaN
- MaxDrawdown tracks worst peak-to-trough across all 20d windows from signals in each band
- Backtest CLI auto-fetches missing cache entries on demand so users can run backtest without running cache-history first

## Deviations from Plan

None - plan executed exactly as written.

## Issues Encountered

None.

## User Setup Required

None - no external service configuration required.

## Next Phase Readiness
- Phase 09 Backtesting is now complete (all 3 plans delivered)
- System ready for live backtesting via `npx tsx src/cli.ts backtest <ticker>`
- Bulk cache via `npx tsx src/cli.ts cache-history` before running multiple backtests

---
*Phase: 09-backtesting*
*Completed: 2026-03-16*
