# Phase 16: Alerting & Monitoring - Research

**Researched:** 2026-03-17
**Domain:** Webhook-based notification delivery (Discord, Telegram), message batching, fallback persistence
**Confidence:** HIGH

## Summary

Phase 16 adds real-time alerting for critical trading events that occur between Claude Code sessions. The system must notify the operator (via Discord webhook and optionally Telegram) when circuit breakers trigger, stop-losses approach within 2%, or market regime changes. Since the Opus Trading system is a CLI-based Node.js/TypeScript application with no web server, the alerting layer is a pure outbound notification module -- no inbound webhooks, no event loops, no daemons.

The implementation is straightforward: both Discord webhooks and Telegram Bot API are simple HTTPS POST endpoints that can be called with Node.js native `fetch()` (available since Node 18+, which this project uses with ES2022 target). No external libraries are needed. The main engineering challenge is rate-limit-aware message batching for Discord (5 requests per 2 seconds per webhook, ~30/min effective) and reliable fallback to disk when delivery fails.

**Primary recommendation:** Build a channel-agnostic `AlertDispatcher` with pluggable transports (Discord, Telegram, file fallback). Use native `fetch()` for HTTP calls. Batch alerts into single embed-rich messages. Gate behind `v2_alerting` feature flag.

<phase_requirements>
## Phase Requirements

| ID | Description | Research Support |
|----|-------------|-----------------|
| ALERT-01 | Discord Webhook for critical events (Circuit Breaker, Stop-Loss <2%, Regime change) | Discord Execute Webhook API via native fetch, embed-based rich messages with color-coded severity |
| ALERT-02 | Telegram Bot as optional second channel | Telegram sendMessage API via native fetch, MarkdownV2 formatting, independent transport |
| ALERT-03 | Message Batching (Discord 30 req/min limit) | Queue-based batcher with flush interval, combine multiple alerts into single embed array (max 10 per message) |
| ALERT-04 | Fallback to state/URGENT-ALERTS.md on webhook failure | 3 retries with exponential backoff, append-to-file fallback using write-file-atomic |
</phase_requirements>

## Standard Stack

### Core
| Library | Version | Purpose | Why Standard |
|---------|---------|---------|--------------|
| Native `fetch` | Node 18+ built-in | HTTP POST to Discord/Telegram | Zero dependencies, project already uses ES2022 target |
| write-file-atomic | ^7.0.1 | Safe fallback file writes | Already in project dependencies, prevents corruption |
| pino | ^10.3.1 | Structured logging for alert lifecycle | Already in project, child logger pattern established |
| zod | ^3.24.0 | Config validation for webhook URLs, tokens | Already in project, used for all config schemas |

### Supporting
| Library | Version | Purpose | When to Use |
|---------|---------|---------|-------------|
| (none needed) | - | - | All requirements met with existing dependencies |

### Alternatives Considered
| Instead of | Could Use | Tradeoff |
|------------|-----------|----------|
| Native fetch | discord-webhook-node (npm) | Unnecessary dependency for simple POST; adds 1 dep for no benefit |
| Native fetch | node-telegram-bot-api (npm) | Overkill -- we only need sendMessage, not polling/webhooks |
| Custom batcher | Bull/BullMQ queue | Massive overkill for CLI app doing 3-5 alerts/day |

**Installation:**
```bash
# No new dependencies needed -- all already in package.json
```

## Architecture Patterns

### Recommended Project Structure
```
src/
  alerts/
    types.ts           # AlertEvent, AlertSeverity, TransportResult types
    dispatcher.ts      # AlertDispatcher: queue, batch, dispatch to transports
    transports/
      discord.ts       # Discord webhook transport (fetch + embeds)
      telegram.ts      # Telegram bot transport (fetch + sendMessage)
      file-fallback.ts # Append to state/URGENT-ALERTS.md
    batcher.ts         # Message batching logic (combine alerts into batched payloads)
    formatter.ts       # Format AlertEvent into Discord embed / Telegram markdown
```

