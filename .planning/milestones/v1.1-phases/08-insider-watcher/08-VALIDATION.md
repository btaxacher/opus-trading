---
phase: 8
slug: insider-watcher
status: draft
nyquist_compliant: false
wave_0_complete: false
created: 2026-03-16
---

# Phase 8 — Validation Strategy

> Per-phase validation contract for feedback sampling during execution.

---

## Test Infrastructure

| Property | Value |
|----------|-------|
| **Framework** | vitest (existing) |
| **Config file** | vitest.config.ts (existing) |
| **Quick run command** | `npx vitest run tests/analysis/insider.test.ts tests/data/fmp.test.ts` |
| **Full suite command** | `npx vitest run` |
| **Estimated runtime** | ~15 seconds |

---

## Sampling Rate

- **After every task commit:** Run `npx vitest run tests/analysis/insider.test.ts tests/data/fmp.test.ts`
- **After every plan wave:** Run `npx vitest run`
- **Before `/gsd:verify-work`:** Full suite must be green
- **Max feedback latency:** 15 seconds

---

## Per-Task Verification Map

| Task ID | Plan | Wave | Requirement | Test Type | Automated Command | File Exists | Status |
|---------|------|------|-------------|-----------|-------------------|-------------|--------|
| 08-01-01 | 01 | 1 | INSD-02 | unit | `npx vitest run tests/data/fmp.test.ts -t "fetchInsiderTrades"` | ❌ W0 | ⬜ pending |
| 08-01-02 | 01 | 1 | INSD-01 | integration | `npx vitest run tests/analysis/insider.test.ts -t "check-insider"` | ❌ W0 | ⬜ pending |
| 08-01-03 | 01 | 1 | INSD-03 | unit | `npx vitest run tests/analysis/insider.test.ts -t "display fields"` | ❌ W0 | ⬜ pending |
| 08-01-04 | 01 | 1 | INSD-05 | unit | `npx vitest run tests/analysis/insider.test.ts -t "score"` | ❌ W0 | ⬜ pending |
| 08-02-01 | 02 | 2 | INSD-04 | integration | `npx vitest run tests/decision/scorecard.test.ts -t "insider"` | ❌ W0 | ⬜ pending |
| 08-02-02 | 02 | 2 | INSD-06 | integration | `npx vitest run tests/analysis/insider.test.ts -t "scan"` | ❌ W0 | ⬜ pending |
| 08-02-03 | 02 | 2 | INSD-07 | unit | `npx vitest run tests/analysis/insider.test.ts -t "rank"` | ❌ W0 | ⬜ pending |

*Status: ⬜ pending · ✅ green · ❌ red · ⚠️ flaky*

---

## Wave 0 Requirements

- [ ] `tests/analysis/insider.test.ts` — stubs for INSD-01, INSD-03, INSD-05, INSD-06, INSD-07
- [ ] `tests/data/fmp.test.ts` — ADD tests for `fetchInsiderTrades` (INSD-02)
- [ ] `tests/decision/scorecard.test.ts` — ADD tests for optional `insiderActivity` field (INSD-04)

---

## Manual-Only Verifications

| Behavior | Requirement | Why Manual | Test Instructions |
|----------|-------------|------------|-------------------|
| FMP stable endpoint path works | INSD-02 | Needs live API key | Run `npx tsx src/cli.ts check-insider AAPL` and verify data returns |

---

## Validation Sign-Off

- [ ] All tasks have `<automated>` verify or Wave 0 dependencies
- [ ] Sampling continuity: no 3 consecutive tasks without automated verify
- [ ] Wave 0 covers all MISSING references
- [ ] No watch-mode flags
- [ ] Feedback latency < 15s
- [ ] `nyquist_compliant: true` set in frontmatter

**Approval:** pending
