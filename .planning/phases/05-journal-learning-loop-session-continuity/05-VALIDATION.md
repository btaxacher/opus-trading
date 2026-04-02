---
phase: 5
slug: journal-learning-loop-session-continuity
status: draft
nyquist_compliant: false
wave_0_complete: false
created: 2026-03-15
---

# Phase 5 — Validation Strategy

> Per-phase validation contract for feedback sampling during execution.

---

## Test Infrastructure

| Property | Value |
|----------|-------|
| **Framework** | vitest ^3.0.0 |
| **Config file** | vitest.config.ts |
| **Quick run command** | `npx vitest run tests/journal/` |
| **Full suite command** | `npx vitest run` |
| **Estimated runtime** | ~5 seconds |

---

## Sampling Rate

- **After every task commit:** Run `npx vitest run tests/journal/`
- **After every plan wave:** Run `npx vitest run`
- **Before `/gsd:verify-work`:** Full suite must be green
- **Max feedback latency:** 10 seconds

---

## Per-Task Verification Map

| Task ID | Plan | Wave | Requirement | Test Type | Automated Command | File Exists | Status |
|---------|------|------|-------------|-----------|-------------------|-------------|--------|
| 05-01-01 | 01 | 1 | JRNL-01 | unit | `npx vitest run tests/journal/journal.test.ts -t "create"` | ❌ W0 | ⬜ pending |
| 05-01-02 | 01 | 1 | JRNL-02 | unit | `npx vitest run tests/journal/journal.test.ts -t "contains"` | ❌ W0 | ⬜ pending |
| 05-01-03 | 01 | 1 | JRNL-03 | unit | `npx vitest run tests/journal/review.test.ts -t "weekly"` | ❌ W0 | ⬜ pending |
| 05-01-04 | 01 | 1 | JRNL-04 | unit | `npx vitest run tests/journal/review.test.ts -t "monthly"` | ❌ W0 | ⬜ pending |
| 05-02-01 | 02 | 1 | LERN-01 | unit | `npx vitest run tests/journal/learning.test.ts -t "extract"` | ❌ W0 | ⬜ pending |
| 05-02-02 | 02 | 1 | LERN-02 | unit | `npx vitest run tests/journal/learning.test.ts -t "store"` | ❌ W0 | ⬜ pending |
| 05-02-03 | 02 | 1 | LERN-03 | unit | `npx vitest run tests/journal/learning.test.ts -t "minimum"` | ❌ W0 | ⬜ pending |
| 05-02-04 | 02 | 1 | LERN-04 | unit | `npx vitest run tests/journal/learning.test.ts -t "confidence"` | ❌ W0 | ⬜ pending |
| 05-03-01 | 03 | 2 | SESS-01 | unit | `npx vitest run tests/journal/handoff.test.ts -t "generate"` | ❌ W0 | ⬜ pending |
| 05-03-02 | 03 | 2 | SESS-02 | unit | `npx vitest run tests/journal/handoff.test.ts -t "sections"` | ❌ W0 | ⬜ pending |
| 05-03-03 | 03 | 2 | SESS-03 | manual | N/A (Claude convention) | N/A | ⬜ pending |

*Status: ⬜ pending · ✅ green · ❌ red · ⚠️ flaky*

---

## Wave 0 Requirements

- [ ] `tests/journal/journal.test.ts` — stubs for JRNL-01, JRNL-02
- [ ] `tests/journal/review.test.ts` — stubs for JRNL-03, JRNL-04
- [ ] `tests/journal/learning.test.ts` — stubs for LERN-01, LERN-02, LERN-03, LERN-04
- [ ] `tests/journal/handoff.test.ts` — stubs for SESS-01, SESS-02

---

## Manual-Only Verifications

| Behavior | Requirement | Why Manual | Test Instructions |
|----------|-------------|------------|-------------------|
| Session start reads HANDOFF.md first | SESS-03 | Claude convention, not code-enforced | Verify CLAUDE.md documents this convention; confirm Claude reads HANDOFF.md at session start |

---

## Validation Sign-Off

- [ ] All tasks have `<automated>` verify or Wave 0 dependencies
- [ ] Sampling continuity: no 3 consecutive tasks without automated verify
- [ ] Wave 0 covers all MISSING references
- [ ] No watch-mode flags
- [ ] Feedback latency < 10s
- [ ] `nyquist_compliant: true` set in frontmatter

**Approval:** pending
