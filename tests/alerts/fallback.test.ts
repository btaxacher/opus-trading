import { describe, it, expect, vi, beforeEach } from 'vitest';
import { createFileFallbackTransport } from '../../src/alerts/transports/file-fallback.js';
import type { AlertEvent } from '../../src/alerts/types.js';

// Mock write-file-atomic and fs
vi.mock('write-file-atomic', () => ({
  default: vi.fn().mockResolvedValue(undefined),
}));

vi.mock('node:fs', () => ({
  existsSync: vi.fn().mockReturnValue(false),
  readFileSync: vi.fn().mockReturnValue(''),
  mkdirSync: vi.fn(),
}));

import writeFileAtomic from 'write-file-atomic';
import { existsSync, readFileSync } from 'node:fs';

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

describe('createFileFallbackTransport', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('has name "file-fallback"', () => {
    const transport = createFileFallbackTransport('state/URGENT-ALERTS.md');
    expect(transport.name).toBe('file-fallback');
  });

  it('always returns success', async () => {
    const transport = createFileFallbackTransport('state/URGENT-ALERTS.md');
    const result = await transport.send([makeEvent()]);

    expect(result.success).toBe(true);
    expect(result.transport).toBe('file-fallback');
  });

  it('creates file with header when it does not exist', async () => {
    vi.mocked(existsSync).mockReturnValue(false);

    const transport = createFileFallbackTransport('state/URGENT-ALERTS.md');
    await transport.send([makeEvent()]);

    expect(writeFileAtomic).toHaveBeenCalledTimes(1);
    const written = vi.mocked(writeFileAtomic).mock.calls[0][1] as string;
    expect(written).toContain('# URGENT ALERTS');
    expect(written).toContain('Drawdown Circuit Breaker');
  });

  it('prepends new alerts before existing content', async () => {
    vi.mocked(existsSync).mockReturnValue(true);
    vi.mocked(readFileSync).mockReturnValue(
      '# URGENT ALERTS\n\n## [CRITICAL] Old Alert\nOld description\n',
    );

    const transport = createFileFallbackTransport('state/URGENT-ALERTS.md');
    await transport.send([makeEvent({ title: 'New Alert' })]);

    const written = vi.mocked(writeFileAtomic).mock.calls[0][1] as string;
    // New alert should appear before old alert
    const newIndex = written.indexOf('New Alert');
    const oldIndex = written.indexOf('Old Alert');
    expect(newIndex).toBeLessThan(oldIndex);
  });

  it('includes severity, title, timestamp, and fields in written content', async () => {
    const transport = createFileFallbackTransport('state/URGENT-ALERTS.md');
    await transport.send([makeEvent()]);

    const written = vi.mocked(writeFileAtomic).mock.calls[0][1] as string;
    expect(written).toContain('CRITICAL');
    expect(written).toContain('Drawdown Circuit Breaker');
    expect(written).toContain('2026-03-17T12:00:00Z');
    expect(written).toContain('Drawdown');
    expect(written).toContain('12.5%');
  });

  it('handles multiple events in one write', async () => {
    const transport = createFileFallbackTransport('state/URGENT-ALERTS.md');
    await transport.send([
      makeEvent({ title: 'Alert A' }),
      makeEvent({ title: 'Alert B' }),
    ]);

    expect(writeFileAtomic).toHaveBeenCalledTimes(1);
    const written = vi.mocked(writeFileAtomic).mock.calls[0][1] as string;
    expect(written).toContain('Alert A');
    expect(written).toContain('Alert B');
  });
});
