---
phase: 16-alerting-monitoring
plan: 01
subsystem: alerting
tags: [discord, telegram, webhooks, notifications, retry, deduplication]

requires:
  - phase: 10-foundation
    provides: pino logger, feature flags, config schema
provides:
  - AlertEvent, AlertTransport, TransportResult types
  - Discord webhook transport with retry and rate-limit handling
  - Telegram bot transport with MarkdownV2
  - File fallback transport (guaranteed delivery)
  - Alert batcher (Discord 10-embed limit)
  - Alert formatter (Discord embeds + Telegram markdown)
  - AlertDispatcher with deduplication and transport orchestration
  - Config schema alerting section (backward-compatible)
affects: [16-02-cli-integration]

tech-stack:
  added: []
  patterns: [transport-interface, deduplication-map, exponential-backoff, file-fallback]

key-files:
  created:
    - src/alerts/types.ts
    - src/alerts/formatter.ts
    - src/alerts/batcher.ts
    - src/alerts/dispatcher.ts
    - src/alerts/transports/discord.ts
    - src/alerts/transports/telegram.ts
    - src/alerts/transports/file-fallback.ts
    - tests/alerts/formatter.test.ts
    - tests/alerts/batcher.test.ts
    - tests/alerts/discord.test.ts
    - tests/alerts/telegram.test.ts
    - tests/alerts/fallback.test.ts
    - tests/alerts/dispatcher.test.ts
  modified:
    - src/config/schema.ts

key-decisions:
  - "Transport interface pattern: AlertTransport with name + send() for uniform dispatch"
  - "Deduplication uses in-memory Map with type:title hash key, configurable window (default 30min)"
  - "Discord retry: 3 attempts with delays [1000, 2000, 4000]ms, plus 429 Retry-After header support"
  - "Telegram is single-attempt (no retry) as secondary channel"
  - "File fallback triggers only when ALL webhook transports fail"
  - "Zero new npm dependencies -- uses native fetch() and existing write-file-atomic"

patterns-established:
  - "AlertTransport interface: { name: string; send(events): Promise<TransportResult> }"
  - "Dispatcher DI pattern: createAlertDispatcher accepts transports array + fallback for testability"

requirements-completed: [ALERT-01, ALERT-02, ALERT-03, ALERT-04]

duration: 5min
completed: 2026-03-17
---

# Phase 16 Plan 01: Alerting Module Summary

**Discord/Telegram alert transports with retry, deduplication, batching, and disk fallback for guaranteed delivery of critical trading events**

## Performance

- **Duration:** 5 min
- **Started:** 2026-03-17T18:49:09Z
- **Completed:** 2026-03-17T18:55:00Z
- **Tasks:** 3/3
- **Files created:** 13
- **Files modified:** 1

## Accomplishments
- Complete alerting module with 3 transports (Discord, Telegram, file fallback)
- Discord transport with exponential backoff retry (3 attempts) and 429 rate-limit handling
- Alert dispatcher with in-memory deduplication and parallel transport routing
- Config schema extended with alerting section (fully backward-compatible via defaults)
- 45 tests across 6 test files, all passing
- Zero new npm dependencies added

## Task Commits

Each task was committed atomically:

1. **Task 1: Alert types, config schema, formatter, and batcher** - `4990768` (feat)
2. **Task 2: Discord, Telegram, and file-fallback transports** - `e76e0a4` (feat)
3. **Task 3: AlertDispatcher with transport orchestration and deduplication** - `952fed6` (feat)

## Files Created/Modified
- `src/alerts/types.ts` - AlertEvent, AlertTransport, TransportResult, DiscordEmbed, AlertConfig types
- `src/alerts/formatter.ts` - toDiscordEmbeds (severity-colored embeds) and toTelegramMarkdown (MarkdownV2 with escaping)
- `src/alerts/batcher.ts` - batchAlerts splits at Discord 10-embed limit
- `src/alerts/dispatcher.ts` - createAlertDispatcher with dedup, parallel dispatch, fallback orchestration
- `src/alerts/transports/discord.ts` - Discord webhook with retry, backoff, rate-limit handling
- `src/alerts/transports/telegram.ts` - Telegram bot sendMessage with MarkdownV2
- `src/alerts/transports/file-fallback.ts` - URGENT-ALERTS.md writer via write-file-atomic
- `src/config/schema.ts` - Extended ConfigSchema with alerting section (discord, telegram, dedup, fallback)
- `tests/alerts/*.test.ts` - 6 test files with 45 tests total

## Decisions Made
- Transport interface pattern enables uniform dispatch and easy testability via DI
- Deduplication uses in-memory Map (type:title key), configurable window defaulting to 30 minutes
- Discord retry delays: [1000, 2000, 4000]ms with 429 Retry-After header support
- Telegram has no retry (single attempt) since it is the optional secondary channel
- File fallback triggers only when ALL webhook transports fail (not on partial failure)
- Zero new dependencies: native fetch() for HTTP, existing write-file-atomic for disk

## Deviations from Plan

### Auto-fixed Issues

**1. [Rule 1 - Bug] Removed unused variable in Discord transport**
- **Found during:** Task 2 (Discord transport)
- **Issue:** Unused `embeds` variable from top-level toDiscordEmbeds call (batching handles this per-batch)
- **Fix:** Removed the unused variable
- **Files modified:** src/alerts/transports/discord.ts
- **Verification:** tsc --noEmit passes clean

---

**Total deviations:** 1 auto-fixed (1 bug)
**Impact on plan:** Trivial cleanup. No scope creep.

## Issues Encountered
None

## User Setup Required
None - no external service configuration required. Discord webhook URL and Telegram bot token are configured via config.json when the user is ready to enable alerting.

## Next Phase Readiness
- Alerting module complete, ready for CLI integration (Plan 02)
- dispatchAlerts convenience function exported for direct use in risk-check, score-idea, etc.
- Config schema accepts alerting config; existing config.json without alerting section continues to parse

## Self-Check: PASSED

- 14/14 files found
- 3/3 commits found
- 45/45 tests passing
- TypeScript compiles clean

---
*Phase: 16-alerting-monitoring*
*Completed: 2026-03-17*
