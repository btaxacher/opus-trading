---
phase: 08-insider-watcher
plan: 01
subsystem: analysis
tags: [insider-trading, fmp, zod, scoring, sec-form4]

requires:
  - phase: 01-foundation
    provides: FMP data layer pattern (getCached, TTL, Zod schemas)
provides:
  - fetchInsiderTrades function in fmp.ts
  - computeInsiderScore function in insider.ts
  - InsiderActivity and InsiderTradeSummary types
  - inferRoleWeight utility for C-suite detection
affects: [08-insider-watcher-02, decision-scorecard]

tech-stack:
  added: []
  patterns: [role-weighted scoring, recency decay, sliding-window cluster detection]

key-files:
  created:
    - src/analysis/insider.ts
    - tests/analysis/insider.test.ts
  modified:
    - src/data/fmp.ts
    - tests/data/fmp.test.ts

key-decisions:
  - "P-Purchase only scoring -- S-Sale, M-Exempt, A-Award excluded from insider signal"
  - "Role weight map: CEO=1.0 > CFO=0.85 > COO/President=0.80 > Director/Board=0.60 > VP=0.50 > Unknown=0.30"
  - "Cluster detection uses 30-day sliding window requiring 3+ purchases"
  - "Score formula: sum(roleWeight * min(value/100k, 10) * recencyFactor) * 10, capped at 100"

patterns-established:
  - "Insider scoring pattern: filter by transaction type, apply role weighting, recency decay, normalize to 0-100"

requirements-completed: [INSD-01, INSD-02, INSD-03, INSD-05]

duration: 2min
completed: 2026-03-16
---

# Phase 08 Plan 01: Insider Data Layer & Scoring Summary

**FMP insider trade fetcher with Zod schema and scoring engine using role weighting, recency decay, and cluster detection**

## Performance

- **Duration:** 2 min
- **Started:** 2026-03-16T08:30:15Z
- **Completed:** 2026-03-16T08:32:30Z
- **Tasks:** 2
- **Files modified:** 4

## Accomplishments
- FMPInsiderTradeSchema with Zod validation and sensible defaults for optional fields
- fetchInsiderTrades using 24h cache (TTL.FUNDAMENTALS) via getCached pattern
- computeInsiderScore producing 0-100 score from P-Purchase transactions with role weighting and recency decay
- Cluster detection flagging 3+ insider purchases within 30-day sliding window
- 18 new tests (4 for fetcher, 14 for scoring)

## Task Commits

Each task was committed atomically:

1. **Task 1: FMP insider trades fetcher with Zod schema** - `040733d` (feat)
2. **Task 2: Insider scoring module with role weighting and cluster detection** - `08e3ccb` (feat)

## Files Created/Modified
- `src/data/fmp.ts` - Added FMPInsiderTradeSchema and fetchInsiderTrades function
- `src/analysis/insider.ts` - New module: computeInsiderScore, inferRoleWeight, InsiderActivity types
- `tests/data/fmp.test.ts` - 4 new tests for insider trade fetcher
- `tests/analysis/insider.test.ts` - 14 tests for scoring, role weighting, cluster detection

## Decisions Made
- P-Purchase only scoring: S-Sale, M-Exempt, A-Award transactions excluded from insider signal
- Role weight hierarchy: CEO=1.0 > CFO=0.85 > COO/President=0.80 > Director/Board=0.60 > VP=0.50 > Unknown=0.30
- Cluster detection uses 30-day sliding window requiring 3+ purchases
- Score formula: sum(roleWeight * min(value/100k, 10) * recencyFactor) * 10, capped at 100
- Default lookback period: 90 days

## Deviations from Plan

None - plan executed exactly as written.

## Issues Encountered
None

## User Setup Required
None - no external service configuration required.

## Next Phase Readiness
- Insider data layer and scoring engine complete
- Ready for Plan 02: CLI integration and scorecard incorporation
- fetchInsiderTrades and computeInsiderScore exported and tested

---
*Phase: 08-insider-watcher*
*Completed: 2026-03-16*
