---
phase: 13-fundamentals-regime-improvement
plan: 01
subsystem: analysis
tags: [fcf-yield, sector-relative-pe, insider-bonus, feature-flag, fundamental-scoring]

requires:
  - phase: 03-fundamental
    provides: FundamentalScore, computeValuationScore, FMPKeyMetrics interface
  - phase: 04-decision
    provides: computeCompositeScore, buildScorecard, CompositeScore interface
provides:
  - "computeFCFYield, computeMedian, computeMAD, computeSectorRelativePE pure functions"
  - "computeValuationScoreV2 with FCF Yield + sector-relative P/E + P/B"
  - "v2_fundamental_scoring feature flag gating"
  - "Insider bonus (up to +5) in composite score via insiderScore param"
  - "enterpriseValue and freeCashflow fields in FMPKeyMetrics and Yahoo adapter"
affects: [13-02, 14-optimizer, 15-backtest]

tech-stack:
  added: []
  patterns: [feature-flag-gated-v2-scoring, additive-bonus-model, mad-based-z-score]

key-files:
  created: []
  modified:
    - src/data/fmp.ts
    - src/data/yahoo-fundamentals.ts
    - src/analysis/types.ts
    - src/analysis/fundamental.ts
    - src/decision/types.ts
    - src/decision/scoring.ts
    - src/decision/scorecard.ts
    - tests/analysis/fundamental.test.ts
    - tests/decision/scoring.test.ts

key-decisions:
  - "FCF Yield uses FCF/EV (not P/FCF ratio) as primary value indicator in v2"
  - "Sector-relative P/E uses MAD-based modified z-score instead of standard deviation"
  - "Insider bonus is additive (0-5 pts) applied before decision threshold, not a weighted component"
  - "buildScorecard passes insiderActivity?.score to computeCompositeScore for production wiring"

patterns-established:
  - "Additive bonus model: insider score adds 0-5 points without changing weight distribution"
  - "MAD-based z-score: more robust than stddev for small sector samples with outliers"
  - "Fallback chain: sector-relative PE falls back to absolute thresholds when < 3 sector samples"

requirements-completed: [FUND-01, FUND-02, FUND-03]

duration: 4min
completed: 2026-03-17
---

# Phase 13 Plan 01: Fundamental Scoring V2 Summary

**FCF Yield and sector-relative P/E replace absolute valuation thresholds behind v2_fundamental_scoring flag, with insider activity bonus (+5 max) wired into composite score**

## Performance

- **Duration:** 4 min
- **Started:** 2026-03-17T08:39:38Z
- **Completed:** 2026-03-17T08:43:50Z
- **Tasks:** 2
- **Files modified:** 9

## Accomplishments
- FCF Yield (FCF/EV) replaces P/FCF ratio as value indicator with full edge case handling (null, NaN, negative/zero EV)
- Sector-relative P/E using MAD-based z-score replaces absolute 15/25 thresholds, with fallback for insufficient data
- Insider activity score adds up to +5 bonus points to composite, wired through buildScorecard to production
- All v1 behavior preserved when feature flag is off (backward compatible)

## Task Commits

Each task was committed atomically:

1. **Task 1: FCF Yield scoring and EV/FCF data fetching** - `689406f` (feat)
2. **Task 2: Insider bonus integration into composite score** - `0e2177c` (feat)

## Files Created/Modified
- `src/data/fmp.ts` - Added enterpriseValue and freeCashflow fields to FMPKeyMetrics interface
- `src/data/yahoo-fundamentals.ts` - Extract EV and FCF from Yahoo Finance quoteSummary
- `src/analysis/types.ts` - Added fcfYield and sectorRelativePE optional fields to FundamentalScore
- `src/analysis/fundamental.ts` - Added 8 pure v2 functions + updated computeFundamentalScore/analyzeFundamental
- `src/decision/types.ts` - Added insiderBonus field to CompositeScore interface
- `src/decision/scoring.ts` - Added insiderScore param to computeCompositeScore with bonus calculation
- `src/decision/scorecard.ts` - Wired insiderActivity?.score into computeCompositeScore call
- `tests/analysis/fundamental.test.ts` - 26 new tests (53 total)
- `tests/decision/scoring.test.ts` - 7 new tests (39 total)

## Decisions Made
- FCF Yield uses FCF/EV (not P/FCF ratio) as primary value indicator -- more comparable across capital structures
- MAD-based modified z-score for sector-relative P/E -- more robust than stddev for small sector samples
- Insider bonus is additive (0-5 pts) applied before decision threshold -- can push borderline stocks over GO
- buildScorecard passes insiderActivity?.score directly to computeCompositeScore -- ensures insider data flows through in production

## Deviations from Plan

None - plan executed exactly as written.

## Issues Encountered
None

## User Setup Required
None - no external service configuration required.

## Next Phase Readiness
- v2 fundamental scoring ready for activation via `v2_fundamental_scoring: true` in config.featureFlags
- Insider bonus active by default (no flag needed) once insiderActivity data is passed
- Sector P/E data collection (from universe.json peers) needed for full v2 activation
- Ready for Plan 02 (regime improvement) and eventual Phase 15 (optimizer/backtest)

## Self-Check: PASSED

All 9 modified files exist. Both task commits (689406f, 0e2177c) verified in git log. 92 tests pass across both test files. TypeScript build clean.

---
*Phase: 13-fundamentals-regime-improvement*
*Completed: 2026-03-17*
