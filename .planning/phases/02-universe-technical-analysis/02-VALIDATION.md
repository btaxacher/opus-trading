---
phase: 2
slug: universe-technical-analysis
status: draft
nyquist_compliant: false
wave_0_complete: false
created: 2026-03-15
---

# Phase 2 — Validation Strategy

> Per-phase validation contract for feedback sampling during execution.

---

## Test Infrastructure

| Property | Value |
|----------|-------|
| **Framework** | vitest 3.0+ |
| **Config file** | Implicit (vitest reads from package.json scripts) |
| **Quick run command** | `npx vitest run tests/analysis/` |
| **Full suite command** | `npx vitest run` |
| **Estimated runtime** | ~5 seconds |

---

## Sampling Rate

- **After every task commit:** Run `npx vitest run tests/analysis/`
- **After every plan wave:** Run `npx vitest run`
- **Before `/gsd:verify-work`:** Full suite must be green
- **Max feedback latency:** 5 seconds

---

## Per-Task Verification Map

| Task ID | Plan | Wave | Requirement | Test Type | Automated Command | File Exists | Status |
|---------|------|------|-------------|-----------|-------------------|-------------|--------|
| 02-01-01 | 01 | 1 | UNIV-01 | unit | `npx vitest run tests/analysis/universe.test.ts -t "filter"` | ❌ W0 | ⬜ pending |
| 02-01-02 | 01 | 1 | UNIV-02 | unit | `npx vitest run tests/analysis/universe.test.ts -t "fields"` | ❌ W0 | ⬜ pending |
| 02-01-03 | 01 | 1 | UNIV-03 | unit | `npx vitest run tests/analysis/universe.test.ts -t "wildcard"` | ❌ W0 | ⬜ pending |
| 02-02-01 | 02 | 1 | TECH-01 | unit | `npx vitest run tests/analysis/indicators.test.ts` | ❌ W0 | ⬜ pending |
| 02-02-02 | 02 | 1 | TECH-02 | unit | `npx vitest run tests/analysis/technical.test.ts -t "pattern"` | ❌ W0 | ⬜ pending |
| 02-02-03 | 02 | 1 | TECH-03 | unit | `npx vitest run tests/analysis/technical.test.ts -t "score"` | ❌ W0 | ⬜ pending |
| 02-02-04 | 02 | 1 | TECH-04 | unit | `npx vitest run tests/analysis/technical.test.ts -t "risk"` | ❌ W0 | ⬜ pending |

*Status: ⬜ pending · ✅ green · ❌ red · ⚠️ flaky*

---

## Wave 0 Requirements

- [ ] `tests/analysis/indicators.test.ts` — stubs for TECH-01 (pure math tests with known reference values)
- [ ] `tests/analysis/technical.test.ts` — stubs for TECH-02, TECH-03, TECH-04
- [ ] `tests/analysis/universe.test.ts` — stubs for UNIV-01, UNIV-02, UNIV-03

*Existing infrastructure covers framework setup (vitest already configured in Phase 1).*

---

## Manual-Only Verifications

*All phase behaviors have automated verification.*

---

## Validation Sign-Off

- [ ] All tasks have `<automated>` verify or Wave 0 dependencies
- [ ] Sampling continuity: no 3 consecutive tasks without automated verify
- [ ] Wave 0 covers all MISSING references
- [ ] No watch-mode flags
- [ ] Feedback latency < 5s
- [ ] `nyquist_compliant: true` set in frontmatter

**Approval:** pending