### Pattern 1: Channel-Agnostic Dispatcher
**What:** A dispatcher that accepts `AlertEvent` objects and routes them through configured transports.
**When to use:** Every alert trigger point (risk-check, regime analysis, CLI commands).
**Example:**
```typescript
// Types
interface AlertEvent {
  readonly type: 'circuit-breaker' | 'stop-loss-proximity' | 'regime-change';
  readonly severity: 'critical' | 'warning' | 'info';
  readonly title: string;
  readonly description: string;
  readonly fields: ReadonlyArray<{ name: string; value: string }>;
  readonly timestamp: string;
}

interface AlertTransport {
  readonly name: string;
  send(events: readonly AlertEvent[]): Promise<TransportResult>;
}

interface TransportResult {
  readonly success: boolean;
  readonly transport: string;
  readonly error?: string;
}

// Dispatcher dispatches to all configured transports, falls back to file
async function dispatchAlerts(
  events: readonly AlertEvent[],
  transports: readonly AlertTransport[],
  fallback: AlertTransport,
): Promise<readonly TransportResult[]> {
  // ...batch, send to each transport, fallback on all failures
}
```

### Pattern 2: Discord Embeds for Rich Alerts
**What:** Use Discord embed objects for color-coded, structured alert messages instead of plain text.
**When to use:** All Discord notifications.
**Example:**
```typescript
// Discord embed colors by severity
const SEVERITY_COLORS = {
  'critical': 0xFF0000,   // Red
  'warning': 0xFFA500,    // Orange
  'info': 0x3498DB,       // Blue
} as const;

interface DiscordEmbed {
  readonly title: string;
  readonly description: string;
  readonly color: number;
  readonly fields: ReadonlyArray<{ name: string; value: string; inline?: boolean }>;
  readonly timestamp: string;
  readonly footer?: { text: string };
}

// Execute webhook: POST to webhook URL
async function sendDiscordWebhook(
  webhookUrl: string,
  embeds: readonly DiscordEmbed[],
): Promise<Response> {
  return fetch(webhookUrl, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      username: 'Opus Trading',
      embeds,
    }),
  });
}
```

### Pattern 3: Feature-Flag Gated Integration
**What:** Alert dispatch is gated behind `v2_alerting` feature flag, consistent with all v2 features.
**When to use:** CLI integration points (risk-check, analyze-regime).
**Example:**
```typescript
if (isFeatureEnabled(config, 'v2_alerting')) {
  const criticalResults = results.filter(r => !r.passed);
  if (criticalResults.length > 0) {
    const events = criticalResults.map(toAlertEvent);
    await dispatchAlerts(events, config);
  }
}
```

### Anti-Patterns to Avoid
- **Inline fetch calls in CLI:** Do not scatter fetch calls throughout cli.ts. All notification logic belongs in the alerts module.
- **Blocking on alert delivery:** Alert dispatch should not block the CLI from returning results. Use fire-and-forget with error capture.
- **Storing webhook URLs in code:** URLs and tokens must come from config.json (with Zod validation), never hardcoded.
- **Sending one HTTP request per alert:** Batch multiple alerts into a single Discord message with multiple embeds (max 10).

## Don't Hand-Roll

| Problem | Don't Build | Use Instead | Why |
|---------|-------------|-------------|-----|
| Atomic file writes | Manual fs.writeFile | write-file-atomic (already in deps) | Race conditions, partial writes on crash |
| Retry with backoff | Custom retry loop | Simple 3-iteration loop with delays [1s, 2s, 4s] | Only 3 retries needed, no library warranted |
| JSON schema validation | Manual checks | Zod schema for alert config | Project convention, type inference |
| Structured logging | console.log | pino child logger `createLogger('alerts')` | Project convention (BT-05) |

