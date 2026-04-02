---
phase: 1
slug: foundation-data-layer
status: draft
nyquist_compliant: false
wave_0_complete: false
created: 2026-03-14
---

# Phase 1 — Validation Strategy

> Per-phase validation contract for feedback sampling during execution.

---

## Test Infrastructure

| Property | Value |
|----------|-------|
| **Framework** | Vitest 3.x |
| **Config file** | none — Wave 0 installs vitest.config.ts |
| **Quick run command** | `npx vitest run --reporter=verbose` |
| **Full suite command** | `npx vitest run` |
| **Estimated runtime** | ~5 seconds |

---

## Sampling Rate

- **After every task commit:** Run `npx vitest run --reporter=verbose`
- **After every plan wave:** Run `npx vitest run`
- **Before `/gsd:verify-work`:** Full suite must be green
- **Max feedback latency:** 5 seconds

---

## Per-Task Verification Map

| Task ID | Plan | Wave | Requirement | Test Type | Automated Command | File Exists | Status |
|---------|------|------|-------------|-----------|-------------------|-------------|--------|
| 1-01-01 | 01 | 0 | FOUND-01 | unit | `npx vitest run tests/portfolio/state.test.ts` | ❌ W0 | ⬜ pending |
| 1-01-02 | 01 | 0 | FOUND-02 | integration | `npx vitest run tests/data/yahoo.test.ts` | ❌ W0 | ⬜ pending |
| 1-01-03 | 01 | 0 | FOUND-03 | unit | `npx vitest run tests/data/cache.test.ts` | ❌ W0 | ⬜ pending |
| 1-01-04 | 01 | 0 | FOUND-04 | unit | `npx vitest run tests/cli.test.ts` | ❌ W0 | ⬜ pending |
| 1-01-05 | 01 | 0 | FOUND-05 | unit | `npx vitest run tests/data/validation.test.ts` | ❌ W0 | ⬜ pending |
| 1-01-06 | 01 | 0 | FOUND-06 | unit | `npx vitest run tests/portfolio/nav.test.ts` | ❌ W0 | ⬜ pending |
| 1-01-07 | 01 | 0 | FOUND-07 | unit | `npx vitest run tests/portfolio/nav-history.test.ts` | ❌ W0 | ⬜ pending |
| 1-01-08 | 01 | 0 | FOUND-08 | unit | `npx vitest run tests/config/loader.test.ts` | ❌ W0 | ⬜ pending |

*Status: ⬜ pending · ✅ green · ❌ red · ⚠️ flaky*

---

## Wave 0 Requirements

- [ ] `vitest.config.ts` — Vitest configuration file
- [ ] `tests/portfolio/state.test.ts` — stubs for FOUND-01
- [ ] `tests/data/yahoo.test.ts` — stubs for FOUND-02 (with mocked HTTP)
- [ ] `tests/data/cache.test.ts` — stubs for FOUND-03
- [ ] `tests/cli.test.ts` — stubs for FOUND-04
- [ ] `tests/data/validation.test.ts` — stubs for FOUND-05
- [ ] `tests/portfolio/nav.test.ts` — stubs for FOUND-06
- [ ] `tests/portfolio/nav-history.test.ts` — stubs for FOUND-07
- [ ] `tests/config/loader.test.ts` — stubs for FOUND-08

---

## Manual-Only Verifications

| Behavior | Requirement | Why Manual | Test Instructions |
|----------|-------------|------------|-------------------|
| Yahoo Finance live data fetch | FOUND-02 | Requires network + live API | Run `npx tsx src/cli.ts fetch-prices AAPL` and verify OHLCV output |
| European ticker support | FOUND-02 | Market-hours dependent | Run `npx tsx src/cli.ts fetch-prices SAP.DE` during XETRA hours |

---

## Validation Sign-Off

- [ ] All tasks have `<automated>` verify or Wave 0 dependencies
- [ ] Sampling continuity: no 3 consecutive tasks without automated verify
- [ ] Wave 0 covers all MISSING references
- [ ] No watch-mode flags
- [ ] Feedback latency < 5s
- [ ] `nyquist_compliant: true` set in frontmatter

**Approval:** pending
