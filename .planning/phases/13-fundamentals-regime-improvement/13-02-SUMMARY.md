---
phase: 13-fundamentals-regime-improvement
plan: 02
subsystem: analysis
tags: [regime, breadth, SMA200, hysteresis, feature-flags]

requires:
  - phase: 13-fundamentals-regime-improvement/01
    provides: "Insider bonus in computeCompositeScore, buildScorecard wiring"
provides:
  - "Universe-based breadth computation (computeUniverseBreadth)"
  - "Asymmetric confirmation: 2 days downgrade, 3 days upgrade"
  - "GO-threshold hysteresis with +/-2 buffer"
  - "readPreviousDecision for scorecard cache lookup without TTL"
affects: [phase-14-technical, phase-15-optimizer]

tech-stack:
  added: []
  patterns: [asymmetric-confirmation, hysteresis-threshold, feature-flag-gated-v2]

key-files:
  created: []
  modified:
    - src/analysis/regime.ts
    - src/decision/scoring.ts
    - src/decision/scorecard.ts
    - src/journal/scorecard-cache.ts
    - src/cli.ts
    - tests/analysis/regime.test.ts
    - tests/decision/scoring.test.ts

key-decisions:
  - "Breadth threshold changed from 0.98 to 0.60 unconditionally (safe for both v1 RSP/SPY ~0.29 and v2 universe 0-1)"
  - "Asymmetric confirmation: downgrades=2 days, upgrades=3 days via REGIME_ORDER map"
  - "readPreviousDecision intentionally has NO TTL -- previous decision direction is always relevant for hysteresis"
  - "fetchUniverseBreadthRatio samples top 50 stocks by marketCap with batch size 5 for concurrency control"

patterns-established:
  - "Asymmetric confirmation: REGIME_ORDER map determines direction, lower order = downgrade = faster"
  - "Hysteresis pattern: previous decision adjusts threshold by +/-2 to prevent oscillation"
  - "No-TTL cache read: readPreviousDecision bypasses readScorecardCache TTL for decision direction"

requirements-completed: [REG-01, REG-02, REG-03]

duration: 8min
completed: 2026-03-17
---

# Phase 13 Plan 02: Regime Detection V2 Summary

**Universe-based breadth (0.60 threshold), asymmetric confirmation (2-day downgrade/3-day upgrade), and GO-threshold hysteresis (+/-2 buffer) behind v2_regime_detection feature flag**

## Performance

- **Duration:** 8 min
- **Started:** 2026-03-17T08:47:22Z
- **Completed:** 2026-03-17T08:55:42Z
- **Tasks:** 2
- **Files modified:** 7

## Accomplishments
- Fixed broken breadth signal: threshold changed from 0.98 (never fires with RSP/SPY ~0.29) to 0.60
- Added universe-based breadth using SMA200 of top 50 stocks by market cap (behind v2_regime_detection flag)
- Asymmetric confirmation prevents slow risk-off reactions: downgrades in 2 days, upgrades in 3 days
- GO-threshold hysteresis with +/-2 buffer prevents whipsaw decisions for borderline stocks
- Previous decision read from scorecard cache (no TTL) and wired through buildScorecard to production

## Task Commits

Each task was committed atomically (TDD: RED then GREEN):

1. **Task 1: Universe-based breadth and asymmetric confirmation**
   - `5a8b3c7` (test: failing tests for breadth, confirmation, updateRegimeStateV2)
   - `cbcd4aa` (feat: implementation + existing test fixes for 0.60 threshold)
2. **Task 2: GO-threshold hysteresis with call-site wiring**
   - `0a71dc0` (test: failing tests for hysteresis)
   - `219db8a` (feat: implementation + CLI wiring)

## Files Created/Modified
- `src/analysis/regime.ts` - computeUniverseBreadth, getConfirmationDays, updateRegimeStateV2, fetchUniverseBreadthRatio, breadth threshold 0.60
- `src/decision/scoring.ts` - getGoThresholdWithHysteresis, previousDecision param in computeCompositeScore
- `src/decision/scorecard.ts` - previousDecision param wired through buildScorecard
- `src/journal/scorecard-cache.ts` - readPreviousDecision (no TTL for decision field)
- `src/cli.ts` - score-idea reads previous decision before building scorecard
- `tests/analysis/regime.test.ts` - 19 new tests (breadth, confirmation days, asymmetric v2)
- `tests/decision/scoring.test.ts` - 11 new tests (hysteresis, previousDecision backward compat)

## Decisions Made
- Breadth threshold changed from 0.98 to 0.60 unconditionally -- safe for both v1 (RSP/SPY ~0.29 never fires either way) and v2 (universe 0-1 range where 0.60 is meaningful)
- REGIME_ORDER map: RISK_ON=4, TRANSITION_UP=3, VOLATILE=2, TRANSITION_DOWN=1, RISK_OFF=0. Lower order = downgrade = faster confirmation
- readPreviousDecision bypasses readScorecardCache 1-hour TTL because decision direction is always relevant regardless of score freshness
- fetchUniverseBreadthRatio uses Promise.allSettled with batch size 5 for graceful individual ticker failures

## Deviations from Plan

### Auto-fixed Issues

**1. [Rule 1 - Bug] Updated 3 existing tests for new 0.60 breadth threshold**
- **Found during:** Task 1 (GREEN phase)
- **Issue:** Existing tests used breadthRatio 0.9 expecting "not bullish" but 0.9 > 0.60 now counts as bullish
- **Fix:** Changed breadthRatio from 0.9 to 0.5 in TRANSITION_UP, TRANSITION_DOWN, and RISK_OFF test fixtures
- **Files modified:** tests/analysis/regime.test.ts
- **Verification:** All 42 regime tests pass
- **Committed in:** cbcd4aa (Task 1 GREEN commit)

---

**Total deviations:** 1 auto-fixed (1 bug: test data adjustment for threshold change)
**Impact on plan:** Expected consequence of threshold change. Test intent preserved, only fixture values updated.

## Issues Encountered
None

## User Setup Required
None - no external service configuration required.

## Next Phase Readiness
- Phase 13 complete (both plans executed)
- v2_regime_detection feature flag ready for activation when desired
- Hysteresis active in production via CLI score-idea (reads previous decision from cache)
- Ready for Phase 14 (Technical Analysis improvements) and Phase 15 (Optimizer)

---
*Phase: 13-fundamentals-regime-improvement*
*Completed: 2026-03-17*
