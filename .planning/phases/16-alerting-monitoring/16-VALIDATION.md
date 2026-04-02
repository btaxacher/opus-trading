---
phase: 16
slug: alerting-monitoring
status: draft
nyquist_compliant: false
wave_0_complete: false
created: 2026-03-17
---

# Phase 16 — Validation Strategy

> Per-phase validation contract for feedback sampling during execution.

---

## Test Infrastructure

| Property | Value |
|----------|-------|
| **Framework** | vitest ^3.0.0 |
| **Config file** | package.json scripts (`npx vitest run`) |
| **Quick run command** | `npx vitest run tests/alerts/` |
| **Full suite command** | `npx vitest run` |
| **Estimated runtime** | ~5 seconds |

---

## Sampling Rate

- **After every task commit:** Run `npx vitest run tests/alerts/`
- **After every plan wave:** Run `npx vitest run`
- **Before `/gsd:verify-work`:** Full suite must be green
- **Max feedback latency:** 5 seconds

---

## Per-Task Verification Map

| Task ID | Plan | Wave | Requirement | Test Type | Automated Command | File Exists | Status |
|---------|------|------|-------------|-----------|-------------------|-------------|--------|
| 16-01-01 | 01 | 1 | ALERT-01 | unit | `npx vitest run tests/alerts/discord.test.ts -t "sends embed"` | ❌ W0 | ⬜ pending |
| 16-01-02 | 01 | 1 | ALERT-02 | unit | `npx vitest run tests/alerts/telegram.test.ts -t "sends message"` | ❌ W0 | ⬜ pending |
| 16-01-03 | 01 | 1 | ALERT-03 | unit | `npx vitest run tests/alerts/batcher.test.ts -t "batches"` | ❌ W0 | ⬜ pending |
| 16-01-04 | 01 | 1 | ALERT-04 | unit | `npx vitest run tests/alerts/fallback.test.ts -t "writes fallback"` | ❌ W0 | ⬜ pending |
| 16-01-05 | 01 | 1 | ALERT-01..04 | unit | `npx vitest run tests/alerts/dispatcher.test.ts` | ❌ W0 | ⬜ pending |
| 16-01-06 | 01 | 1 | ALERT-01..02 | unit | `npx vitest run tests/alerts/formatter.test.ts` | ❌ W0 | ⬜ pending |

*Status: ⬜ pending · ✅ green · ❌ red · ⚠️ flaky*

---

## Wave 0 Requirements

- [ ] `tests/alerts/discord.test.ts` — covers ALERT-01 (mock fetch, verify embed structure)
- [ ] `tests/alerts/telegram.test.ts` — covers ALERT-02 (mock fetch, verify sendMessage payload)
- [ ] `tests/alerts/batcher.test.ts` — covers ALERT-03 (batching logic, embed count limits)
- [ ] `tests/alerts/fallback.test.ts` — covers ALERT-04 (retry exhaustion, file write)
- [ ] `tests/alerts/dispatcher.test.ts` — covers integration of all transports
- [ ] `tests/alerts/formatter.test.ts` — covers AlertEvent to embed/markdown conversion

---

## Manual-Only Verifications

| Behavior | Requirement | Why Manual | Test Instructions |
|----------|-------------|------------|-------------------|
| Discord embed renders correctly | ALERT-01 | Visual rendering in Discord client | Send test alert via `test-alerts`, verify embed colors/fields in Discord channel |
| Telegram markdown renders correctly | ALERT-02 | Visual rendering in Telegram client | Send test alert via `test-alerts --channel telegram`, verify formatting in chat |

---

## Validation Sign-Off

- [ ] All tasks have `<automated>` verify or Wave 0 dependencies
- [ ] Sampling continuity: no 3 consecutive tasks without automated verify
- [ ] Wave 0 covers all MISSING references
- [ ] No watch-mode flags
- [ ] Feedback latency < 5s
- [ ] `nyquist_compliant: true` set in frontmatter

**Approval:** pending
