---
phase: 04-decision-engine-risk-management-trade-execution
plan: 02
subsystem: risk
tags: [risk-management, pearson-correlation, circuit-breaker, position-sizing, portfolio]

requires:
  - phase: 01-foundation
    provides: PortfolioState, NAVSnapshot types, Config with riskLimits, PriceMap
  - phase: 03-fundamental-regime-sentiment
    provides: RegimeState with exposureCap for regime-dependent exposure limits
provides:
  - RiskCheckResult typed interface for all risk rule outputs
  - 8 individual risk check functions (position, sector, cash, exposure, drawdown, monthly, daily, correlation)
  - pearsonCorrelation utility for cross-asset correlation analysis
  - checkAllRiskLimits aggregator function
affects: [04-03, 04-04, cli-risk-check]

tech-stack:
  added: []
  patterns: [pure-functions, typed-results, advisory-risk-engine]

key-files:
  created:
    - src/portfolio/risk.ts
    - tests/portfolio/risk.test.ts
  modified: []

key-decisions:
  - "Daily loss 3% and max correlation 3 pairs hardcoded as constants (not in ConfigSchema per requirements)"
  - "Regime exposure cap from regimeState.exposureCap, not config.maxGrossExposurePct"
  - "Risk engine is advisory only: reports violations, does not block trade recording"
  - "Correlated positions check returns passed=true for pairs within maxCorrelated threshold, failed for all pairs when threshold exceeded"

patterns-established:
  - "RiskCheckResult pattern: { rule, passed, currentValue, limit, description, severity }"
  - "Circuit-breaker severity for drawdown, monthly loss, and daily loss rules"
  - "Pure risk check functions: receive computed NAV and prices as parameters, no file I/O"

requirements-completed: [RISK-01, RISK-02, RISK-04, RISK-05, RISK-06, RISK-07, RISK-08, RISK-09]

duration: 3min
completed: 2026-03-15
---

# Phase 04 Plan 02: Risk Management Engine Summary

**8 pure risk-check functions with typed RiskCheckResult, Pearson correlation utility, and circuit breaker severity for drawdown/monthly/daily loss rules**

## Performance

- **Duration:** 3 min
- **Started:** 2026-03-15T14:33:56Z
- **Completed:** 2026-03-15T14:36:48Z
- **Tasks:** 1 (TDD: RED + GREEN)
- **Files modified:** 2

## Accomplishments
- All 8 risk rules implemented as pure functions with typed RiskCheckResult returns
- Pearson correlation handles edge cases (insufficient data, constant series, mismatched lengths)
- Circuit breakers return 'circuit-breaker' severity with actionable descriptions (50% reduction, trading halt, 48h pause)
- checkAllRiskLimits aggregates all checks into a flat readonly array
- 25 tests covering all rules, edge cases, and aggregation

## Task Commits

Each task was committed atomically:

1. **Task 1 RED: Risk check tests** - `be39fb9` (test)
2. **Task 1 GREEN: Risk management implementation** - `dd5652c` (feat)

## Files Created/Modified
- `src/portfolio/risk.ts` - Risk engine with 8 rules, Pearson correlation, and aggregator
- `tests/portfolio/risk.test.ts` - 25 unit tests covering all risk rules and edge cases

## Decisions Made
- Daily loss 3% threshold and max 3 correlated pairs are hardcoded constants (not in ConfigSchema per RISK-09 requirement)
- Gross exposure uses regimeState.exposureCap (regime-dependent 40-90%), not config.maxGrossExposurePct (overall maximum)
- Risk engine is advisory: reports violations but does not block trade recording (trades already executed at Scalable Capital)
- Correlated positions: when pairs exceed maxCorrelated threshold, ALL correlated pairs are marked as failed

## Deviations from Plan

None - plan executed exactly as written.

## Issues Encountered
- Floating point precision in daily loss test (3.5000000000000004 vs 3.5) - fixed with toBeCloseTo assertion

## User Setup Required
None - no external service configuration required.

## Next Phase Readiness
- Risk engine ready for integration with CLI risk-check command
- RiskCheckResult type available for decision engine consumption
- checkAllRiskLimits ready for trade-recording workflow integration

---
*Phase: 04-decision-engine-risk-management-trade-execution*
*Completed: 2026-03-15*
