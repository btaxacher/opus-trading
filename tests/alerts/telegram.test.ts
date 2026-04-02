import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { createTelegramTransport } from '../../src/alerts/transports/telegram.js';
import type { AlertEvent } from '../../src/alerts/types.js';
import pino from 'pino';

const logger = pino({ level: 'silent' });

function makeEvent(overrides: Partial<AlertEvent> = {}): AlertEvent {
  return {
    type: 'regime-change',
    severity: 'warning',
    title: 'Regime Change',
    description: 'Market regime changed to RISK_OFF',
    fields: [{ name: 'New Regime', value: 'RISK_OFF' }],
    timestamp: '2026-03-17T12:00:00Z',
    ...overrides,
  };
}

describe('createTelegramTransport', () => {
  const botToken = 'bot123:abc';
  const chatId = '-100123456';
  let fetchMock: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('has name "telegram"', () => {
    const transport = createTelegramTransport(botToken, chatId, logger);
    expect(transport.name).toBe('telegram');
  });

  it('sends POST to Telegram API with MarkdownV2 parse_mode', async () => {
    fetchMock.mockResolvedValueOnce(
      new Response(JSON.stringify({ ok: true }), { status: 200 }),
    );

    const transport = createTelegramTransport(botToken, chatId, logger);
    const result = await transport.send([makeEvent()]);

    expect(result.success).toBe(true);
    expect(result.transport).toBe('telegram');
    expect(fetchMock).toHaveBeenCalledTimes(1);

    const [url, opts] = fetchMock.mock.calls[0];
    expect(url).toBe(`https://api.telegram.org/bot${botToken}/sendMessage`);
    expect(opts.method).toBe('POST');

    const body = JSON.parse(opts.body);
    expect(body.chat_id).toBe(chatId);
    expect(body.parse_mode).toBe('MarkdownV2');
    expect(body.text).toContain('Regime Change');
  });

  it('returns failure with error description from Telegram API', async () => {
    fetchMock.mockResolvedValueOnce(
      new Response(
        JSON.stringify({ ok: false, description: 'Bad Request: chat not found' }),
        { status: 400 },
      ),
    );

    const transport = createTelegramTransport(botToken, chatId, logger);
    const result = await transport.send([makeEvent()]);

    expect(result.success).toBe(false);
    expect(result.transport).toBe('telegram');
    expect(result.error).toBe('Bad Request: chat not found');
  });

  it('returns failure on network error (no retry)', async () => {
    fetchMock.mockRejectedValueOnce(new Error('Connection refused'));

    const transport = createTelegramTransport(botToken, chatId, logger);
    const result = await transport.send([makeEvent()]);

    expect(result.success).toBe(false);
    expect(result.error).toContain('Connection refused');
    // No retry -- single attempt
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
});
