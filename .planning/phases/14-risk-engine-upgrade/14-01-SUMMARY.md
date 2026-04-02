---
phase: 14-risk-engine-upgrade
plan: 01
subsystem: risk
tags: [trailing-stop, chandelier-exit, atr, regression-test, zod]

requires:
  - phase: none
    provides: standalone (first plan in phase 14)
provides:
  - RISK-04 regression snapshot locking down existing 8-rule behavior
  - TrailingStopEntry, TrailingStopState, ConsecutiveLossResult types
  - Chandelier Exit trailing stop module with ratchet-up-only guarantee
  - JSON persistence for trailing stop state
affects: [14-02, 14-03]

tech-stack:
  added: []
  patterns: [chandelier-exit-trailing-stop, ratchet-up-only-stop, regression-snapshot-testing]

key-files:
  created:
    - src/portfolio/trailing-stops.ts
    - tests/portfolio/trailing-stops.test.ts
    - tests/portfolio/risk-regression.test.ts
  modified:
    - src/portfolio/types.ts

key-decisions:
  - "Fake timers in regression test to fix monthlyLoss check using new Date()"
  - "checkTrailingStop uses strict > (not >=) for stop level comparison"
  - "Perfectly correlated fixture arrays to ensure correlation rule fires with passed=true"

patterns-established:
  - "Regression snapshot: inline snapshots with fake timers for deterministic results"
  - "Trailing stop ratchet: Math.max(existing.stopLevel, newStopLevel) pattern"

requirements-completed: [RISK-01, RISK-04]

duration: 4min
completed: 2026-03-17
---

# Phase 14 Plan 01: Risk Regression Snapshot + Chandelier Exit Trailing Stops Summary

**RISK-04 regression snapshot capturing all 8 existing rules, plus Chandelier Exit trailing stops with ratchet-up-only guarantee and Zod-validated JSON persistence**

## Performance

- **Duration:** 4 min
- **Started:** 2026-03-17T13:29:53Z
- **Completed:** 2026-03-17T13:34:00Z
- **Tasks:** 2
- **Files modified:** 4

## Accomplishments
- Regression snapshot test locks down all 8 existing risk rules with deterministic fixtures (fake timers for date stability)
- Chandelier Exit trailing stop module: computeChandelierStop, updateTrailingStop, initializeTrailingStop, checkTrailingStop
- JSON persistence with Zod schema validation (readTrailingStops/writeTrailingStops)
- v2 risk types exported: TrailingStopEntry, TrailingStopState, ConsecutiveLossResult

## Task Commits

Each task was committed atomically:

1. **Task 1: RISK-04 regression snapshot + v2 risk types** - `57992e5` (test)
2. **Task 2: Chandelier Exit trailing stops module** - `3b939cb` (feat)

## Files Created/Modified
- `tests/portfolio/risk-regression.test.ts` - Regression snapshot of all 8 risk rules with deterministic fixtures
- `src/portfolio/types.ts` - Added TrailingStopEntry, TrailingStopState, ConsecutiveLossResult types
- `src/portfolio/trailing-stops.ts` - Chandelier Exit computation, ratchet-up update, initialization, check, persistence
- `tests/portfolio/trailing-stops.test.ts` - 14 unit tests covering computation, ratchet behavior, persistence round-trip

## Decisions Made
- Used `vi.useFakeTimers()` set to 2026-03-17 to make monthlyLoss check deterministic (it uses `new Date()` internally)
- checkTrailingStop uses strict `>` comparison: close must be strictly above stop level to pass
- Fixture positions intentionally violate maxPosition (20.6%, 26.3%) and sectorExposure (46.9%) to test both pass and fail paths in regression

## Deviations from Plan

None - plan executed exactly as written.

## Issues Encountered
- Pre-existing `tsc` error in `src/portfolio/risk-v2.ts` (unused import) -- not caused by this plan, not fixed (out of scope)

## User Setup Required

None - no external service configuration required.

## Next Phase Readiness
- Regression snapshot ready to validate Plan 03 wiring does not break existing rules
- Trailing stops module ready for Plan 03 integration into checkAllRiskLimits
- Types ready for Plan 02 (VIX-adjusted sizing, consecutive loss detection)

---
*Phase: 14-risk-engine-upgrade*
*Completed: 2026-03-17*
