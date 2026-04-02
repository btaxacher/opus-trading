---
phase: 11-pattern-calibration
plan: 02
subsystem: analysis
tags: [pattern-detection, breakout, mean-reversion, gap-and-go, calibration]

requires:
  - phase: 11-pattern-calibration
    plan: 01
    provides: PatternThresholdOverrides, injectable detectPatterns
provides:
  - Tightened breakout detector (RSI >= 55, 3-bar rising volume)
  - Tightened mean-reversion detector (SMA200 slope check)
  - Tightened gap-and-go detector (2% minimum gap)
affects: [11-03-PLAN (per-pattern WFA will use calibrated patterns)]

tech-stack:
  added: []
  patterns: [helper function extraction, SMA200 slope computation]

key-files:
  created: []
  modified:
    - src/analysis/technical.ts
    - src/backtest/engine.ts
    - tests/analysis/technical.test.ts

key-decisions:
  - "hasRisingVolume helper checks strictly monotonic increasing for last N bars"
  - "SMA200 slope computed from 21-value history within detectPatterns, graceful fallback if insufficient data"
  - "Gap threshold uses strict inequality (> 0.02, not >=) per behavior spec"

patterns-established:
  - "Guard pattern: insufficient data causes graceful skip rather than error"

requirements-completed: [PC-02, PC-03, PC-04]

duration: 4min
completed: 2026-03-17
---

# Phase 11 Plan 02: Tighten Pattern Detector Guards Summary

**Empirically motivated guards for breakout, mean-reversion, and gap-and-go patterns to reduce false signals**

## Performance

- **Duration:** ~4 min
- **Completed:** 2026-03-17
- **Tasks:** 2 (RED tests + GREEN implementation)
- **Files modified:** 3

## Accomplishments
- Breakout now requires RSI >= 55 (was 50) AND 3-bar strictly rising volume
- Mean-reversion now checks SMA200 20-bar slope is positive (falling SMA200 = bear trap, rejected)
- Gap-and-go threshold raised to 2% minimum gap (was 1.5%)
- All 34 technical tests pass, full suite 595 tests green
- All changes overridable via PatternThresholdOverrides from Plan 01

## Task Commits

1. **Task 1: RED - failing tests for all three pattern guards** - `3430fd1` (test)
2. **Task 2: GREEN - implement tightened detectors** - `08b0613` (feat)

## Files Modified
- `src/analysis/technical.ts` - rsiMin=55, gapPct=0.02, hasRisingVolume helper, SMA200 slope check in detectMeanReversion
- `src/backtest/engine.ts` - Comment documenting 220-bar requirement for SMA200 slope check
- `tests/analysis/technical.test.ts` - 10+ new tests covering all edge cases per behavior spec

## Deviations from Plan
None.

## Issues Encountered
None.

## Next Phase Readiness
- All three pattern detectors now have empirically motivated guards
- Ready for Plan 03: per-pattern WFA pipeline to measure calibrated pattern performance

---
*Phase: 11-pattern-calibration*
*Completed: 2026-03-17*
