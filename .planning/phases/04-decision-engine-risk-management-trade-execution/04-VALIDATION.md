---
phase: 4
slug: decision-engine-risk-management-trade-execution
status: draft
nyquist_compliant: false
wave_0_complete: false
created: 2026-03-15
---

# Phase 4 — Validation Strategy

> Per-phase validation contract for feedback sampling during execution.

---

## Test Infrastructure

| Property | Value |
|----------|-------|
| **Framework** | vitest ^3.0.0 |
| **Config file** | vitest implied from package.json |
| **Quick run command** | `npx vitest run tests/decision tests/portfolio/risk.test.ts tests/portfolio/execution.test.ts` |
| **Full suite command** | `npx vitest run` |
| **Estimated runtime** | ~5 seconds |

---

## Sampling Rate

- **After every task commit:** Run `npx vitest run tests/decision tests/portfolio/risk.test.ts tests/portfolio/execution.test.ts`
- **After every plan wave:** Run `npx vitest run`
- **Before `/gsd:verify-work`:** Full suite must be green
- **Max feedback latency:** 5 seconds

---

## Per-Task Verification Map

| Task ID | Plan | Wave | Requirement | Test Type | Automated Command | File Exists | Status |
|---------|------|------|-------------|-----------|-------------------|-------------|--------|
| 04-01-01 | 01 | 1 | DECS-01 | unit | `npx vitest run tests/decision/scoring.test.ts -t "composite"` | ❌ W0 | ⬜ pending |
| 04-01-02 | 01 | 1 | DECS-02 | unit | `npx vitest run tests/decision/scoring.test.ts -t "threshold"` | ❌ W0 | ⬜ pending |
| 04-01-03 | 01 | 1 | DECS-03 | unit | `npx vitest run tests/decision/scorecard.test.ts` | ❌ W0 | ⬜ pending |
| 04-01-04 | 01 | 1 | DECS-04 | unit | `npx vitest run tests/decision/scorecard.test.ts -t "rank"` | ❌ W0 | ⬜ pending |
| 04-01-05 | 01 | 1 | RISK-03 | unit | `npx vitest run tests/decision/scoring.test.ts -t "position size"` | ❌ W0 | ⬜ pending |
| 04-02-01 | 02 | 1 | RISK-01 | unit | `npx vitest run tests/portfolio/risk.test.ts -t "position"` | ❌ W0 | ⬜ pending |
| 04-02-02 | 02 | 1 | RISK-02 | unit | `npx vitest run tests/portfolio/risk.test.ts -t "sector"` | ❌ W0 | ⬜ pending |
| 04-02-03 | 02 | 1 | RISK-04 | unit | `npx vitest run tests/portfolio/risk.test.ts -t "exposure"` | ❌ W0 | ⬜ pending |
| 04-02-04 | 02 | 1 | RISK-05 | unit | `npx vitest run tests/portfolio/risk.test.ts -t "drawdown"` | ❌ W0 | ⬜ pending |
| 04-02-05 | 02 | 1 | RISK-06 | unit | `npx vitest run tests/portfolio/risk.test.ts -t "monthly"` | ❌ W0 | ⬜ pending |
| 04-02-06 | 02 | 1 | RISK-07 | unit | `npx vitest run tests/portfolio/risk.test.ts -t "cash"` | ❌ W0 | ⬜ pending |
| 04-02-07 | 02 | 1 | RISK-08 | unit | `npx vitest run tests/portfolio/risk.test.ts -t "correlation"` | ❌ W0 | ⬜ pending |
| 04-02-08 | 02 | 1 | RISK-09 | unit | `npx vitest run tests/portfolio/risk.test.ts -t "daily"` | ❌ W0 | ⬜ pending |
| 04-03-01 | 03 | 2 | EXEC-01 | unit | `npx vitest run tests/portfolio/execution.test.ts -t "record"` | ❌ W0 | ⬜ pending |
| 04-03-02 | 03 | 2 | EXEC-02 | unit | `npx vitest run tests/portfolio/execution.test.ts -t "apply"` | ❌ W0 | ⬜ pending |
| 04-03-03 | 03 | 2 | EXEC-03 | unit | `npx vitest run tests/portfolio/execution.test.ts -t "pending"` | ❌ W0 | ⬜ pending |
| 04-03-04 | 03 | 2 | EXEC-04 | unit | `npx vitest run tests/portfolio/execution.test.ts -t "slippage"` | ❌ W0 | ⬜ pending |

*Status: ⬜ pending · ✅ green · ❌ red · ⚠️ flaky*

---

## Wave 0 Requirements

- [ ] `tests/decision/scoring.test.ts` — stubs for DECS-01, DECS-02, RISK-03
- [ ] `tests/decision/scorecard.test.ts` — stubs for DECS-03, DECS-04
- [ ] `tests/portfolio/risk.test.ts` — stubs for RISK-01 through RISK-09
- [ ] `tests/portfolio/execution.test.ts` — stubs for EXEC-01 through EXEC-04

---

## Manual-Only Verifications

| Behavior | Requirement | Why Manual | Test Instructions |
|----------|-------------|------------|-------------------|
| CLI output formatting | DECS-03 | Visual verification of scorecard display | Run `npx tsx src/cli.ts score-idea AAPL` and verify readable output |

---

## Validation Sign-Off

- [ ] All tasks have `<automated>` verify or Wave 0 dependencies
- [ ] Sampling continuity: no 3 consecutive tasks without automated verify
- [ ] Wave 0 covers all MISSING references
- [ ] No watch-mode flags
- [ ] Feedback latency < 5s
- [ ] `nyquist_compliant: true` set in frontmatter

**Approval:** pending
