import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import type {
  AlertEvent,
  AlertTransport,
  TransportResult,
} from '../../src/alerts/types.js';
import {
  createAlertDispatcher,
  dispatchAlerts,
} from '../../src/alerts/dispatcher.js';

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

function mockTransport(
  name: string,
  result: TransportResult,
): AlertTransport {
  return {
    name,
    send: vi.fn().mockResolvedValue(result),
  };
}

function failingTransport(name: string, error: string): AlertTransport {
  return {
    name,
    send: vi.fn().mockResolvedValue({ success: false, transport: name, error }),
  };
}

describe('createAlertDispatcher', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('sends to a single configured transport', async () => {
    const discord = mockTransport('discord', {
      success: true,
      transport: 'discord',
    });
    const fallback = mockTransport('file-fallback', {
      success: true,
      transport: 'file-fallback',
    });

    const dispatcher = createAlertDispatcher({
      transports: [discord],
      fallback,
      deduplicationWindowMs: 30 * 60 * 1000,
    });

    const results = await dispatcher.dispatch([makeEvent()]);
    expect(results).toHaveLength(1);
    expect(results[0].success).toBe(true);
    expect(results[0].transport).toBe('discord');
    expect(discord.send).toHaveBeenCalledTimes(1);
    expect(fallback.send).not.toHaveBeenCalled();
  });

  it('sends to both discord and telegram', async () => {
    const discord = mockTransport('discord', {
      success: true,
      transport: 'discord',
    });
    const telegram = mockTransport('telegram', {
      success: true,
      transport: 'telegram',
    });
    const fallback = mockTransport('file-fallback', {
      success: true,
      transport: 'file-fallback',
    });

    const dispatcher = createAlertDispatcher({
      transports: [discord, telegram],
      fallback,
      deduplicationWindowMs: 30 * 60 * 1000,
    });

    const results = await dispatcher.dispatch([makeEvent()]);
    expect(results).toHaveLength(2);
    expect(results.map((r) => r.transport).sort()).toEqual(['discord', 'telegram']);
    expect(discord.send).toHaveBeenCalledTimes(1);
    expect(telegram.send).toHaveBeenCalledTimes(1);
  });

  it('triggers fallback when all transports fail', async () => {
    const discord = failingTransport('discord', 'HTTP 500');
    const telegram = failingTransport('telegram', 'Connection refused');
    const fallback = mockTransport('file-fallback', {
      success: true,
      transport: 'file-fallback',
    });

    const dispatcher = createAlertDispatcher({
      transports: [discord, telegram],
      fallback,
      deduplicationWindowMs: 30 * 60 * 1000,
    });

    const results = await dispatcher.dispatch([makeEvent()]);
    expect(fallback.send).toHaveBeenCalledTimes(1);
    // Results include transport failures + fallback success
    expect(results.some((r) => r.transport === 'file-fallback' && r.success)).toBe(true);
  });

  it('does not trigger fallback when discord succeeds but telegram fails', async () => {
    const discord = mockTransport('discord', {
      success: true,
      transport: 'discord',
    });
    const telegram = failingTransport('telegram', 'Connection refused');
    const fallback = mockTransport('file-fallback', {
      success: true,
      transport: 'file-fallback',
    });

    const dispatcher = createAlertDispatcher({
      transports: [discord, telegram],
      fallback,
      deduplicationWindowMs: 30 * 60 * 1000,
    });

    const results = await dispatcher.dispatch([makeEvent()]);
    expect(fallback.send).not.toHaveBeenCalled();
    expect(results).toHaveLength(2);
  });

  it('returns empty results for empty events array', async () => {
    const discord = mockTransport('discord', {
      success: true,
      transport: 'discord',
    });
    const fallback = mockTransport('file-fallback', {
      success: true,
      transport: 'file-fallback',
    });

    const dispatcher = createAlertDispatcher({
      transports: [discord],
      fallback,
      deduplicationWindowMs: 30 * 60 * 1000,
    });

    const results = await dispatcher.dispatch([]);
    expect(results).toEqual([]);
    expect(discord.send).not.toHaveBeenCalled();
  });

  it('deduplicates same alert type+title within window', async () => {
    const discord = mockTransport('discord', {
      success: true,
      transport: 'discord',
    });
    const fallback = mockTransport('file-fallback', {
      success: true,
      transport: 'file-fallback',
    });

    const dispatcher = createAlertDispatcher({
      transports: [discord],
      fallback,
      deduplicationWindowMs: 30 * 60 * 1000,
    });

    const event = makeEvent();

    // First dispatch -- should send
    await dispatcher.dispatch([event]);
    expect(discord.send).toHaveBeenCalledTimes(1);

    // Second dispatch within window -- should be suppressed
    await dispatcher.dispatch([event]);
    expect(discord.send).toHaveBeenCalledTimes(1); // still 1

    // Third dispatch with different title -- should send
    await dispatcher.dispatch([makeEvent({ title: 'Different Alert' })]);
    expect(discord.send).toHaveBeenCalledTimes(2);
  });

  it('sends normally after deduplication window expires', async () => {
    const discord = mockTransport('discord', {
      success: true,
      transport: 'discord',
    });
    const fallback = mockTransport('file-fallback', {
      success: true,
      transport: 'file-fallback',
    });

    const dispatcher = createAlertDispatcher({
      transports: [discord],
      fallback,
      deduplicationWindowMs: 30 * 60 * 1000,
    });

    const event = makeEvent();

    // First dispatch
    await dispatcher.dispatch([event]);
    expect(discord.send).toHaveBeenCalledTimes(1);

    // Advance past dedup window
    vi.advanceTimersByTime(31 * 60 * 1000);

    // Should send again
    await dispatcher.dispatch([event]);
    expect(discord.send).toHaveBeenCalledTimes(2);
  });

  it('triggers fallback when no transports are configured', async () => {
    const fallback = mockTransport('file-fallback', {
      success: true,
      transport: 'file-fallback',
    });

    const dispatcher = createAlertDispatcher({
      transports: [],
      fallback,
      deduplicationWindowMs: 30 * 60 * 1000,
    });

    const results = await dispatcher.dispatch([makeEvent()]);
    expect(fallback.send).toHaveBeenCalledTimes(1);
    expect(results).toHaveLength(1);
    expect(results[0].transport).toBe('file-fallback');
  });
});

describe('dispatchAlerts convenience function', () => {
  it('creates dispatcher from config and dispatches', async () => {
    // With no transports enabled, should trigger file fallback
    // We mock writeFileAtomic to prevent actual disk I/O
    vi.mock('write-file-atomic', () => ({
      default: vi.fn().mockResolvedValue(undefined),
    }));
    vi.mock('node:fs', () => ({
      existsSync: vi.fn().mockReturnValue(false),
      readFileSync: vi.fn().mockReturnValue(''),
      mkdirSync: vi.fn(),
    }));

    const { ConfigSchema } = await import('../../src/config/schema.js');
    const config = ConfigSchema.parse({});

    const results = await dispatchAlerts([makeEvent()], config);
    // Should have fallback result since no transports enabled
    expect(results.length).toBeGreaterThanOrEqual(1);
    expect(results.some((r) => r.transport === 'file-fallback')).toBe(true);
  });
});
