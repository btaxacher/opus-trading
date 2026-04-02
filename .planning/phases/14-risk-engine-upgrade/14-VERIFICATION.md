---
phase: 14-risk-engine-upgrade
verified: 2026-03-17T14:49:00Z
status: passed
score: 11/11 must-haves verified
re_verification: false
---

# Phase 14: Risk Engine Upgrade — Verification Report

**Phase Goal:** Upgrade the risk engine with trailing stops, VIX-based volatility sizing, consecutive loss detection, and pre-trade sector checks — all feature-flagged for safe rollout.
**Verified:** 2026-03-17T14:49:00Z
**Status:** PASSED
**Re-verification:** No — initial verification

---

## Goal Achievement

### Observable Truths

| #  | Truth                                                                                              | Status     | Evidence                                                                                       |
|----|----------------------------------------------------------------------------------------------------|------------|-----------------------------------------------------------------------------------------------|
| 1  | Existing 8 risk rules produce identical output before and after v2 code is added                  | VERIFIED   | risk-regression.test.ts (246 lines) passes with deterministic fixtures; v2Options optional    |
| 2  | Chandelier Exit trailing stop computed as HighestHigh - ATR*3.0                                   | VERIFIED   | trailing-stops.ts line 32: `return highestHigh - atr * multiplier` (default 3.0)             |
| 3  | Trailing stop only ratchets up, never down                                                         | VERIFIED   | trailing-stops.ts line 48: `Math.max(existing.stopLevel, newStopLevel)`                       |
| 4  | Trailing stop state persists to disk and survives session restarts                                 | VERIFIED   | readTrailingStops/writeTrailingStops use Zod-validated JSON; round-trip test passes            |
| 5  | VIX-adjusted position size is always <= base (Math.min enforced)                                  | VERIFIED   | risk-v2.ts line 53: `return Math.min(baseShares, vixShares)` — 8 tests covering all VIX ranges|
| 6  | After 3 consecutive closed-trade losses, risk per trade drops to 1%                               | VERIFIED   | risk-v2.ts line 181-184; risk-v2.test.ts "3 consecutive losing trades -> 1% risk" passes      |
| 7  | After 5 consecutive closed-trade losses, new entries pause for 48 hours                            | VERIFIED   | risk-v2.ts line 190-195; test "5 losses -> paused=true, pauseExpiresAt = +48h" passes         |
| 8  | First winning trade resets the consecutive loss counter                                            | VERIFIED   | risk-v2.ts line 176: `break` on first non-loss; test "4 losses then 1 win -> 0" passes        |
| 9  | risk-check CLI shows trailing stops and streak status when v2_risk_engine enabled                  | VERIFIED   | cli.ts lines 417-462: reads trailing stops, calls analyzeConsecutiveLosses, passes v2Options  |
| 10 | score-idea CLI uses VIX-adjusted sizing when v2_risk_engine enabled                               | VERIFIED   | cli.ts lines 317-341: computeVixAdjustedSize called, Math.min with scorecard.recommendedShares|
| 11 | When v2_risk_engine flag is false, behavior is identical to v1                                     | VERIFIED   | v2Options is optional parameter; regression snapshot test proves 8-rule behavior unchanged     |

**Score:** 11/11 truths verified

---

### Required Artifacts

| Artifact                                    | Expected                                              | Status     | Details                                                                       |
|---------------------------------------------|-------------------------------------------------------|------------|-------------------------------------------------------------------------------|
| `src/portfolio/trailing-stops.ts`           | Chandelier Exit, update, persistence (142 lines)      | VERIFIED   | All 6 exports present: computeChandelierStop, updateTrailingStop, initializeTrailingStop, checkTrailingStop, readTrailingStops, writeTrailingStops |
| `src/portfolio/types.ts`                    | TrailingStopEntry, TrailingStopState, ConsecutiveLossResult | VERIFIED | Lines 31-55: TrailingStopEntrySchema, TrailingStopStateSchema, types and ConsecutiveLossResult exported |
| `tests/portfolio/risk-regression.test.ts`   | Snapshot of existing 8-rule behavior                  | VERIFIED   | 246 lines, uses vi.useFakeTimers, 4 passing tests capturing all 8 rules       |
| `tests/portfolio/trailing-stops.test.ts`    | Unit tests for trailing stop computation (min 80 lines) | VERIFIED | 155 lines, 11 tests: computation, ratchet behavior, persistence round-trip    |
| `src/portfolio/risk-v2.ts`                  | VIX sizing wrapper, consecutive loss analyzer (238 lines) | VERIFIED | Exports: computeVixAdjustedSize, analyzeConsecutiveLosses, checkConsecutiveLossRisk |
| `tests/decision/vix-sizing.test.ts`         | VIX sizing tests (min 50 lines)                       | VERIFIED   | 77 lines, 8 tests covering all VIX ranges including Math.min enforcement      |
| `tests/portfolio/risk-v2.test.ts`           | Consecutive loss detection tests (min 80 lines)       | VERIFIED   | 205 lines, 16 tests covering streak detection and checkConsecutiveLossRisk    |
| `src/portfolio/risk.ts`                     | Extended checkAllRiskLimits with v2Options            | VERIFIED   | Imports checkTrailingStop, checkConsecutiveLossRisk; v2Options optional param at line 403 |
| `src/config/schema.ts`                      | trailingStops path in config                          | VERIFIED   | Line 45: `trailingStops: z.string().default('state/trailing-stops.json')`    |

---

### Key Link Verification

