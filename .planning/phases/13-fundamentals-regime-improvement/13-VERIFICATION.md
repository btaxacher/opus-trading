---
phase: 13-fundamentals-regime-improvement
verified: 2026-03-17T10:01:00Z
status: passed
score: 15/15 must-haves verified
re_verification: false
---

# Phase 13: Fundamentals & Regime Improvement Verification Report

**Phase Goal:** Fundamental scoring uses FCF yield and sector-relative P/E instead of absolute thresholds, insider activity contributes to the composite score, and regime detection uses better breadth data with asymmetric confirmation
**Verified:** 2026-03-17T10:01:00Z
**Status:** passed
**Re-verification:** No — initial verification

---

## Goal Achievement

### Observable Truths

| # | Truth | Status | Evidence |
|---|-------|--------|---------|
| 1 | FCF Yield (FCF/EV) used as primary value indicator when v2 flag enabled | VERIFIED | `computeFCFYield` in fundamental.ts:107; `computeValuationScoreV2` uses it at line 198; `computeFundamentalScore` gates on `isFeatureEnabled(config, 'v2_fundamental_scoring')` |
| 2 | P/E scoring uses z-score vs sector median instead of absolute 15/25 thresholds | VERIFIED | `computeSectorRelativePE` (MAD-based) at fundamental.ts:138; `scoreSectorRelativePE` dispatches on z < -1, z <= 0 at line 168 |
| 3 | Companies with negative EV or non-finite FCF get null yield | VERIFIED | `computeFCFYield` guards null, !isFinite, EV <= 0 at lines 111-113 |
| 4 | Sectors with fewer than 3 valid P/E values fall back to absolute thresholds | VERIFIED | `computeSectorRelativePE` returns null when `validPEs.length < 3` (line 143); `scoreSectorRelativePE` falls back to PE < 15 / < 25 when result is null |
| 5 | Insider activity score adds up to +5 bonus points to composite score | VERIFIED | `computeCompositeScore` in scoring.ts: `insiderBonus = insiderScore != null ? Math.min(insiderScore * 0.05, 5) : 0` at line 100 |
| 6 | Stocks without insider buying are not penalized (bonus model, not weight) | VERIFIED | When insiderScore is null/undefined/0, insiderBonus = 0; existing weights unchanged |
| 7 | All v1 behavior preserved when feature flag is off | VERIFIED | `computeFundamentalScore` uses `computeValuationScore` (v1) when flag off (line 228-230); `updateRegimeState` used when v2_regime_detection off (line 426) |
| 8 | buildScorecard passes insiderActivity.score to computeCompositeScore | VERIFIED | scorecard.ts line 65: `insiderActivity?.score ?? null` passed as 7th arg |
| 9 | Breadth ratio computed from universe stocks above SMA200 | VERIFIED | `fetchUniverseBreadthRatio` in regime.ts:317 — fetches top 50 by marketCap, computes SMA200 per stock, calls `computeUniverseBreadth` |
| 10 | Breadth threshold is 0.60 (not the broken 0.98) | VERIFIED | `classifyRegimeFromSignals` line 114: `if (signals.breadthRatio > 0.60) bullishCount++` |
| 11 | Regime downgrades confirm in 2 days, upgrades confirm in 3 days | VERIFIED | `getConfirmationDays` uses REGIME_ORDER map: newOrder < currentOrder returns 2, else 3 (lines 87-94); `updateRegimeStateV2` calls it (line 276) |
| 12 | GO-threshold has +/-2 hysteresis: 'go' lowers by 2, 'hold' raises by 2 | VERIFIED | `getGoThresholdWithHysteresis` in scoring.ts:56-64; `scoreToDecision` uses it when previousDecision provided (lines 72-74) |
| 13 | Fallback to RSP/SPY breadth if universe SMA200 data unavailable | VERIFIED | `analyzeRegime` wraps `fetchUniverseBreadthRatio` in try/catch at line 411; on failure falls through to baseSignals (RSP/SPY) |
| 14 | Previous decision is read from scorecard cache for hysteresis | VERIFIED | `readPreviousDecision` in scorecard-cache.ts:100 — reads cache file without TTL, extracts `.scorecard.compositeScore.decision` |
| 15 | CLI score-idea reads previous decision and wires it through buildScorecard | VERIFIED | cli.ts line 287-307: reads previousDecision via `readPreviousDecision`, passes as last arg to `buildScorecard`; scorecard.ts line 66: `previousDecision ?? null` forwarded to `computeCompositeScore` |

