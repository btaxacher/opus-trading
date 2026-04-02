/**
 * Telegram bot transport -- optional secondary notification channel.
 * Single attempt (no retry) since Telegram is supplementary to Discord.
 */

import type pino from 'pino';
import type { AlertEvent, AlertTransport, TransportResult } from '../types.js';
import { toTelegramMarkdown } from '../formatter.js';

const TELEGRAM_API_BASE = 'https://api.telegram.org/bot';

/**
 * Create a Telegram bot transport.
 * Sends MarkdownV2 formatted messages via sendMessage API.
 */
export function createTelegramTransport(
  botToken: string,
  chatId: string,
  logger: pino.Logger,
): AlertTransport {
  return {
    name: 'telegram',

    async send(events: readonly AlertEvent[]): Promise<TransportResult> {
      const text = toTelegramMarkdown(events);
      const url = `${TELEGRAM_API_BASE}${botToken}/sendMessage`;

      try {
        const response = await fetch(url, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            chat_id: chatId,
            text,
            parse_mode: 'MarkdownV2',
          }),
        });

        const data = (await response.json()) as { ok: boolean; description?: string };

        if (data.ok) {
          logger.info('Telegram alert sent');
          return { success: true, transport: 'telegram' };
        }

        const error = data.description || `HTTP ${response.status}`;
        logger.warn({ error }, 'Telegram send failed');
        return { success: false, transport: 'telegram', error };
      } catch (err: unknown) {
        const error = err instanceof Error ? err.message : String(err);
        logger.warn({ error }, 'Telegram network error');
        return { success: false, transport: 'telegram', error };
      }
    },
  };
}
