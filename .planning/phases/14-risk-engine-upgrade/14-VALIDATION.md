---
phase: 14
slug: risk-engine-upgrade
status: draft
nyquist_compliant: false
wave_0_complete: false
created: 2026-03-17
---

# Phase 14 — Validation Strategy

> Per-phase validation contract for feedback sampling during execution.

---

## Test Infrastructure

| Property | Value |
|----------|-------|
| **Framework** | vitest (existing) |
| **Config file** | `vitest.config.ts` |
| **Quick run command** | `npx vitest run tests/portfolio/ tests/decision/ -x` |
| **Full suite command** | `npx vitest run` |
| **Estimated runtime** | ~15 seconds |

---

## Sampling Rate

- **After every task commit:** Run `npx vitest run tests/portfolio/ tests/decision/ -x`
- **After every plan wave:** Run `npx vitest run`
- **Before `/gsd:verify-work`:** Full suite must be green
- **Max feedback latency:** 15 seconds

---

## Per-Task Verification Map

| Task ID | Plan | Wave | Requirement | Test Type | Automated Command | File Exists | Status |
|---------|------|------|-------------|-----------|-------------------|-------------|--------|
| 14-01-01 | 01 | 0 | RISK-01 | unit stub | `npx vitest run tests/portfolio/trailing-stops.test.ts -x` | ❌ W0 | ⬜ pending |
| 14-01-02 | 01 | 0 | RISK-02 | unit stub | `npx vitest run tests/decision/vix-sizing.test.ts -x` | ❌ W0 | ⬜ pending |
| 14-01-03 | 01 | 0 | RISK-03 | unit stub | `npx vitest run tests/portfolio/risk-v2.test.ts -x` | ❌ W0 | ⬜ pending |
| 14-01-04 | 01 | 0 | RISK-04 | snapshot stub | `npx vitest run tests/portfolio/risk-regression.test.ts -x` | ❌ W0 | ⬜ pending |
| 14-02-01 | 02 | 1 | RISK-01 | unit | `npx vitest run tests/portfolio/trailing-stops.test.ts -x` | ❌ W0 | ⬜ pending |
| 14-02-02 | 02 | 1 | RISK-02 | unit | `npx vitest run tests/decision/vix-sizing.test.ts -x` | ❌ W0 | ⬜ pending |
| 14-03-01 | 03 | 1 | RISK-03 | unit | `npx vitest run tests/portfolio/risk-v2.test.ts -x` | ❌ W0 | ⬜ pending |
| 14-04-01 | 04 | 2 | RISK-04 | snapshot | `npx vitest run tests/portfolio/risk-regression.test.ts -x` | ❌ W0 | ⬜ pending |

*Status: ⬜ pending · ✅ green · ❌ red · ⚠️ flaky*

---

## Wave 0 Requirements

- [ ] `tests/portfolio/trailing-stops.test.ts` — stubs for RISK-01
- [ ] `tests/decision/vix-sizing.test.ts` — stubs for RISK-02
- [ ] `tests/portfolio/risk-v2.test.ts` — stubs for RISK-03, RISK-04 (tightening)
- [ ] `tests/portfolio/risk-regression.test.ts` — stubs for RISK-04 (regression snapshot)

---

## Manual-Only Verifications

*All phase behaviors have automated verification.*

---

## Validation Sign-Off

- [ ] All tasks have `<automated>` verify or Wave 0 dependencies
- [ ] Sampling continuity: no 3 consecutive tasks without automated verify
- [ ] Wave 0 covers all MISSING references
- [ ] No watch-mode flags
- [ ] Feedback latency < 15s
- [ ] `nyquist_compliant: true` set in frontmatter

**Approval:** pending
