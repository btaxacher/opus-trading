---
phase: 6
slug: performance-analytics-currency-fix
status: draft
nyquist_compliant: false
wave_0_complete: false
created: 2026-03-15
---

# Phase 6 — Validation Strategy

> Per-phase validation contract for feedback sampling during execution.

---

## Test Infrastructure

| Property | Value |
|----------|-------|
| **Framework** | vitest 3.x |
| **Config file** | vitest.config.ts |
| **Quick run command** | `npx vitest run tests/data/fx.test.ts tests/analysis/performance.test.ts tests/utils/csv.test.ts` |
| **Full suite command** | `npx vitest run` |
| **Estimated runtime** | ~15 seconds |

---

## Sampling Rate

- **After every task commit:** Run `npx vitest run tests/data/fx.test.ts tests/analysis/performance.test.ts tests/utils/csv.test.ts`
- **After every plan wave:** Run `npx vitest run`
- **Before `/gsd:verify-work`:** Full suite must be green
- **Max feedback latency:** 15 seconds

---

## Per-Task Verification Map

| Task ID | Plan | Wave | Requirement | Test Type | Automated Command | File Exists | Status |
|---------|------|------|-------------|-----------|-------------------|-------------|--------|
| 06-01-01 | 01 | 1 | PERF-01 | unit | `npx vitest run tests/data/fx.test.ts -x` | ❌ W0 | ⬜ pending |
| 06-02-01 | 02 | 1 | PERF-02 | unit | `npx vitest run tests/analysis/performance.test.ts -t "sharpe" -x` | ❌ W0 | ⬜ pending |
| 06-02-02 | 02 | 1 | PERF-03 | unit | `npx vitest run tests/analysis/performance.test.ts -t "sortino" -x` | ❌ W0 | ⬜ pending |
| 06-02-03 | 02 | 1 | PERF-04 | unit | `npx vitest run tests/analysis/performance.test.ts -t "drawdown" -x` | ❌ W0 | ⬜ pending |
| 06-02-04 | 02 | 1 | PERF-05 | unit | `npx vitest run tests/analysis/performance.test.ts -t "calmar" -x` | ❌ W0 | ⬜ pending |
| 06-02-05 | 02 | 1 | PERF-07 | unit | `npx vitest run tests/analysis/performance.test.ts -t "expectancy" -x` | ❌ W0 | ⬜ pending |
| 06-03-01 | 03 | 2 | PERF-06 | unit+integration | `npx vitest run tests/analysis/performance.test.ts -t "benchmark" -x` | ❌ W0 | ⬜ pending |
| 06-03-02 | 03 | 2 | PERF-08 | unit | `npx vitest run tests/utils/csv.test.ts -x` | ❌ W0 | ⬜ pending |
| 06-03-03 | 03 | 2 | PERF-09 | integration | `npx vitest run tests/cli-performance.test.ts -x` | ❌ W0 | ⬜ pending |

*Status: ⬜ pending · ✅ green · ❌ red · ⚠️ flaky*

---

## Wave 0 Requirements

- [ ] `tests/data/fx.test.ts` — stubs for PERF-01 (FX fetching and conversion)
- [ ] `tests/analysis/performance.test.ts` — stubs for PERF-02 through PERF-07 (all metrics)
- [ ] `tests/utils/csv.test.ts` — stubs for PERF-08 (CSV export)
- [ ] CLI integration tests for `performance-report` in `tests/cli-performance.test.ts` — covers PERF-09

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
