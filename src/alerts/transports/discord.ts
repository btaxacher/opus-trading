/**
 * Discord webhook transport with retry and exponential backoff.
 */

import type pino from 'pino';
import type { AlertEvent, AlertTransport, TransportResult } from '../types.js';
import { toDiscordEmbeds } from '../formatter.js';
import { batchAlerts } from '../batcher.js';

const RETRY_DELAYS = [1000, 2000, 4000];
const MAX_ATTEMPTS = 3;

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/**
 * Create a Discord webhook transport.
 * Sends batched embeds with retry logic and rate-limit handling.
 */
export function createDiscordTransport(
  webhookUrl: string,
  logger: pino.Logger,
): AlertTransport {
  const maskedUrl = `...${webhookUrl.slice(-8)}`;

  return {
    name: 'discord',

    async send(events: readonly AlertEvent[]): Promise<TransportResult> {
      const batches = batchAlerts(events);

      logger.info({ batches: batches.length, url: maskedUrl }, 'Sending Discord alerts');

      for (let batchIdx = 0; batchIdx < batches.length; batchIdx++) {
        const batchEmbeds = toDiscordEmbeds(batches[batchIdx]);
        let lastError: string | undefined;

        for (let attempt = 0; attempt < MAX_ATTEMPTS; attempt++) {
          try {
            const response = await fetch(webhookUrl, {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({
                username: 'Opus Trading',
                embeds: batchEmbeds,
              }),
            });

            if (response.status === 200 || response.status === 204) {
              logger.debug({ batch: batchIdx, attempt }, 'Discord batch sent');
              lastError = undefined;
              break;
            }

            if (response.status === 429) {
              const retryAfter = Number(response.headers.get('Retry-After') || '1');
              logger.warn({ retryAfter, batch: batchIdx }, 'Discord rate limited');
              await sleep(retryAfter * 1000);
              continue;
            }

            // Server error -- retry with backoff
            lastError = `HTTP ${response.status}: ${response.statusText}`;
            logger.warn({ status: response.status, attempt }, 'Discord request failed');
            if (attempt < MAX_ATTEMPTS - 1) {
              await sleep(RETRY_DELAYS[attempt]);
            }
          } catch (err: unknown) {
            lastError = err instanceof Error ? err.message : String(err);
            logger.warn({ error: lastError, attempt }, 'Discord network error');
            if (attempt < MAX_ATTEMPTS - 1) {
              await sleep(RETRY_DELAYS[attempt]);
            }
          }
        }

        if (lastError) {
          return { success: false, transport: 'discord', error: lastError };
        }
      }

      return { success: true, transport: 'discord' };
    },
  };
}
