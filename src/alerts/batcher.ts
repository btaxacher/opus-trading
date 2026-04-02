/**
 * Alert batching -- splits events into chunks respecting Discord's max 10 embeds per message.
 */

import type { AlertEvent } from './types.js';

const DEFAULT_MAX_PER_BATCH = 10;

/**
 * Split alert events into batches of at most maxPerBatch.
 * Returns empty array for empty input.
 */
export function batchAlerts(
  events: readonly AlertEvent[],
  maxPerBatch: number = DEFAULT_MAX_PER_BATCH,
): readonly (readonly AlertEvent[])[] {
  if (events.length === 0) {
    return [];
  }

  const batches: (readonly AlertEvent[])[] = [];
  for (let i = 0; i < events.length; i += maxPerBatch) {
    batches.push(events.slice(i, i + maxPerBatch));
  }
  return batches;
}