**Score:** 15/15 truths verified

---

### Required Artifacts

| Artifact | Expected | Status | Details |
|----------|---------|--------|---------|
| `src/data/yahoo-fundamentals.ts` | fetchKeyMetricsYahoo with enterpriseValue and freeCashflow | VERIFIED | Lines 123-124: `enterpriseValue: toNum(stats?.enterpriseValue)`, `freeCashflow: toNum(fin?.freeCashflow)` |
| `src/data/fmp.ts` | FMPKeyMetrics with enterpriseValue and freeCashflow fields | VERIFIED | Lines 55-56: `readonly enterpriseValue?: number \| null`, `readonly freeCashflow?: number \| null` |
| `src/analysis/fundamental.ts` | computeValuationScoreV2 with FCF yield and sector-relative P/E | VERIFIED | `computeFCFYield` at line 107, `computeValuationScoreV2` at line 188 |
| `src/analysis/types.ts` | FundamentalScore with fcfYield and sectorRelativePE fields | VERIFIED | Lines 139-140: optional fcfYield and sectorRelativePE fields |
| `src/decision/types.ts` | CompositeScore with insiderBonus field | VERIFIED | Line 32: `readonly insiderBonus?: number` |
| `src/decision/scoring.ts` | computeCompositeScore with insider bonus; getGoThresholdWithHysteresis | VERIFIED | insiderBonus computed at line 100; getGoThresholdWithHysteresis exported at line 56 |
| `src/decision/scorecard.ts` | buildScorecard wires insiderActivity.score and previousDecision | VERIFIED | Lines 65-67 pass both params to computeCompositeScore |
| `src/analysis/regime.ts` | computeUniverseBreadth, getConfirmationDays, updateRegimeStateV2 | VERIFIED | All three functions present and exported (lines 72, 87, 257) |
| `src/journal/scorecard-cache.ts` | readPreviousDecision (no TTL) | VERIFIED | Function at line 100, intentionally bypasses TTL |
| `tests/analysis/fundamental.test.ts` | 26+ new tests for v2 functions | VERIFIED | 53 total tests pass (26 new added per summary) |
| `tests/analysis/regime.test.ts` | 19+ new tests for breadth, confirmation | VERIFIED | 42 total regime tests pass |
| `tests/decision/scoring.test.ts` | Tests for insider bonus and hysteresis | VERIFIED | 50 total scoring tests pass (7 insider + 11 hysteresis = 18 new) |

---

### Key Link Verification

| From | To | Via | Status | Details |
|------|----|-----|--------|---------|
| `src/data/yahoo-fundamentals.ts` | `src/analysis/fundamental.ts` | fetchKeyMetricsYahoo returns enterpriseValue + freeCashflow in FMPKeyMetrics | WIRED | computeValuationScoreV2 accesses `latest.freeCashflow` and `latest.enterpriseValue` at line 198 |
| `src/analysis/fundamental.ts` | `src/decision/scoring.ts` | FundamentalScore consumed in composite calculation | WIRED | fundamental.score.total extracted in scorecard.ts line 51, passed to computeCompositeScore |
| `src/analysis/insider.ts` | `src/decision/scoring.ts` | InsiderActivity.score used for additive bonus | WIRED | scorecard.ts passes `insiderActivity?.score ?? null`; scoring.ts computes insiderBonus |
| `src/decision/scorecard.ts` | `src/decision/scoring.ts` | buildScorecard passes insiderActivity?.score as insiderScore param | WIRED | Line 65 confirmed: `insiderActivity?.score ?? null` |
| `src/analysis/regime.ts` | `src/decision/scoring.ts` | RegimeState consumed for hysteresis decision | WIRED | getGoThresholdWithHysteresis called from scoreToDecision when previousDecision provided |
| `src/journal/scorecard-cache.ts` | `src/decision/scorecard.ts` | readPreviousDecision provides last decision for hysteresis | WIRED | cli.ts imports and calls readPreviousDecision, passes result to buildScorecard |
| `src/decision/scorecard.ts` | `src/decision/scoring.ts` | buildScorecard passes previousDecision to computeCompositeScore | WIRED | Line 66: `previousDecision ?? null` as 8th arg |

