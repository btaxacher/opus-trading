---
phase: 10
slug: backtest-infrastructure
status: draft
nyquist_compliant: false
wave_0_complete: false
created: 2026-03-16
---

# Phase 10 — Validation Strategy

> Per-phase validation contract for feedback sampling during execution.

---

## Test Infrastructure

| Property | Value |
|----------|-------|
| **Framework** | vitest ^3.0 |
| **Config file** | vitest.config.ts |
| **Quick run command** | `npx vitest run tests/backtest/ tests/utils/logger.test.ts tests/utils/feature-flags.test.ts` |
| **Full suite command** | `npx vitest run` |
| **Estimated runtime** | ~15 seconds |

---

## Sampling Rate

- **After every task commit:** Run `npx vitest run tests/backtest/ tests/utils/logger.test.ts tests/utils/feature-flags.test.ts`
- **After every plan wave:** Run `npx vitest run`
- **Before `/gsd:verify-work`:** Full suite must be green
- **Max feedback latency:** 15 seconds

---

## Per-Task Verification Map

| Task ID | Plan | Wave | Requirement | Test Type | Automated Command | File Exists | Status |
|---------|------|------|-------------|-----------|-------------------|-------------|--------|
| 10-01-01 | 01 | 1 | BT-05 | unit | `npx vitest run tests/utils/logger.test.ts` | ❌ W0 | ⬜ pending |
| 10-01-02 | 01 | 1 | BT-04 | unit | `npx vitest run tests/utils/feature-flags.test.ts` | ❌ W0 | ⬜ pending |
| 10-02-01 | 02 | 2 | BT-01 | unit | `npx vitest run tests/backtest/portfolio-simulator.test.ts` | ❌ W0 | ⬜ pending |
| 10-02-02 | 02 | 2 | BT-02 | unit | `npx vitest run tests/backtest/portfolio-simulator.test.ts` | ❌ W0 | ⬜ pending |
| 10-03-01 | 03 | 3 | BT-03 | unit | `npx vitest run tests/backtest/walk-forward.test.ts` | ❌ W0 | ⬜ pending |

*Status: ⬜ pending · ✅ green · ❌ red · ⚠️ flaky*

---

## Wave 0 Requirements

- [ ] `tests/backtest/portfolio-simulator.test.ts` — stubs for BT-01, BT-02
- [ ] `tests/backtest/walk-forward.test.ts` — stubs for BT-03
- [ ] `tests/utils/feature-flags.test.ts` — stubs for BT-04
- [ ] `tests/utils/logger.test.ts` — stubs for BT-05
- [ ] `npm install pino && npm install --save-dev pino-pretty` — new dependency

---

## Manual-Only Verifications

| Behavior | Requirement | Why Manual | Test Instructions |
|----------|-------------|------------|-------------------|
| Feature flag toggle restores v1.1 in <30s | BT-04 | Timing requirement | Set all flags to false in config.json, run any CLI command, verify v1.1 behavior |

---

## Validation Sign-Off

- [ ] All tasks have `<automated>` verify or Wave 0 dependencies
- [ ] Sampling continuity: no 3 consecutive tasks without automated verify
- [ ] Wave 0 covers all MISSING references
- [ ] No watch-mode flags
- [ ] Feedback latency < 15s
- [ ] `nyquist_compliant: true` set in frontmatter

**Approval:** pending
