---
phase: 12
slug: sentiment-nlp-upgrade
status: draft
nyquist_compliant: false
wave_0_complete: false
created: 2026-03-17
---

# Phase 12 — Validation Strategy

> Per-phase validation contract for feedback sampling during execution.

---

## Test Infrastructure

| Property | Value |
|----------|-------|
| **Framework** | Vitest (latest, already configured) |
| **Config file** | vitest.config.ts |
| **Quick run command** | `npx vitest run tests/analysis/sentiment.test.ts tests/analysis/sentiment-lexicon.test.ts tests/analysis/sentiment-weights.test.ts` |
| **Full suite command** | `npx vitest run` |
| **Estimated runtime** | ~15 seconds |

---

## Sampling Rate

- **After every task commit:** Run `npx vitest run tests/analysis/sentiment.test.ts tests/analysis/sentiment-lexicon.test.ts tests/analysis/sentiment-weights.test.ts`
- **After every plan wave:** Run `npx vitest run`
- **Before `/gsd:verify-work`:** Full suite must be green
- **Max feedback latency:** 15 seconds

---

## Per-Task Verification Map

| Task ID | Plan | Wave | Requirement | Test Type | Automated Command | File Exists | Status |
|---------|------|------|-------------|-----------|-------------------|-------------|--------|
| 12-01-01 | 01 | 1 | SENT-01 | unit | `npx vitest run tests/analysis/sentiment-lexicon.test.ts -t "afinn"` | ❌ W0 | ⬜ pending |
| 12-01-02 | 01 | 1 | SENT-01 | unit | `npx vitest run tests/analysis/sentiment-lexicon.test.ts -t "3382"` | ❌ W0 | ⬜ pending |
| 12-01-03 | 01 | 1 | SENT-04 | unit | `npx vitest run tests/analysis/sentiment-lexicon.test.ts -t "override"` | ❌ W0 | ⬜ pending |
| 12-01-04 | 01 | 1 | SENT-04 | unit | `npx vitest run tests/analysis/sentiment-lexicon.test.ts -t "specific"` | ❌ W0 | ⬜ pending |
| 12-02-01 | 02 | 1 | SENT-02 | unit | `npx vitest run tests/analysis/sentiment-weights.test.ts -t "decay"` | ❌ W0 | ⬜ pending |
| 12-02-02 | 02 | 1 | SENT-02 | unit | `npx vitest run tests/analysis/sentiment-weights.test.ts -t "trading"` | ❌ W0 | ⬜ pending |
| 12-02-03 | 02 | 1 | SENT-03 | unit | `npx vitest run tests/analysis/sentiment-weights.test.ts -t "source"` | ❌ W0 | ⬜ pending |
| 12-02-04 | 02 | 1 | SENT-03 | unit | `npx vitest run tests/analysis/sentiment-weights.test.ts -t "default"` | ❌ W0 | ⬜ pending |
| 12-03-01 | 03 | 2 | ALL | unit | `npx vitest run tests/analysis/sentiment.test.ts -t "feature flag"` | ❌ W0 | ⬜ pending |
| 12-03-02 | 03 | 2 | ALL | integration | `npx vitest run tests/decision/scorecard.test.ts` | ✅ | ⬜ pending |

*Status: ⬜ pending · ✅ green · ❌ red · ⚠️ flaky*

---

## Wave 0 Requirements

- [ ] `tests/analysis/sentiment-lexicon.test.ts` — stubs for SENT-01, SENT-04 (lexicon loading, override merging, word count, specific overrides)
- [ ] `tests/analysis/sentiment-weights.test.ts` — stubs for SENT-02, SENT-03 (temporal decay, trading day computation, source credibility tiers, default fallback)
- [ ] Update `tests/analysis/sentiment.test.ts` — add feature flag toggle tests, NLP scoring integration tests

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
