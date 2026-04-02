---
phase: 14-risk-engine-upgrade
plan: 02
subsystem: risk
tags: [vix, position-sizing, streak-detection, risk-management]

requires:
  - phase: 10-backtest-infra
    provides: "simulation types and backtest framework"
provides:
  - "computeVixAdjustedSize: VIX-based position size reduction"
  - "analyzeConsecutiveLosses: closed-trade loss streak analyzer"
  - "checkConsecutiveLossRisk: RiskCheckResult wrapper for streak"
  - "TradeRecord and ConsecutiveLossResult types"
affects: [14-03-integration, risk-engine, decision-scoring]

tech-stack:
  added: []
  patterns: ["RISK-04 Math.min enforcement: never increase risk above base", "reverse-walk streak detection from most recent trade"]

key-files:
  created:
    - src/portfolio/risk-v2.ts
    - tests/decision/vix-sizing.test.ts
    - tests/portfolio/risk-v2.test.ts
  modified: []

key-decisions:
  - "VIX clamped to [12, 40] with neutral at 20 for multiplier calculation"
  - "Math.min enforces RISK-04: VIX sizing never increases above base position size"
  - "Pause expiry uses most recent loss timestamp + 48h (not the 5th-from-end)"
  - "ConsecutiveLossResult defined locally in risk-v2.ts (Plan 01 has not run yet)"
  - "Test uses maxPositionPct=undefined to isolate VIX effect from position cap"

patterns-established:
  - "RISK-04 enforcement via Math.min: any sizing adjustment can only reduce, never increase"
  - "Reverse-walk pattern: count streaks from most recent trade backwards, stop at first break"

requirements-completed: [RISK-02, RISK-03]

duration: 5min
completed: 2026-03-17
---

# Phase 14 Plan 02: VIX Sizing & Consecutive Loss Detection Summary

**VIX-adjusted position sizing with [12,40] clamp and consecutive loss streak detection with 3-loss risk halving and 5-loss 48h pause as pure functions in risk-v2.ts**

## Performance

- **Duration:** 5 min
- **Started:** 2026-03-17T13:29:49Z
- **Completed:** 2026-03-17T13:34:54Z
- **Tasks:** 2
- **Files modified:** 3

## Accomplishments
- computeVixAdjustedSize reduces position size proportionally to VIX level, capped by Math.min to never exceed base
- analyzeConsecutiveLosses walks closed SELL trades backwards, pairing each with its BUY to determine win/loss
- 3+ consecutive losses halve risk to 1%, 5+ trigger 48h entry pause with expiry timestamp
- 20 tests total (8 VIX sizing + 12 streak detection) all passing with zero type errors

## Task Commits

Each task was committed atomically:

1. **Task 1: VIX-adjusted position sizing** - `7dab3ff` (feat)
2. **Task 2: Consecutive loss streak detection** - `6f82f00` (feat)

## Files Created/Modified
- `src/portfolio/risk-v2.ts` - VIX sizing wrapper, streak analyzer, risk check, types
- `tests/decision/vix-sizing.test.ts` - 8 tests for VIX multiplier across all ranges
- `tests/portfolio/risk-v2.test.ts` - 12 tests for streak detection and risk check wrapper

## Decisions Made
- VIX clamped to [12, 40] with neutral at 20: prevents extreme multipliers while covering realistic VIX range
- Math.min enforces RISK-04: VIX sizing can only reduce position size, never increase above base
- Pause expiry uses most recent loss timestamp + 48h (the trade completing the streak, not the oldest)
- ConsecutiveLossResult defined locally since Plan 01 has not run yet
- Tests use maxPositionPct=undefined to isolate VIX effect from existing position cap logic

## Deviations from Plan

### Auto-fixed Issues

**1. [Rule 1 - Bug] Fixed test expectations for maxPositionPct cap interaction**
- **Found during:** Task 1 (VIX sizing tests)
- **Issue:** Plan specified maxPositionPct=10 but that caps baseShares at 45 (not 128 as plan assumed)
- **Fix:** Changed maxPositionPct to undefined in tests to isolate VIX effect; baseShares correctly = 128
- **Files modified:** tests/decision/vix-sizing.test.ts
- **Verification:** All 8 tests pass with correct expected values
- **Committed in:** 7dab3ff (Task 1 commit)

**2. [Rule 1 - Bug] Fixed 48h pause timestamp using most recent loss**
- **Found during:** Task 2 (consecutive loss streak)
- **Issue:** Initial implementation tracked 5th-from-end loss timestamp instead of most recent
- **Fix:** Changed to use most recent loss timestamp for pause expiry calculation
- **Files modified:** src/portfolio/risk-v2.ts
- **Verification:** 5-loss pause test passes with correct expiry timestamp
- **Committed in:** 6f82f00 (Task 2 commit)

---

**Total deviations:** 2 auto-fixed (2 bugs)
**Impact on plan:** Both fixes necessary for correctness. No scope creep.

## Issues Encountered
None beyond the auto-fixed deviations above.

## User Setup Required
None - no external service configuration required.

## Next Phase Readiness
- risk-v2.ts module ready for Plan 03 integration into main risk engine
- All exports (computeVixAdjustedSize, analyzeConsecutiveLosses, checkConsecutiveLossRisk) available for wiring
- TradeRecord type matches state/trade-history.json shape

## Self-Check: PASSED

- [x] src/portfolio/risk-v2.ts exists
- [x] tests/decision/vix-sizing.test.ts exists
- [x] tests/portfolio/risk-v2.test.ts exists
- [x] Commit 7dab3ff exists
- [x] Commit 6f82f00 exists
- [x] 20/20 tests passing
- [x] tsc --noEmit clean

---
*Phase: 14-risk-engine-upgrade*
*Completed: 2026-03-17*
