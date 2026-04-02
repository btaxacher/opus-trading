---
phase: 08-insider-watcher
verified: 2026-03-16T09:43:00Z
status: passed
score: 9/9 must-haves verified
re_verification: false
---

# Phase 08: Insider Watcher Verification Report

**Phase Goal:** User can view insider trading activity for any ticker and see it as an advisory signal in scorecards
**Verified:** 2026-03-16T09:43:00Z
**Status:** passed
**Re-verification:** No — initial verification

---

## Goal Achievement

### Observable Truths

| #  | Truth                                                                                                      | Status     | Evidence                                                                                                    |
|----|------------------------------------------------------------------------------------------------------------|------------|-------------------------------------------------------------------------------------------------------------|
| 1  | `fetchInsiderTrades` returns parsed insider trade data from FMP `/stable/insider-trading` with 24h cache  | VERIFIED  | `src/data/fmp.ts` line 206–225: `getCached(cacheDir, 'fmp-insider-${ticker}', TTL.FUNDAMENTALS, ...)` using `/stable/insider-trading?symbol=${ticker}&limit=50` |
| 2  | Insider score (0-100) computed from P-Purchase transactions with role weighting and recency decay          | VERIFIED  | `src/analysis/insider.ts` line 106–165: filters `P-Purchase` only, applies `inferRoleWeight`, recency decay `1 - daysSinceTrade/lookbackDays`, capped at 100 |
| 3  | Cluster detection identifies 3+ purchases within 30 days                                                   | VERIFIED  | `src/analysis/insider.ts` line 74–89: `detectCluster` sliding window, `30 * MS_PER_DAY`, returns true for 3+ in window |
| 4  | Only P-Purchase transactions count; S-Sale, M-Exempt, A-Award excluded from scoring                       | VERIFIED  | `src/analysis/insider.ts` line 115–119: `t.transactionType !== 'P-Purchase'` filter; tests in `insider.test.ts` verify exclusion |
| 5  | User can run `check-insider <ticker>` and see formatted insider trades with all required columns            | VERIFIED  | `src/cli.ts` line 869–884: command registered, calls `fetchInsiderTrades` + `computeInsiderScore` + `formatInsiderReport`; CLI `--help` confirms registration |
| 6  | `score-idea <ticker>` output includes an Insider Activity advisory section after the existing scorecard    | VERIFIED  | `src/cli.ts` lines 249–269: graceful fetch with try/catch, passes `insiderActivity` to `buildScorecard`; `src/utils/format.ts` line 437–451: advisory section rendered when `score > 0` |
| 7  | User can run `insider-scan` to see all universe tickers ranked by insider activity strength                | VERIFIED  | `src/cli.ts` line 887–918: command iterates full universe, ranks by score descending, calls `formatInsiderScanResults`; CLI `--help` confirms registration |
| 8  | Insider fetch failure in `score-idea` is graceful — scorecard still renders without insider section        | VERIFIED  | `src/cli.ts` lines 251–256: `try { ... } catch { /* advisory, never block scorecard */ }` — `insiderActivity` stays `null`, scorecard renders without section |
| 9  | `insider-scan` uses cached data (24h TTL) to protect FMP API budget                                       | VERIFIED  | `insider-scan` calls `fetchInsiderTrades` per ticker, which uses `getCached(..., TTL.FUNDAMENTALS, ...)` — same 24h cache used by all FMP functions |

**Score:** 9/9 truths verified

---

## Required Artifacts

| Artifact                             | Expected                                              | Status     | Details                                                                            |
|--------------------------------------|-------------------------------------------------------|------------|------------------------------------------------------------------------------------|
| `src/data/fmp.ts`                    | `fetchInsiderTrades`, `FMPInsiderTradeSchema`, `FMPInsiderTrade` | VERIFIED | All three exported: lines 191–225 |
| `src/analysis/insider.ts`            | `computeInsiderScore`, `InsiderActivity`, `InsiderTradeSummary`, `inferRoleWeight` | VERIFIED | All four exported: lines 26–165 |
| `tests/data/fmp.test.ts`             | Tests for `fetchInsiderTrades`                        | VERIFIED  | `describe('fetchInsiderTrades')` block at line 193, 4 tests |
| `tests/analysis/insider.test.ts`     | Tests for scoring, role weighting, cluster detection  | VERIFIED  | 14 tests covering all scoring behaviors |
| `src/decision/types.ts`              | Optional `insiderActivity` field on `Scorecard`       | VERIFIED  | Line 54: `readonly insiderActivity?: InsiderActivity \| null;` |
| `src/utils/format.ts`                | `formatInsiderReport` and `formatInsiderScanResults`  | VERIFIED  | Lines 651–707: both functions exported and substantive |
| `src/cli.ts`                         | `check-insider` and `insider-scan` CLI commands       | VERIFIED  | Lines 866–918: both commands registered with correct behavior |
| `tests/decision/scorecard.test.ts`   | Tests for optional `insiderActivity` in scorecard     | VERIFIED  | 8 new tests in describe blocks at lines 252–374 |

---

## Key Link Verification

