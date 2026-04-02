---
phase: 11
slug: pattern-calibration
status: draft
nyquist_compliant: false
wave_0_complete: false
created: 2026-03-16
---

# Phase 11 — Validation Strategy

> Per-phase validation contract for feedback sampling during execution.

---

## Test Infrastructure

| Property | Value |
|----------|-------|
| **Framework** | Vitest (latest) |
| **Config file** | vitest.config.ts |
| **Quick run command** | `npx vitest run tests/analysis/technical.test.ts tests/backtest/portfolio-simulator.test.ts` |
| **Full suite command** | `npx vitest run` |
| **Estimated runtime** | ~15 seconds |

---

## Sampling Rate

- **After every task commit:** Run `npx vitest run tests/analysis/technical.test.ts tests/backtest/portfolio-simulator.test.ts`
- **After every plan wave:** Run `npx vitest run`
- **Before `/gsd:verify-work`:** Full suite must be green
- **Max feedback latency:** 15 seconds

---

## Per-Task Verification Map

| Task ID | Plan | Wave | Requirement | Test Type | Automated Command | File Exists | Status |
|---------|------|------|-------------|-----------|-------------------|-------------|--------|
| 11-01-01 | 01 | 1 | PC-02 | unit | `npx vitest run tests/analysis/technical.test.ts` | Exists (extend) | ⬜ pending |
| 11-01-02 | 01 | 1 | PC-03 | unit | `npx vitest run tests/analysis/technical.test.ts` | Exists (extend) | ⬜ pending |
| 11-01-03 | 01 | 1 | PC-04 | unit | `npx vitest run tests/analysis/technical.test.ts` | Exists (extend) | ⬜ pending |
| 11-01-04 | 01 | 1 | PC-05 | unit | `npx vitest run tests/analysis/technical.test.ts` | Exists (extend) | ⬜ pending |
| 11-02-01 | 02 | 2 | PC-01 | integration | `npx vitest run tests/backtest/pattern-calibration.test.ts` | ❌ W0 | ⬜ pending |

*Status: ⬜ pending · ✅ green · ❌ red · ⚠️ flaky*

---

## Wave 0 Requirements

- [ ] `tests/backtest/pattern-calibration.test.ts` — stubs for PC-01 (per-pattern WFA, insufficient data flag)
- [ ] Update `makeSignal` helpers in existing test files to include `pattern: null` field
- [ ] Add PC-02/03/04 test cases to `tests/analysis/technical.test.ts`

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
