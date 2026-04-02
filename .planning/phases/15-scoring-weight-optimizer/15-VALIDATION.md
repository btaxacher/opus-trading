---
phase: 15
slug: scoring-weight-optimizer
status: draft
nyquist_compliant: false
wave_0_complete: false
created: 2026-03-17
---

# Phase 15 — Validation Strategy

> Per-phase validation contract for feedback sampling during execution.

---

## Test Infrastructure

| Property | Value |
|----------|-------|
| **Framework** | vitest |
| **Config file** | vitest.config.ts |
| **Quick run command** | `npx vitest run tests/optimizer` |
| **Full suite command** | `npx vitest run` |
| **Estimated runtime** | ~30 seconds |

---

## Sampling Rate

- **After every task commit:** Run `npx vitest run tests/optimizer`
- **After every plan wave:** Run `npx vitest run`
- **Before `/gsd:verify-work`:** Full suite must be green
- **Max feedback latency:** 30 seconds

---

## Per-Task Verification Map

| Task ID | Plan | Wave | Requirement | Test Type | Automated Command | File Exists | Status |
|---------|------|------|-------------|-----------|-------------------|-------------|--------|
| 15-01-01 | 01 | 1 | OPT-01 | unit | `npx vitest run tests/optimizer/grid.test.ts` | ❌ W0 | ⬜ pending |
| 15-01-02 | 01 | 1 | OPT-02 | unit | `npx vitest run tests/optimizer/sweep.test.ts` | ❌ W0 | ⬜ pending |
| 15-02-01 | 02 | 2 | OPT-03 | unit | `npx vitest run tests/optimizer/report.test.ts` | ❌ W0 | ⬜ pending |
| 15-02-02 | 02 | 2 | OPT-04 | unit | `npx vitest run tests/optimizer/sensitivity.test.ts` | ❌ W0 | ⬜ pending |

*Status: ⬜ pending · ✅ green · ❌ red · ⚠️ flaky*

---

## Wave 0 Requirements

- [ ] `tests/optimizer/grid.test.ts` — stubs for OPT-01 (grid generation, sum=1.0 constraint)
- [ ] `tests/optimizer/sweep.test.ts` — stubs for OPT-02 (GO-threshold co-optimization)
- [ ] `tests/optimizer/report.test.ts` — stubs for OPT-03 (advisory-only report output)
- [ ] `tests/optimizer/sensitivity.test.ts` — stubs for OPT-04 (sensitivity surface, overfitting warning)

*Existing vitest infrastructure covers test runner — only test files needed.*

---

## Manual-Only Verifications

| Behavior | Requirement | Why Manual | Test Instructions |
|----------|-------------|------------|-------------------|
| Report readability | OPT-03 | Human judgment on report formatting | Run `optimize-weights`, review markdown output for clarity |

---

## Validation Sign-Off

- [ ] All tasks have `<automated>` verify or Wave 0 dependencies
- [ ] Sampling continuity: no 3 consecutive tasks without automated verify
- [ ] Wave 0 covers all MISSING references
- [ ] No watch-mode flags
- [ ] Feedback latency < 30s
- [ ] `nyquist_compliant: true` set in frontmatter

**Approval:** pending
