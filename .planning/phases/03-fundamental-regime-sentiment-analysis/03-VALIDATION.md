---
phase: 3
slug: fundamental-regime-sentiment-analysis
status: draft
nyquist_compliant: false
wave_0_complete: false
created: 2026-03-15
---

# Phase 3 — Validation Strategy

> Per-phase validation contract for feedback sampling during execution.

---

## Test Infrastructure

| Property | Value |
|----------|-------|
| **Framework** | vitest ^3.0.0 |
| **Config file** | Implicit (vitest finds tests/ by convention) |
| **Quick run command** | `npx vitest run tests/analysis/fundamental.test.ts tests/analysis/regime.test.ts tests/analysis/sentiment.test.ts` |
| **Full suite command** | `npx vitest run` |
| **Estimated runtime** | ~5 seconds |

---

## Sampling Rate

- **After every task commit:** Run `npx vitest run tests/analysis/fundamental.test.ts tests/analysis/regime.test.ts tests/analysis/sentiment.test.ts`
- **After every plan wave:** Run `npx vitest run`
- **Before `/gsd:verify-work`:** Full suite must be green
- **Max feedback latency:** 5 seconds

---

## Per-Task Verification Map

| Task ID | Plan | Wave | Requirement | Test Type | Automated Command | File Exists | Status |
|---------|------|------|-------------|-----------|-------------------|-------------|--------|
| 3-01-01 | 01 | 1 | FUND-01 | unit | `npx vitest run tests/data/fmp.test.ts -t "fetch"` | ❌ W0 | ⬜ pending |
| 3-01-02 | 01 | 1 | FUND-02 | unit | `npx vitest run tests/analysis/fundamental.test.ts -t "score"` | ❌ W0 | ⬜ pending |
| 3-01-03 | 01 | 1 | FUND-03 | unit | `npx vitest run tests/analysis/fundamental.test.ts -t "red flag"` | ❌ W0 | ⬜ pending |
| 3-01-04 | 01 | 1 | FUND-04 | unit | `npx vitest run tests/analysis/fundamental.test.ts -t "earnings"` | ❌ W0 | ⬜ pending |
| 3-02-01 | 02 | 1 | RGME-01 | unit | `npx vitest run tests/analysis/regime.test.ts -t "classify"` | ❌ W0 | ⬜ pending |
| 3-02-02 | 02 | 1 | RGME-02 | unit | `npx vitest run tests/analysis/regime.test.ts -t "signals"` | ❌ W0 | ⬜ pending |
| 3-02-03 | 02 | 1 | RGME-03 | unit | `npx vitest run tests/analysis/regime.test.ts -t "exposure"` | ❌ W0 | ⬜ pending |
| 3-02-04 | 02 | 1 | RGME-04 | unit | `npx vitest run tests/analysis/regime.test.ts -t "confirmation"` | ❌ W0 | ⬜ pending |
| 3-03-01 | 03 | 1 | SENT-01 | unit | `npx vitest run tests/data/finnhub.test.ts -t "fetch"` | ❌ W0 | ⬜ pending |
| 3-03-02 | 03 | 1 | SENT-02 | unit | `npx vitest run tests/analysis/sentiment.test.ts -t "score"` | ❌ W0 | ⬜ pending |
| 3-03-03 | 03 | 1 | SENT-03 | unit | `npx vitest run tests/analysis/sentiment.test.ts -t "material"` | ❌ W0 | ⬜ pending |
| 3-03-04 | 03 | 1 | SENT-04 | unit | `npx vitest run tests/analysis/sentiment.test.ts -t "veto"` | ❌ W0 | ⬜ pending |

*Status: ⬜ pending · ✅ green · ❌ red · ⚠️ flaky*

---

## Wave 0 Requirements

- [ ] `tests/data/fmp.test.ts` — stubs for FUND-01 (FMP API client mocking)
- [ ] `tests/data/finnhub.test.ts` — stubs for SENT-01 (Finnhub API client mocking)
- [ ] `tests/analysis/fundamental.test.ts` — stubs for FUND-02, FUND-03, FUND-04
- [ ] `tests/analysis/regime.test.ts` — stubs for RGME-01, RGME-02, RGME-03, RGME-04
- [ ] `tests/analysis/sentiment.test.ts` — stubs for SENT-02, SENT-03, SENT-04

*Existing vitest infrastructure covers framework needs.*

---

## Manual-Only Verifications

| Behavior | Requirement | Why Manual | Test Instructions |
|----------|-------------|------------|-------------------|
| Claude evaluates headline sentiment at runtime | SENT-02 | LLM judgment cannot be unit-tested deterministically | Run `score-idea AAPL`, verify Claude provides sentiment assessment from displayed headlines |

---

## Validation Sign-Off

- [ ] All tasks have `<automated>` verify or Wave 0 dependencies
- [ ] Sampling continuity: no 3 consecutive tasks without automated verify
- [ ] Wave 0 covers all MISSING references
- [ ] No watch-mode flags
- [ ] Feedback latency < 5s
- [ ] `nyquist_compliant: true` set in frontmatter

**Approval:** pending
