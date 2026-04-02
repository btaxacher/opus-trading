/**
 * Alert formatting -- converts AlertEvents to Discord embeds and Telegram MarkdownV2.
 */

import type { AlertEvent, AlertSeverity, DiscordEmbed } from './types.js';

const SEVERITY_COLORS: Record<AlertSeverity, number> = {
  critical: 0xff0000,
  warning: 0xffa500,
  info: 0x3498db,
};

const SEVERITY_EMOJI: Record<AlertSeverity, string> = {
  critical: '🔴 CRITICAL',
  warning: '🟡 WARNING',
  info: 'ℹ️ INFO',
};

/**
 * Convert AlertEvents to Discord embed objects.
 * Each event becomes one embed with severity-based color.
 */
export function toDiscordEmbeds(events: readonly AlertEvent[]): readonly DiscordEmbed[] {
  return events.map((event) => ({
    title: event.title,
    description: event.description,
    color: SEVERITY_COLORS[event.severity],
    fields: event.fields.map((f) => ({
      name: f.name,
      value: f.value,
      inline: true,
    })),
    timestamp: event.timestamp,
    footer: { text: 'Opus Trading' },
  }));
}

/**
 * Escape MarkdownV2 special characters for Telegram.
 */
function escapeMarkdownV2(text: string): string {
  return text.replace(/([_*[\]()~`>#+\-=|{}.!\\])/g, '\\$1');
}

/**
 * Convert AlertEvents to a single Telegram MarkdownV2 message string.
 */
export function toTelegramMarkdown(events: readonly AlertEvent[]): string {
  return events
    .map((event) => {
      const prefix = SEVERITY_EMOJI[event.severity];
      const title = escapeMarkdownV2(event.title);
      const desc = escapeMarkdownV2(event.description);
      const fields = event.fields
        .map((f) => `  ${escapeMarkdownV2(f.name)}: ${escapeMarkdownV2(f.value)}`)
        .join('\n');
      return `${prefix}\n*${title}*\n${desc}\n${fields}`;
    })
    .join('\n\n');
}
