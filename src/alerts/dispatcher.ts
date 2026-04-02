/**
 * Alert dispatcher -- orchestrates transport routing, deduplication, and fallback.
 */

import type {
  AlertEvent,
  AlertTransport,
  TransportResult,
} from './types.js';
import type { Config } from '../config/schema.js';
import { createDiscordTransport } from './transports/discord.js';
import { createTelegramTransport } from './transports/telegram.js';
import { createFileFallbackTransport } from './transports/file-fallback.js';
import { createLogger } from '../utils/logger.js';

interface DispatcherOptions {
  readonly transports: readonly AlertTransport[];
  readonly fallback: AlertTransport;
  readonly deduplicationWindowMs: number;
}

interface AlertDispatcher {
  dispatch(events: readonly AlertEvent[]): Promise<readonly TransportResult[]>;
}

/**
 * Create an alert dispatcher with dependency-injected transports.
 * Used directly in tests and via the factory function in production.
 */
export function createAlertDispatcher(options: DispatcherOptions): AlertDispatcher {
  const { transports, fallback, deduplicationWindowMs } = options;
  const deduplicationMap = new Map<string, number>();

  function deduplicate(events: readonly AlertEvent[]): readonly AlertEvent[] {
    const now = Date.now();
    const filtered: AlertEvent[] = [];

    for (const event of events) {
      const key = `${event.type}:${event.title}`;
      const lastSent = deduplicationMap.get(key);

      if (lastSent !== undefined && now - lastSent < deduplicationWindowMs) {
        continue; // Suppress duplicate
      }

      deduplicationMap.set(key, now);
      filtered.push(event);
    }

    return filtered;
  }

  return {
    async dispatch(events: readonly AlertEvent[]): Promise<readonly TransportResult[]> {
      if (events.length === 0) {
        return [];
      }

      const deduplicated = deduplicate(events);
      if (deduplicated.length === 0) {
        return [];
      }

      // Send to all enabled transports in parallel
      const results: TransportResult[] = [];

      if (transports.length === 0) {
        // No transports configured -- use fallback directly
        const fallbackResult = await fallback.send(deduplicated);
        return [fallbackResult];
      }

      const settled = await Promise.allSettled(
        transports.map((t) => t.send(deduplicated)),
      );

      for (const result of settled) {
        if (result.status === 'fulfilled') {
          results.push(result.value);
        } else {
          results.push({
            success: false,
            transport: 'unknown',
            error: result.reason instanceof Error ? result.reason.message : String(result.reason),
          });
        }
      }

      // Trigger fallback if ALL webhook transports failed
      const allFailed = results.every((r) => !r.success);
      if (allFailed) {
        const fallbackResult = await fallback.send(deduplicated);
        results.push(fallbackResult);
      }

      return results;
    },
  };
}

/**
 * Create a dispatcher from Config, constructing the correct transports
 * based on alerting configuration.
 */
function createDispatcherFromConfig(config: Config): AlertDispatcher {
  const logger = createLogger('alerts');
  const transports: AlertTransport[] = [];
  const alerting = config.alerting;

  if (alerting.discord.enabled && alerting.discord.webhookUrl) {
    transports.push(createDiscordTransport(alerting.discord.webhookUrl, logger));
  }

  if (alerting.telegram.enabled && alerting.telegram.botToken && alerting.telegram.chatId) {
    transports.push(
      createTelegramTransport(alerting.telegram.botToken, alerting.telegram.chatId, logger),
    );
  }

  const fallback = createFileFallbackTransport(alerting.fallbackPath);

  return createAlertDispatcher({
    transports,
    fallback,
    deduplicationWindowMs: alerting.deduplicationWindowMs,
  });
}

/**
 * Convenience function: create a one-shot dispatcher from config and dispatch events.
 * Used by CLI integration (Plan 02).
 */
export async function dispatchAlerts(
  events: readonly AlertEvent[],
  config: Config,
): Promise<readonly TransportResult[]> {
  const dispatcher = createDispatcherFromConfig(config);
  return dispatcher.dispatch(events);
}