| From                          | To                              | Via                          | Status     | Details                                                          |
|-------------------------------|--------------------------------|------------------------------|------------|------------------------------------------------------------------|
| `src/portfolio/trailing-stops.ts` | `state/trailing-stops.json` | readJsonFile/writeJsonFile   | VERIFIED   | Uses path.join(stateDir, 'trailing-stops.json') with Zod schema  |
| `src/portfolio/risk-v2.ts`   | `src/decision/scoring.ts`       | import computePositionSize    | VERIFIED   | Line 7: `import { computePositionSize } from '../decision/scoring.js'` |
| `src/portfolio/risk-v2.ts`   | `state/trade-history.json`      | TradeRecord type              | VERIFIED   | TradeRecord interface defined at line 58, shape matches trade-history.json |
| `src/portfolio/risk.ts`      | `src/portfolio/trailing-stops.ts` | import checkTrailingStop    | VERIFIED   | Line 23: `import { checkTrailingStop } from './trailing-stops.js'` |
| `src/portfolio/risk.ts`      | `src/portfolio/risk-v2.ts`     | import checkConsecutiveLossRisk | VERIFIED  | Line 24: `import { checkConsecutiveLossRisk } from './risk-v2.js'` |
| `src/cli.ts`                  | `src/portfolio/trailing-stops.ts` | updateTrailingStop          | VERIFIED   | Line 72 import, lines 428-438: update or initialize on risk-check cycle |
| `src/cli.ts`                  | `src/portfolio/risk-v2.ts`     | computeVixAdjustedSize        | VERIFIED   | Line 73 import, lines 319-333: VIX-adjusted sizing in score-idea  |
| `src/cli.ts`                  | `src/analysis/indicators.ts`   | computeATR                   | VERIFIED   | Line 75 import; ATR computed in CLI before passing to trailing-stops |

Note: Plan 01 key_link specified trailing-stops.ts should import computeATR directly. Instead, the CLI imports computeATR and passes the computed value as a parameter to trailing-stops.ts pure functions. This is a superior design (better separation of concerns) — the wiring goal is fully satisfied.

---

### Requirements Coverage

| Requirement | Source Plans | Description                                                          | Status    | Evidence                                                                          |
|-------------|-------------|----------------------------------------------------------------------|-----------|-----------------------------------------------------------------------------------|
| RISK-01     | 14-01, 14-03 | Trailing Stop per ATR-Chandelier-Exit (HighestHigh - ATR*3.0, close-only) | SATISFIED | trailing-stops.ts implements formula; CLI wires update on risk-check; close-only confirmed (uses closes array) |
| RISK-02     | 14-02, 14-03 | VIX-based volatility sizing (VIX>30 -> position -30%, formula: baseSize * 20/clamp(VIX,12,40)) | SATISFIED | computeVixAdjustedSize in risk-v2.ts; wired into score-idea in cli.ts with Math.min |
| RISK-03     | 14-02, 14-03 | Consecutive Loss Check: after 3 losses risk to 1%, after 5 losses 48h pause | SATISFIED | analyzeConsecutiveLosses implements both thresholds; wired into risk-check CLI     |
| RISK-04     | 14-01, 14-03 | New risk rules can only TIGHTEN existing limits (Math.min), never loosen | SATISFIED | v2Options is optional (v1 unchanged); Math.min in VIX sizing; regression snapshot proves 8-rule behavior preserved |

No orphaned requirements found. All 4 requirements claimed in plan frontmatter are accounted for in REQUIREMENTS.md with Phase 14 mapping.

---

### Anti-Patterns Found

None detected in any modified file (trailing-stops.ts, risk-v2.ts, risk.ts, cli.ts, config/schema.ts, types.ts).

- No TODO/FIXME/placeholder comments
- No stub return patterns (return null, return {}, return [])
- No empty handlers
- TypeScript check: `npx tsc --noEmit` — clean (0 errors)

---

### Test Results

| Test File                                    | Tests | Status  |
|----------------------------------------------|-------|---------|
| tests/portfolio/risk-regression.test.ts      | 4     | PASSED  |
| tests/portfolio/trailing-stops.test.ts       | 11    | PASSED  |
| tests/portfolio/risk-v2.test.ts              | 16    | PASSED  |
| tests/decision/vix-sizing.test.ts            | 8     | PASSED  |
| Full suite (50 test files)                   | 744   | PASSED  |

Pre-existing unhandled rejection in tests/journal/cli-integration.test.ts (commander process.exit in test context) — not caused by Phase 14, all 7 tests in that file pass.

---

### Human Verification Required

#### 1. Feature Flag End-to-End Behavior

**Test:** Add `"v2_risk_engine": true` to `featureFlags` in `config.json`, then run `npx tsx src/cli.ts risk-check` and `npx tsx src/cli.ts score-idea AAPL`.
**Expected:** risk-check output includes trailing stop levels for each open position and consecutive loss streak status. score-idea output includes a VIX-adjusted sizing section.
**Why human:** Output formatting and console display cannot be verified programmatically — requires visual inspection of the CLI output with real state data.

#### 2. Trailing Stop Update Cycle

**Test:** With `v2_risk_engine: true`, run `risk-check` twice for the same position (simulating two trading days).
**Expected:** trailing-stops.json is created/updated after the first run. The second run reads the existing stops and ratchets up if price moved higher.
**Why human:** Requires a running session with actual OHLCV data from the Yahoo Finance API to verify the full update cycle.

---

### Gaps Summary

No gaps. All must-haves are verified at all three levels (exists, substantive, wired). The phase goal is fully achieved.

All four requirements are implemented as pure functions, integrated behind the `v2_risk_engine` feature flag, with 744 passing tests confirming correctness and the regression snapshot proving RISK-04 (no loosening of existing rules).

---

_Verified: 2026-03-17T14:49:00Z_
_Verifier: Claude (gsd-verifier)_
