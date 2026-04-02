---
phase: 10-backtest-infrastructure
plan: 02
subsystem: backtest
tags: [simulation, portfolio, position-sizing, slippage, equity-curve, sharpe, sortino, drawdown]

requires:
  - phase: 10-backtest-infrastructure/01
    provides: "Type contracts (PortfolioSimConfig, SimulatedTrade, SimulationResult, DailySignal)"
provides:
  - "simulatePortfolio() pure function for portfolio-level signal replay"
  - "Equity curve generation with NAV snapshots"
  - "Performance metrics: Sharpe, Sortino, MaxDrawdown, WinRate, AvgRR"
  - "Per-pattern stats aggregation (ready for Phase 11)"
affects: [10-backtest-infrastructure/03, 11-pattern-signals, 15-walk-forward]

tech-stack:
  added: []
  patterns: [pure-function-simulation, exit-before-entry-processing, force-close-at-end]

key-files:
  created:
    - src/backtest/portfolio-simulator.ts
    - tests/backtest/portfolio-simulator.test.ts
  modified: []

key-decisions:
  - "Stop-loss at 7% below close (mechanical rule for simulation, ATR-based stops in Phase 14)"
  - "Pattern set to null on all trades until Phase 11 extends DailySignal"
  - "Exits processed before entries each day to free cash"
  - "Force-close remaining positions at end of simulation with exitReason='signal'"
  - "Risk-free rate 3% (ECB 3-month approximate) for Sharpe/Sortino"

patterns-established:
  - "Exit-before-entry: Process all exits before entries on each trading day"
  - "Force-close: Auto-close positions at end of data with exitReason='signal'"
  - "Slippage model: BUY at close*(1+pct), SELL at close*(1-pct)"

requirements-completed: [BT-01, BT-02]

duration: 5min
completed: 2026-03-16
---

# Phase 10 Plan 02: Portfolio Simulator Summary

**Pure-function portfolio simulator with position sizing (2%/15%), slippage, 3 exit rules, and full metrics (Sharpe/Sortino/MaxDD/WinRate/AvgRR)**

## Performance

- **Duration:** 5 min
- **Started:** 2026-03-16T19:03:40Z
- **Completed:** 2026-03-16T19:08:28Z
- **Tasks:** 1
- **Files modified:** 2

## Accomplishments
- Built simulatePortfolio() pure function consuming DailySignal arrays with zero I/O
- Position sizing via computePositionSize with 2% risk budget and 15% NAV cap
- Three exit rules: stop-loss (7%), score-exit (below threshold), time-exit (maxHoldingDays)
- Equity curve with daily NAV snapshots (cash + invested)
- Full metrics computation: Sharpe, Sortino, MaxDrawdown, WinRate, AvgRR, TotalReturn
- Per-pattern stats aggregation ready for Phase 11 (currently empty, all patterns null)
- 16 tests covering all behaviors

## Task Commits

Each task was committed atomically:

1. **Task 1 RED: Failing tests** - `f26b182` (test)
2. **Task 1 GREEN: Portfolio simulator implementation** - `6acf2dc` (feat)

## Files Created/Modified
- `src/backtest/portfolio-simulator.ts` - Pure-function portfolio simulator (310 lines)
- `tests/backtest/portfolio-simulator.test.ts` - 16 test cases covering all behaviors

## Decisions Made
- Stop-loss at 7% below close as simplified mechanical rule (ATR-based stops planned for Phase 14)
- Pattern field set to null on all trades until Phase 11 extends DailySignal with pattern data
- Exit processing before entry processing each day to maximize available cash
- Force-close at end-of-data uses exitReason='signal' to distinguish from other exit types
- Risk-free rate set to 3% annual (ECB 3-month approximate) for Sharpe/Sortino computation

## Deviations from Plan

### Auto-fixed Issues

**1. [Rule 1 - Bug] Fixed stop-loss re-entry test case**
- **Found during:** Task 1 (GREEN phase)
- **Issue:** Test for stop-loss exit used high composite score on exit day, causing re-entry on same day after stop-loss sell
- **Fix:** Adjusted test signal to use score below goThreshold on stop-loss day to prevent re-entry
- **Files modified:** tests/backtest/portfolio-simulator.test.ts
- **Verification:** All 16 tests pass
- **Committed in:** 6acf2dc (part of task commit)

---

**Total deviations:** 1 auto-fixed (1 bug in test data)
**Impact on plan:** Minor test data fix, no scope change.

## Issues Encountered
None - implementation followed the plan algorithm closely.

## User Setup Required
None - no external service configuration required.

## Next Phase Readiness
- simulatePortfolio() ready for Plan 03 (CLI/reporting integration)
- Per-pattern stats ready for Phase 11 extension
- Walk-forward analysis (Phase 15) can build on this simulator
- All 563 existing tests still pass (no regressions)

---
*Phase: 10-backtest-infrastructure*
*Completed: 2026-03-16*
