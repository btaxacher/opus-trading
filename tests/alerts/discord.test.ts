import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { createDiscordTransport } from '../../src/alerts/transports/discord.js';
import type { AlertEvent } from '../../src/alerts/types.js';
import pino from 'pino';

const logger = pino({ level: 'silent' });

function makeEvent(overrides: Partial<AlertEvent> = {}): AlertEvent {
  return {
    type: 'circuit-breaker',
    severity: 'critical',
    title: 'Drawdown Circuit Breaker',
    description: 'Portfolio drawdown exceeded 10%',
    fields: [{ name: 'Drawdown', value: '12.5%' }],
    timestamp: '2026-03-17T12:00:00Z',
    ...overrides,
  };
}

describe('createDiscordTransport', () => {
  const webhookUrl = 'https://discord.com/api/webhooks/123456/abcdef';
  let fetchMock: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('has name "discord"', () => {
    const transport = createDiscordTransport(webhookUrl, logger);
    expect(transport.name).toBe('discord');
  });

  it('sends POST with embeds payload on success (204)', async () => {
    fetchMock.mockResolvedValueOnce(new Response(null, { status: 204 }));

    const transport = createDiscordTransport(webhookUrl, logger);
    const result = await transport.send([makeEvent()]);

    expect(result.success).toBe(true);
    expect(result.transport).toBe('discord');
    expect(fetchMock).toHaveBeenCalledTimes(1);

    const [url, opts] = fetchMock.mock.calls[0];
    expect(url).toBe(webhookUrl);
    expect(opts.method).toBe('POST');
    expect(opts.headers['Content-Type']).toBe('application/json');

    const body = JSON.parse(opts.body);
    expect(body.username).toBe('Opus Trading');
    expect(body.embeds).toHaveLength(1);
    expect(body.embeds[0].title).toBe('Drawdown Circuit Breaker');
  });

  it('returns success on 200 response', async () => {
    fetchMock.mockResolvedValueOnce(new Response('ok', { status: 200 }));

    const transport = createDiscordTransport(webhookUrl, logger);
    const result = await transport.send([makeEvent()]);

    expect(result.success).toBe(true);
  });

  it('retries 3 times with backoff on network error', async () => {
    vi.useFakeTimers();
    fetchMock
      .mockRejectedValueOnce(new Error('Network error'))
      .mockRejectedValueOnce(new Error('Network error'))
      .mockRejectedValueOnce(new Error('Network error'));

    const transport = createDiscordTransport(webhookUrl, logger);
    const resultPromise = transport.send([makeEvent()]);

    // Advance through retry delays: 1000, 2000, 4000
    await vi.advanceTimersByTimeAsync(1000);
    await vi.advanceTimersByTimeAsync(2000);
    await vi.advanceTimersByTimeAsync(4000);

    const result = await resultPromise;
    expect(result.success).toBe(false);
    expect(result.transport).toBe('discord');
    expect(result.error).toBeDefined();
    expect(fetchMock).toHaveBeenCalledTimes(3);

    vi.useRealTimers();
  });

  it('succeeds on second retry after initial failure', async () => {
    vi.useFakeTimers();
    fetchMock
      .mockRejectedValueOnce(new Error('Network error'))
      .mockResolvedValueOnce(new Response(null, { status: 204 }));

    const transport = createDiscordTransport(webhookUrl, logger);
    const resultPromise = transport.send([makeEvent()]);

    await vi.advanceTimersByTimeAsync(1000);

    const result = await resultPromise;
    expect(result.success).toBe(true);
    expect(fetchMock).toHaveBeenCalledTimes(2);

    vi.useRealTimers();
  });

  it('respects Retry-After header on 429 status', async () => {
    vi.useFakeTimers();
    const rateLimitResponse = new Response('Rate Limited', {
      status: 429,
      headers: { 'Retry-After': '3' },
    });
    fetchMock
      .mockResolvedValueOnce(rateLimitResponse)
      .mockResolvedValueOnce(new Response(null, { status: 204 }));

    const transport = createDiscordTransport(webhookUrl, logger);
    const resultPromise = transport.send([makeEvent()]);

    // Retry-After is 3 seconds
    await vi.advanceTimersByTimeAsync(3000);

    const result = await resultPromise;
    expect(result.success).toBe(true);
    expect(fetchMock).toHaveBeenCalledTimes(2);

    vi.useRealTimers();
  });

  it('returns failure after exhausted retries on server error', async () => {
    vi.useFakeTimers();
    fetchMock
      .mockResolvedValueOnce(new Response('Server Error', { status: 500 }))
      .mockResolvedValueOnce(new Response('Server Error', { status: 500 }))
      .mockResolvedValueOnce(new Response('Server Error', { status: 500 }));

    const transport = createDiscordTransport(webhookUrl, logger);
    const resultPromise = transport.send([makeEvent()]);

    await vi.advanceTimersByTimeAsync(1000);
    await vi.advanceTimersByTimeAsync(2000);
    await vi.advanceTimersByTimeAsync(4000);

    const result = await resultPromise;
    expect(result.success).toBe(false);
    expect(result.error).toBeDefined();

    vi.useRealTimers();
  });

  it('sends multiple batches for 12 events', async () => {
    fetchMock
      .mockResolvedValueOnce(new Response(null, { status: 204 }))
      .mockResolvedValueOnce(new Response(null, { status: 204 }));

    const events = Array.from({ length: 12 }, (_, i) =>
      makeEvent({ title: `Alert ${i}` }),
    );
    const transport = createDiscordTransport(webhookUrl, logger);
    const result = await transport.send(events);

    expect(result.success).toBe(true);
    expect(fetchMock).toHaveBeenCalledTimes(2);

    const batch1Body = JSON.parse(fetchMock.mock.calls[0][1].body);
    const batch2Body = JSON.parse(fetchMock.mock.calls[1][1].body);
    expect(batch1Body.embeds).toHaveLength(10);
    expect(batch2Body.embeds).toHaveLength(2);
  });
});