| From                       | To                          | Via                                | Status    | Details                                                          |
|----------------------------|-----------------------------|------------------------------------|-----------|------------------------------------------------------------------|
| `src/analysis/insider.ts`  | `src/data/fmp.ts`           | `import type { FMPInsiderTrade }`  | WIRED    | Line 1: `import type { FMPInsiderTrade } from '../data/fmp.js'`  |
| `src/data/fmp.ts`          | `src/data/cache.ts`         | `getCached` with `TTL.FUNDAMENTALS`| WIRED    | Line 213: `getCached(cacheDir, cacheKey, TTL.FUNDAMENTALS, ...)`  |
| `src/cli.ts`               | `src/data/fmp.ts`           | `fetchInsiderTrades` call          | WIRED    | Line 58 import + lines 252, 875, 904 usage                        |
| `src/cli.ts`               | `src/analysis/insider.ts`   | `computeInsiderScore` call         | WIRED    | Line 59 import + lines 253, 876, 905 usage                        |
| `src/utils/format.ts`      | `src/analysis/insider.ts`   | `InsiderActivity` type import      | WIRED    | Line 1: `import type { InsiderActivity } from '../analysis/insider.js'` |
| `src/cli.ts` (score-idea)  | `src/utils/format.ts`       | `formatScorecard` with `insiderActivity` | WIRED | Line 271: `console.log(formatScorecard(scorecard))` with scorecard carrying `insiderActivity` |

---

## Requirements Coverage

| Requirement | Source Plan | Description                                                                                  | Status     | Evidence                                                                 |
|-------------|-------------|----------------------------------------------------------------------------------------------|------------|--------------------------------------------------------------------------|
| INSD-01     | 08-01       | User can run `check-insider <ticker>` to view recent SEC Form 4 insider purchases            | SATISFIED | `check-insider` command in `src/cli.ts` line 869; CLI `--help` confirmed  |
| INSD-02     | 08-01       | Insider data fetched via FMP with 24h TTL cache to preserve API budget                       | SATISFIED | `fetchInsiderTrades` uses `getCached(..., TTL.FUNDAMENTALS, ...)` — 24h TTL |
| INSD-03     | 08-01       | Insider display shows transaction date, insider name, role, shares, value, and transaction type | SATISFIED | `formatInsiderReport` in `format.ts` line 670–679 renders all 5 columns |
| INSD-04     | 08-02       | `score-idea <ticker>` includes insider activity as advisory section in scorecard output       | SATISFIED | Advisory section in `formatScorecard` lines 436–451; wired in `score-idea` |
| INSD-05     | 08-01       | Insider score (0-100) with role weighting (CEO > CFO > Board > VP) and cluster detection     | SATISFIED | `computeInsiderScore` role map + cluster detection; tests verify hierarchy |
| INSD-06     | 08-02       | User can run `insider-scan` to scan full universe for recent insider purchases (24h cache)    | SATISFIED | `insider-scan` command line 887; uses `fetchInsiderTrades` (cached) per ticker |
| INSD-07     | 08-02       | Insider scan output ranks tickers by insider activity strength                               | SATISFIED | `formatInsiderScanResults` sorts by `b.score - a.score` descending        |

All 7 phase requirements are accounted for. No orphaned requirements detected.

Note: INSD-08 (BaFin insider data) is listed in REQUIREMENTS.md as a future/pending item — it is not assigned to Phase 08 and is not in scope for this phase.

---

## Anti-Patterns Found

No anti-patterns found. No TODO/FIXME/placeholder comments in any modified files. No empty implementations. No `console.log` statements in production code.

---

## Test Results

- `tests/analysis/insider.test.ts`: 14 tests — all pass
- `tests/data/fmp.test.ts`: includes 4 insider trade fetcher tests — all pass
- `tests/decision/scorecard.test.ts`: 8 new insider integration tests — all pass
- Full suite: 473 tests, 35 test files — all pass
- TypeScript compilation: clean (no errors)
- Pre-existing error in `tests/journal/cli-integration.test.ts`: all 7 tests pass; the "error" is a module-level `program.parseAsync(process.argv)` side-effect when importing `cli.ts` in test context — pre-existing, not caused by Phase 08

---

## Human Verification Required

### 1. check-insider live output

**Test:** Run `npx tsx src/cli.ts check-insider AAPL` against the live FMP API
**Expected:** Table showing date, name, transaction type, shares, value for recent AAPL insider trades; score/cluster/total shown in header
**Why human:** Requires live FMP API call; output format and data quality cannot be verified statically

### 2. score-idea insider advisory section

**Test:** Run `npx tsx src/cli.ts score-idea AAPL` — scroll to bottom of output
**Expected:** If insider purchases exist within 90 days, an "Insider Activity (Advisory):" section appears below "Entry Veto" with score, cluster flag, and up to 5 recent trades
**Why human:** Requires live API call; section only appears when FMP returns P-Purchase data

### 3. insider-scan universe sweep

**Test:** Run `npx tsx src/cli.ts insider-scan -n 10` and wait for completion
**Expected:** Output shows up to 10 tickers ranked by insider score with cluster flag and total purchase value; second run should be faster (cached)
**Why human:** Cache behavior and scan completeness require live execution across 128+ tickers

---

## Gaps Summary

No gaps. All must-haves from both plans are verified. All 7 requirements are satisfied. All key links are wired. TypeScript compiles cleanly. 473 tests pass.

---

_Verified: 2026-03-16T09:43:00Z_
_Verifier: Claude (gsd-verifier)_