**Key insight:** This phase requires zero new dependencies. The project already has everything needed. The complexity is in the wiring (where to trigger alerts, how to batch, how to fallback), not in the HTTP calls.

## Common Pitfalls

### Pitfall 1: Discord Rate Limit (429) Cascade
**What goes wrong:** Sending alerts in a tight loop triggers 429 responses, and retrying immediately makes it worse.
**Why it happens:** Discord rate limit is 5 requests per 2 seconds per webhook. A risk-check with 8+ violations sends too many individual messages.
**How to avoid:** Batch all alerts from a single command invocation into one message with multiple embeds (max 10 embeds per message). A single risk-check will never generate more than ~10 violations.
**Warning signs:** 429 HTTP status in transport response.

### Pitfall 2: Webhook URL Leaked in Logs
**What goes wrong:** The Discord webhook URL contains a secret token. Logging the full URL exposes it.
**Why it happens:** Debug logging of HTTP requests or config objects.
**How to avoid:** Add webhook URLs to Pino's `redact` array. Only log masked versions (last 8 chars).
**Warning signs:** Full URLs visible in stderr output.

### Pitfall 3: Fallback File Growing Unbounded
**What goes wrong:** URGENT-ALERTS.md grows indefinitely if webhooks are misconfigured.
**Why it happens:** Every failed delivery appends to the file without cleanup.
**How to avoid:** Prepend new alerts at the top (most recent first). Add a CLI subcommand `alerts-status` that shows pending alerts and can clear acknowledged ones. Cap file at 100 entries.
**Warning signs:** File size exceeding 50KB.

### Pitfall 4: Telegram Chat ID Discovery
**What goes wrong:** Users configure the bot token but don't know their chat_id.
**Why it happens:** Telegram requires a numeric chat_id that isn't obvious to find.
**How to avoid:** Document the setup: send /start to bot, then use `getUpdates` API to find chat_id. Provide a `test-alerts` CLI subcommand that sends a test message to verify config.
**Warning signs:** Telegram transport always failing with 400 errors.

### Pitfall 5: Alert Storms from Repeated Runs
**What goes wrong:** Running `risk-check` 3 times in a morning session sends 3 identical alert batches.
**Why it happens:** No deduplication of alerts within a time window.
**How to avoid:** Track last alert hash + timestamp in state. Suppress duplicate alerts within a 30-minute window.
**Warning signs:** Multiple identical Discord messages in quick succession.

## Code Examples

### Discord Webhook with Retry and Backoff
```typescript
// Source: Discord API docs + project patterns
const RETRY_DELAYS = [1000, 2000, 4000] as const;

async function sendWithRetry(
  webhookUrl: string,
  payload: object,
  logger: pino.Logger,
): Promise<{ success: boolean; error?: string }> {
  for (let attempt = 0; attempt <= RETRY_DELAYS.length; attempt++) {
    try {
      const res = await fetch(webhookUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });

      if (res.ok || res.status === 204) {
        return { success: true };
      }

      if (res.status === 429) {
        const retryAfter = Number(res.headers.get('Retry-After') ?? 5) * 1000;
        logger.warn({ retryAfter, attempt }, 'Discord rate limited');
        if (attempt < RETRY_DELAYS.length) {
          await new Promise(r => setTimeout(r, retryAfter));
          continue;
        }
      }

      return { success: false, error: `HTTP ${res.status}: ${res.statusText}` };
    } catch (err: unknown) {
      if (attempt < RETRY_DELAYS.length) {
        await new Promise(r => setTimeout(r, RETRY_DELAYS[attempt]));
        continue;
      }
      return {
        success: false,
        error: err instanceof Error ? err.message : 'Unknown error',
      };
    }
  }
  return { success: false, error: 'Max retries exceeded' };
}
```