---

### Requirements Coverage

| Requirement | Source Plan | Description | Status | Evidence |
|-------------|------------|-------------|--------|---------|
| FUND-01 | 13-01-PLAN.md | FCF Yield (FCF/EV) als primaerer Value-Indikator | SATISFIED | computeFCFYield + computeValuationScoreV2 + feature flag gating |
| FUND-02 | 13-01-PLAN.md | Sektor-adjustierte P/E Schwellen (z-score vs Sektor-Median) | SATISFIED | computeSectorRelativePE with MAD-based z-score; absolute fallback for < 3 samples |
| FUND-03 | 13-01-PLAN.md | Insider Activity Score in Composite-Scorecard integriert | SATISFIED | insiderBonus in computeCompositeScore; wired through buildScorecard |
| REG-01 | 13-02-PLAN.md | Breadth Ratio durch besseren Indikator ersetzt | SATISFIED | fetchUniverseBreadthRatio with top-50 SMA200 check; fallback to RSP/SPY |
| REG-02 | 13-02-PLAN.md | Asymmetrische Bestaetigung: RISK_OFF in 2d, RISK_ON in 3d | SATISFIED | getConfirmationDays + updateRegimeStateV2; confirmed by 5 targeted tests |
| REG-03 | 13-02-PLAN.md | Hysteresis auf GO-Threshold: +/-2 Punkte Buffer | SATISFIED | getGoThresholdWithHysteresis; CLI score-idea reads previous decision and wires it |

No orphaned requirements detected — all 6 IDs declared in plan frontmatter and verified in code.

---

### Anti-Patterns Found

| File | Pattern | Severity | Impact |
|------|---------|----------|--------|
| regime.ts:353 | `return null` inside async map | Info | Legitimate guard: skips stocks with < 200 closes |
| scorecard-cache.ts:63,70,75,81 | `return null` | Info | Legitimate guards: file-not-found, parse failure, TTL expiry |
| yahoo-fundamentals.ts:39,104 | `return []` | Info | Legitimate guards: empty response from Yahoo Finance |

No blockers or stubs detected. All `return null` / `return []` instances are legitimate boundary guards, not placeholder implementations.

---

### Human Verification Required

None. All observable truths for this phase are structural (code paths, data flow, test assertions) and were verified programmatically. The feature flags (`v2_fundamental_scoring`, `v2_regime_detection`) require manual activation in `config.json` to exercise v2 paths in production — this is by design, not a gap.

---

### Test Results

```
Test Files: 3 passed (3)
Tests:      145 passed (145)
Duration:   812ms
TypeScript: clean (npx tsc --noEmit → no output)
```

Breakdown:
- `tests/analysis/fundamental.test.ts`: 53 tests passed (includes 26 new v2 tests)
- `tests/analysis/regime.test.ts`: 42 tests passed (includes 19 new breadth/confirmation tests)
- `tests/decision/scoring.test.ts`: 50 tests passed (includes 7 insider + 11 hysteresis tests)

---

### Summary

Phase 13 goal is fully achieved. All 6 requirements (FUND-01/02/03, REG-01/02/03) are implemented, wired, and tested.

Key outcomes confirmed:
- FCF Yield replaces P/FCF ratio as the primary value indicator in v2 fundamental scoring, gated behind `v2_fundamental_scoring` feature flag
- Sector-relative P/E uses MAD-based modified z-score with fallback to absolute thresholds when fewer than 3 sector samples exist
- Insider activity bonus (0-5 pts) is active in production — wired from `analyzeInsider()` through `buildScorecard` to `computeCompositeScore`
- Breadth signal fixed: threshold changed from 0.98 (never fired) to 0.60; universe-based SMA200 computation available behind `v2_regime_detection` flag
- Regime downgrades now confirm in 2 days, upgrades in 3 days (asymmetric confirmation)
- GO-threshold hysteresis (+/-2 pts) prevents oscillation for borderline stocks; previous decision read from scorecard cache without TTL

No gaps found. No human verification needed.

---

*Verified: 2026-03-17T10:01:00Z*
*Verifier: Claude (gsd-verifier)*
