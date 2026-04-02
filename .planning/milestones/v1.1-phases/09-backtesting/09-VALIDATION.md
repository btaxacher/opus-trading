---
phase: 9
slug: backtesting
status: draft
nyquist_compliant: false
wave_0_complete: false
created: 2026-03-16
---

# Phase 9 — Validation Strategy

> Per-phase validation contract for feedback sampling during execution.

---

## Test Infrastructure

| Property | Value |
|----------|-------|
| **Framework** | vitest ^3.0.0 |
| **Config file** | vitest.config.ts |
| **Quick run command** | `npx vitest run tests/backtest/` |
| **Full suite command** | `npx vitest run` |
| **Estimated runtime** | ~15 seconds |

---

## Sampling Rate

- **After every task commit:** Run `npx vitest run tests/backtest/`
- **After every plan wave:** Run `npx vitest run`
- **Before `/gsd:verify-work`:** Full suite must be green
- **Max feedback latency:** 15 seconds

---

## Per-Task Verification Map

| Task ID | Plan | Wave | Requirement | Test Type | Automated Command | File Exists | Status |
|---------|------|------|-------------|-----------|-------------------|-------------|--------|
| 09-01-01 | 01 | 1 | BACK-01 | integration | `npx vitest run tests/data/history-cache.test.ts -x` | ❌ W0 | ⬜ pending |
| 09-01-02 | 01 | 1 | BACK-02 | unit | `npx vitest run tests/data/history-cache.test.ts -x` | ❌ W0 | ⬜ pending |
| 09-02-01 | 02 | 1 | BACK-03 | unit | `npx vitest run tests/backtest/engine.test.ts -x` | ❌ W0 | ⬜ pending |
| 09-02-02 | 02 | 1 | BACK-04 | unit | `npx vitest run tests/backtest/engine.test.ts -x` | ❌ W0 | ⬜ pending |
| 09-02-03 | 02 | 1 | BACK-07 | unit | `npx vitest run tests/backtest/engine.test.ts -x` | ❌ W0 | ⬜ pending |
| 09-03-01 | 03 | 2 | BACK-05 | unit | `npx vitest run tests/backtest/report.test.ts -x` | ❌ W0 | ⬜ pending |
| 09-03-02 | 03 | 2 | BACK-06 | unit | `npx vitest run tests/backtest/report.test.ts -x` | ❌ W0 | ⬜ pending |

*Status: ⬜ pending · ✅ green · ❌ red · ⚠️ flaky*

---

## Wave 0 Requirements

- [ ] `tests/backtest/engine.test.ts` — stubs for BACK-03, BACK-04, BACK-07
- [ ] `tests/backtest/report.test.ts` — stubs for BACK-05, BACK-06
- [ ] `tests/data/history-cache.test.ts` — stubs for BACK-01, BACK-02

*Existing infrastructure covers framework install (vitest already configured).*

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
