import { describe, it, expect } from 'vitest';
import { batchAlerts } from '../../src/alerts/batcher.js';
import type { AlertEvent } from '../../src/alerts/types.js';

function makeEvent(index: number): AlertEvent {
  return {
    type: 'risk-violation',
    severity: 'warning',
    title: `Alert ${index}`,
    description: `Description ${index}`,
    fields: [],
    timestamp: '2026-03-17T12:00:00Z',
  };
}

function makeEvents(count: number): readonly AlertEvent[] {
  return Array.from({ length: count }, (_, i) => makeEvent(i + 1));
}

describe('batchAlerts', () => {
  it('returns empty array for empty input', () => {
    expect(batchAlerts([])).toEqual([]);
  });

  it('puts 5 events in 1 batch', () => {
    const batches = batchAlerts(makeEvents(5));
    expect(batches).toHaveLength(1);
    expect(batches[0]).toHaveLength(5);
  });

  it('puts 10 events in 1 batch (max per batch)', () => {
    const batches = batchAlerts(makeEvents(10));
    expect(batches).toHaveLength(1);
    expect(batches[0]).toHaveLength(10);
  });

  it('splits 12 events into 2 batches (10 + 2)', () => {
    const batches = batchAlerts(makeEvents(12));
    expect(batches).toHaveLength(2);
    expect(batches[0]).toHaveLength(10);
    expect(batches[1]).toHaveLength(2);
  });

  it('splits 25 events into 3 batches (10 + 10 + 5)', () => {
    const batches = batchAlerts(makeEvents(25));
    expect(batches).toHaveLength(3);
    expect(batches[0]).toHaveLength(10);
    expect(batches[1]).toHaveLength(10);
    expect(batches[2]).toHaveLength(5);
  });

  it('respects custom maxPerBatch parameter', () => {
    const batches = batchAlerts(makeEvents(7), 3);
    expect(batches).toHaveLength(3);
    expect(batches[0]).toHaveLength(3);
    expect(batches[1]).toHaveLength(3);
    expect(batches[2]).toHaveLength(1);
  });

  it('preserves event order across batches', () => {
    const events = makeEvents(12);
    const batches = batchAlerts(events);
    const flattened = batches.flat();
    expect(flattened.map((e) => e.title)).toEqual(events.map((e) => e.title));
  });
});
