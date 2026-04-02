import { describe, it, expect } from 'vitest';
import { toDiscordEmbeds, toTelegramMarkdown } from '../../src/alerts/formatter.js';
import type { AlertEvent } from '../../src/alerts/types.js';

function makeEvent(overrides: Partial<AlertEvent> = {}): AlertEvent {
  return {
    type: 'circuit-breaker',
    severity: 'critical',
    title: 'Drawdown Circuit Breaker',
    description: 'Portfolio drawdown exceeded 10%',
    fields: [
      { name: 'Current Drawdown', value: '12.5%' },
      { name: 'Limit', value: '10%' },
    ],
    timestamp: '2026-03-17T12:00:00Z',
    ...overrides,
  };
}

describe('toDiscordEmbeds', () => {
  it('maps critical severity to red color (0xFF0000)', () => {
    const embeds = toDiscordEmbeds([makeEvent({ severity: 'critical' })]);
    expect(embeds).toHaveLength(1);
    expect(embeds[0].color).toBe(0xff0000);
  });

  it('maps warning severity to orange color (0xFFA500)', () => {
    const embeds = toDiscordEmbeds([makeEvent({ severity: 'warning' })]);
    expect(embeds[0].color).toBe(0xffa500);
  });

  it('maps info severity to blue color (0x3498DB)', () => {
    const embeds = toDiscordEmbeds([makeEvent({ severity: 'info' })]);
    expect(embeds[0].color).toBe(0x3498db);
  });

  it('includes title, description, fields, timestamp, and footer', () => {
    const event = makeEvent();
    const embeds = toDiscordEmbeds([event]);
    expect(embeds[0].title).toBe(event.title);
    expect(embeds[0].description).toBe(event.description);
    expect(embeds[0].fields).toEqual([
      { name: 'Current Drawdown', value: '12.5%', inline: true },
      { name: 'Limit', value: '10%', inline: true },
    ]);
    expect(embeds[0].timestamp).toBe(event.timestamp);
    expect(embeds[0].footer).toEqual({ text: 'Opus Trading' });
  });

  it('converts 3 events to 3 embeds', () => {
    const events = [
      makeEvent({ title: 'A' }),
      makeEvent({ title: 'B' }),
      makeEvent({ title: 'C' }),
    ];
    const embeds = toDiscordEmbeds(events);
    expect(embeds).toHaveLength(3);
    expect(embeds.map((e) => e.title)).toEqual(['A', 'B', 'C']);
  });

  it('returns empty array for empty input', () => {
    expect(toDiscordEmbeds([])).toEqual([]);
  });
});

describe('toTelegramMarkdown', () => {
  it('includes severity emoji prefix for critical', () => {
    const md = toTelegramMarkdown([makeEvent({ severity: 'critical' })]);
    expect(md).toContain('CRITICAL');
  });

  it('includes severity emoji prefix for warning', () => {
    const md = toTelegramMarkdown([makeEvent({ severity: 'warning' })]);
    expect(md).toContain('WARNING');
  });

  it('escapes MarkdownV2 special characters', () => {
    const event = makeEvent({
      title: 'Test-Alert (v1.0)',
      description: 'Value is 12.5% > limit!',
    });
    const md = toTelegramMarkdown([event]);
    // MarkdownV2 special chars: . - ! ( ) > must be escaped with backslash
    expect(md).toContain('Test\\-Alert \\(v1\\.0\\)');
    expect(md).toContain('12\\.5% \\> limit\\!');
  });

  it('formats fields as name: value lines', () => {
    const md = toTelegramMarkdown([makeEvent()]);
    expect(md).toContain('Current Drawdown');
    expect(md).toContain('12\\.5%');
  });

  it('handles multiple events', () => {
    const events = [
      makeEvent({ title: 'Alert One' }),
      makeEvent({ title: 'Alert Two' }),
    ];
    const md = toTelegramMarkdown(events);
    expect(md).toContain('Alert One');
    expect(md).toContain('Alert Two');
  });
});
