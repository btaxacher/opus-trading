---
phase: 7
slug: dynamic-universe
status: draft
nyquist_compliant: false
wave_0_complete: false
created: 2026-03-16
---

# Phase 7 — Validation Strategy

> Per-phase validation contract for feedback sampling during execution.

---

## Test Infrastructure

| Property | Value |
|----------|-------|
| **Framework** | vitest ^3.0.0 |
| **Config file** | vitest implicit (package.json scripts) |
| **Quick run command** | `npx vitest run tests/universe/ -x` |
| **Full suite command** | `npx vitest run` |
| **Estimated runtime** | ~15 seconds |

---

## Sampling Rate

- **After every task commit:** Run `npx vitest run tests/universe/ -x`
- **After every plan wave:** Run `npx vitest run`
- **Before `/gsd:verify-work`:** Full suite must be green
- **Max feedback latency:** 15 seconds

---

## Per-Task Verification Map

| Task ID | Plan | Wave | Requirement | Test Type | Automated Command | File Exists | Status |
|---------|------|------|-------------|-----------|-------------------|-------------|--------|
| 07-01-01 | 01 | 0 | UNIV-07 | unit | `npx vitest run tests/universe/ticker-map.test.ts -x` | ❌ W0 | ⬜ pending |
| 07-01-02 | 01 | 0 | UNIV-08 | unit | `npx vitest run tests/universe/snapshot.test.ts -x` | ❌ W0 | ⬜ pending |
| 07-01-03 | 01 | 0 | UNIV-01 | unit | `npx vitest run tests/universe/staleness.test.ts -x` | ❌ W0 | ⬜ pending |
| 07-01-04 | 01 | 1 | UNIV-02, UNIV-03, UNIV-04 | unit+integration | `npx vitest run tests/universe/refresh.test.ts -x` | ❌ W0 | ⬜ pending |
| 07-02-01 | 02 | 0 | UNIV-05, UNIV-06 | unit+integration | `npx vitest run tests/universe/discover.test.ts -x` | ❌ W0 | ⬜ pending |

*Status: ⬜ pending · ✅ green · ❌ red · ⚠️ flaky*

---

## Wave 0 Requirements

- [ ] `tests/universe/staleness.test.ts` — stubs for UNIV-01
- [ ] `tests/universe/refresh.test.ts` — stubs for UNIV-02, UNIV-03, UNIV-04
- [ ] `tests/universe/discover.test.ts` — stubs for UNIV-05, UNIV-06
- [ ] `tests/universe/ticker-map.test.ts` — stubs for UNIV-07
- [ ] `tests/universe/snapshot.test.ts` — stubs for UNIV-08

---

## Manual-Only Verifications

| Behavior | Requirement | Why Manual | Test Instructions |
|----------|-------------|------------|-------------------|
| CLI output formatting of diff table | UNIV-03 | Visual formatting verification | Run `npx tsx src/cli.ts refresh-universe` and inspect table output |
| Scalable Capital exchange compatibility | UNIV-06 | Requires external validation of supported exchanges | Verify discovered stocks are tradable on Scalable Capital |

---

## Validation Sign-Off

- [ ] All tasks have `<automated>` verify or Wave 0 dependencies
- [ ] Sampling continuity: no 3 consecutive tasks without automated verify
- [ ] Wave 0 covers all MISSING references
- [ ] No watch-mode flags
- [ ] Feedback latency < 15s
- [ ] `nyquist_compliant: true` set in frontmatter

**Approval:** pending
