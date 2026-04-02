---
phase: 04-decision-engine-risk-management-trade-execution
plan: 01
subsystem: decision
tags: [scoring, composite-score, position-sizing, scorecard, ranking]

requires:
  - phase: 02-core-analysis-technical-indicators-universe
    provides: TechnicalResult, TechnicalScore, DetectedPattern types
  - phase: 03-fundamental-regime-sentiment-analysis
    provides: FundamentalResult, RegimeState, SentimentResult, RegimeName types
provides:
  - CompositeScore, Scorecard, ScoringDecision, RankedIdea types
  - computeCompositeScore, computePositionSize, regimeToScore, normalizeSentiment functions
  - buildScorecard, rankScorecards functions
affects: [04-02, 04-03, 05-journal-learning-system]

tech-stack:
  added: []
  patterns: [pure-function-scoring, 4-factor-weighted-composite, integer-share-flooring]

key-files:
  created:
    - src/decision/types.ts
    - src/decision/scoring.ts
    - src/decision/scorecard.ts
    - tests/decision/scoring.test.ts
    - tests/decision/scorecard.test.ts
  modified: []

key-decisions:
  - "regimeToScore maps to fixed scores (90/70/50/30/15), distinct from exposureCap"
  - "Sentiment normalized from [-100,+100] to [0,100] via (raw+100)/2 with clamping"
  - "Null fundamental/sentiment degrade gracefully to 0 score"
  - "Position sizing uses Math.abs for entry-stop delta (supports short scenarios)"

patterns-established:
  - "Pure scoring functions: all scoring is side-effect-free and testable in isolation"
  - "Graceful null degradation: missing analysis modules produce 0 score, not errors"

requirements-completed: [DECS-01, DECS-02, DECS-03, DECS-04, RISK-03]

duration: 3min
completed: 2026-03-15
---

# Phase 04 Plan 01: Decision Scoring & Scorecard Summary

**4-factor weighted composite scoring with position sizing, scorecard aggregation, and idea ranking**

## Performance

- **Duration:** 3 min
- **Started:** 2026-03-15T14:33:46Z
- **Completed:** 2026-03-15T14:37:00Z
- **Tasks:** 2
- **Files modified:** 5

## Accomplishments
- Composite scoring with configurable weights (f:0.30, t:0.35, s:0.10, r:0.25) and decision thresholds
- Position sizing with 2% NAV risk budget and integer share flooring
- Scorecard builder aggregating all analysis modules into single trade recommendation
- Idea ranking with per-idea reasoning text identifying top contributing factor

## Task Commits

Each task was committed atomically:

1. **Task 1: Decision types and composite scoring with position sizing** - `5694bb2` (feat)
2. **Task 2: Scorecard building and idea ranking** - `fd96046` (feat)

## Files Created/Modified
- `src/decision/types.ts` - CompositeScore, Scorecard, ScoringDecision, RankedIdea types
- `src/decision/scoring.ts` - regimeToScore, normalizeSentiment, computeCompositeScore, computePositionSize
- `src/decision/scorecard.ts` - buildScorecard (8-param), rankScorecards with reasoning
- `tests/decision/scoring.test.ts` - 23 tests covering scoring, normalization, thresholds, sizing
- `tests/decision/scorecard.test.ts` - 11 tests covering scorecard building, ranking, graceful degradation

## Decisions Made
- regimeToScore maps to fixed scores (RISK_ON=90, TRANSITION_UP=70, VOLATILE=50, TRANSITION_DOWN=30, RISK_OFF=15), distinct from exposureCap
- Sentiment normalization uses (raw+100)/2 with input clamping to [-100,100]
- Null fundamental/sentiment degrade gracefully to 0 score (no errors)
- Position sizing uses Math.abs for entry-stop delta to support short scenarios

## Deviations from Plan

None - plan executed exactly as written.

## Issues Encountered

None

## User Setup Required

None - no external service configuration required.

## Next Phase Readiness
- Decision types and scoring functions ready for risk management (04-02) and trade execution (04-03)
- buildScorecard and rankScorecards ready for CLI score-idea command integration

---
*Phase: 04-decision-engine-risk-management-trade-execution*
*Completed: 2026-03-15*