### Telegram sendMessage
```typescript
// Source: Telegram Bot API docs (core.telegram.org/bots/api)
async function sendTelegramMessage(
  botToken: string,
  chatId: string,
  text: string,
  logger: pino.Logger,
): Promise<{ success: boolean; error?: string }> {
  const url = `https://api.telegram.org/bot${botToken}/sendMessage`;

  try {
    const res = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        chat_id: chatId,
        text,
        parse_mode: 'MarkdownV2',
        disable_notification: false,
      }),
    });

    if (res.ok) return { success: true };

    const body = await res.json().catch(() => ({}));
    return {
      success: false,
      error: `Telegram ${res.status}: ${(body as Record<string, unknown>).description ?? res.statusText}`,
    };
  } catch (err: unknown) {
    return {
      success: false,
      error: err instanceof Error ? err.message : 'Unknown error',
    };
  }
}
```

### File Fallback (URGENT-ALERTS.md)
```typescript
// Source: project patterns (write-file-atomic already used)
import { readFile } from 'node:fs/promises';
import writeFileAtomic from 'write-file-atomic';

async function appendUrgentAlert(
  alertPath: string,
  events: readonly AlertEvent[],
): Promise<void> {
  let existing = '';
  try {
    existing = await readFile(alertPath, 'utf-8');
  } catch {
    existing = '# URGENT ALERTS\n\nAlerts that could not be delivered via webhook.\n\n';
  }

  const newSection = events.map(e =>
    `## ${e.severity.toUpperCase()}: ${e.title}\n` +
    `**Time:** ${e.timestamp}\n` +
    `${e.description}\n` +
    e.fields.map(f => `- **${f.name}:** ${f.value}`).join('\n') +
    '\n'
  ).join('\n---\n\n');

  // Prepend new alerts (most recent first)
  const header = '# URGENT ALERTS\n\nAlerts that could not be delivered via webhook.\n\n';
  const content = existing.startsWith('# URGENT ALERTS')
    ? header + newSection + '\n---\n\n' + existing.slice(header.length)
    : header + newSection;

  await writeFileAtomic(alertPath, content);
}
```

### Config Schema Extension
```typescript
// Add to ConfigSchema in src/config/schema.ts
alerting: z.object({
  discord: z.object({
    webhookUrl: z.string().url().optional(),
    enabled: z.boolean().default(false),
  }).default({}),
  telegram: z.object({
    botToken: z.string().optional(),
    chatId: z.string().optional(),
    enabled: z.boolean().default(false),
  }).default({}),
  deduplicationWindowMs: z.number().default(30 * 60 * 1000), // 30 min
  fallbackPath: z.string().default('state/URGENT-ALERTS.md'),
}).default({}),
```

## State of the Art

| Old Approach | Current Approach | When Changed | Impact |
|--------------|------------------|--------------|--------|
| node-fetch package | Native fetch() in Node 18+ | Node 18 (April 2022) | Zero-dependency HTTP calls |
| Discord.js library for webhooks | Direct fetch to webhook URL | Always available | No 50MB+ Discord.js dependency for simple POST |
| Polling-based Telegram bots | One-way sendMessage (no polling needed) | N/A | We only send, never receive -- simplest possible integration |

**Deprecated/outdated:**
- `node-fetch`: Unnecessary since Node 18+ has native fetch. This project targets ES2022.
- `request` / `axios`: Unnecessary for simple POST requests with native fetch.

## Open Questions

1. **Discord Webhook Setup**
   - What we know: User needs to create a webhook in Discord server settings
   - What's unclear: Whether user already has a Discord server for this purpose
   - Recommendation: Document setup steps in a `docs/alerting-setup.md`, provide `test-alerts` CLI command

2. **Telegram Bot Registration**
   - What we know: Requires BotFather registration and chat_id discovery
   - What's unclear: Whether user wants Telegram at all (marked "optional" in requirements)
   - Recommendation: Make Telegram entirely opt-in via config, document BotFather flow

3. **Alert Trigger Points**
   - What we know: risk-check and analyze-regime are the main trigger commands
   - What's unclear: Should alerts also fire from score-idea (e.g., when a scored ticker hits GO threshold)?
   - Recommendation: Start with risk-check and analyze-regime only. Add more trigger points later if needed.

## Validation Architecture

### Test Framework
| Property | Value |
|----------|-------|
| Framework | vitest ^3.0.0 |
| Config file | vitest uses package.json scripts (`npx vitest run`) |
| Quick run command | `npx vitest run tests/alerts/` |
| Full suite command | `npx vitest run` |

### Phase Requirements to Test Map
| Req ID | Behavior | Test Type | Automated Command | File Exists? |
|--------|----------|-----------|-------------------|-------------|
| ALERT-01 | Discord webhook fires for circuit breaker, stop-loss <2%, regime change | unit | `npx vitest run tests/alerts/discord.test.ts -t "sends embed"` | No - Wave 0 |
| ALERT-02 | Telegram bot sends message as optional second channel | unit | `npx vitest run tests/alerts/telegram.test.ts -t "sends message"` | No - Wave 0 |
| ALERT-03 | Messages batched to stay within 30 req/min | unit | `npx vitest run tests/alerts/batcher.test.ts -t "batches"` | No - Wave 0 |
| ALERT-04 | Fallback to URGENT-ALERTS.md after 3 retry failures | unit | `npx vitest run tests/alerts/fallback.test.ts -t "writes fallback"` | No - Wave 0 |

### Sampling Rate
- **Per task commit:** `npx vitest run tests/alerts/`
- **Per wave merge:** `npx vitest run`
- **Phase gate:** Full suite green before `/gsd:verify-work`

### Wave 0 Gaps
- [ ] `tests/alerts/discord.test.ts` -- covers ALERT-01 (mock fetch, verify embed structure)
- [ ] `tests/alerts/telegram.test.ts` -- covers ALERT-02 (mock fetch, verify sendMessage payload)
- [ ] `tests/alerts/batcher.test.ts` -- covers ALERT-03 (batching logic, embed count limits)
- [ ] `tests/alerts/fallback.test.ts` -- covers ALERT-04 (retry exhaustion, file write)
- [ ] `tests/alerts/dispatcher.test.ts` -- covers integration of all transports
- [ ] `tests/alerts/formatter.test.ts` -- covers AlertEvent to embed/markdown conversion

## Sources

### Primary (HIGH confidence)
- Discord Execute Webhook API: `POST /webhooks/{id}/{token}` with JSON body containing `content` and/or `embeds` (max 10), 2000 char content limit -- verified via official docs at docs.discord.com
- Discord rate limits: 5 requests per 2 seconds per webhook (~30/min effective) -- verified via official docs and community guides
- Telegram Bot API: `POST https://api.telegram.org/bot{TOKEN}/sendMessage` with `chat_id`, `text`, `parse_mode` -- verified via core.telegram.org/bots/api
- Node.js native fetch: Available since Node 18+, stable -- project already targets ES2022

### Secondary (MEDIUM confidence)
- Discord embed color field accepts integer color values (0xFF0000 for red) -- multiple community sources agree
- Discord webhooks in same guild may share rate limit bucket -- GitHub issue #6753 on discord-api-docs
- Telegram rate limits approximately 30 messages/second to same chat -- community sources, not in official docs

### Tertiary (LOW confidence)
- Telegram MarkdownV2 escape rules may require escaping special characters (`.`, `-`, `!`, etc.) -- needs validation during implementation

## Metadata

**Confidence breakdown:**
- Standard stack: HIGH - zero new dependencies, all native fetch + existing deps
- Architecture: HIGH - simple outbound HTTP POST pattern, well-understood
- Pitfalls: HIGH - rate limits verified with official docs, deduplication is standard practice
- Telegram specifics: MEDIUM - MarkdownV2 escaping needs validation during implementation

**Research date:** 2026-03-17
**Valid until:** 2026-04-17 (stable APIs, Discord/Telegram webhook APIs rarely change)
