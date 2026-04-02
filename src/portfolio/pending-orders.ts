import { z } from 'zod';
import { readFile } from 'node:fs/promises';
import writeFileAtomic from 'write-file-atomic';
import type { Scorecard } from '../decision/types.js';

// ── Constants ──────────────────────────────────────────────────────

export const DEFAULT_EXPIRY_DAYS = 5;

// ── Schema ─────────────────────────────────────────────────────────

export const PendingOrderSchema = z.object({
  id: z.string().uuid(),
  ticker: z.string(),
  side: z.enum(['BUY', 'SELL']),
  shares: z.number().positive().int(),
  targetPrice: z.number().positive(),
  stopLoss: z.number().positive(),
  target: z.number().positive(),
  createdAt: z.string().datetime(),
  expiresAt: z.string().datetime(),
  status: z.enum(['pending', 'executed', 'expired', 'cancelled']),
  compositeScore: z.number(),
});

export type PendingOrder = z.infer<typeof PendingOrderSchema>;

export const PendingOrdersFileSchema = z.array(PendingOrderSchema);

// ── Pure State Transforms ──────────────────────────────────────────

/**
 * Create a pending order from a scorecard.
 *
 * Uses crypto.randomUUID() for id. Sets expiresAt to createdAt + expiryDays.
 * Copies ticker, recommendedShares, entry/stop/target from scorecard.
 */
export function createPendingOrder(
  scorecard: Scorecard,
  expiryDays: number = DEFAULT_EXPIRY_DAYS,
): PendingOrder {
  const now = new Date();
  const expiresAt = new Date(now.getTime() + expiryDays * 24 * 60 * 60 * 1000);

  return {
    id: crypto.randomUUID(),
    ticker: scorecard.ticker,
    side: 'BUY',
    shares: scorecard.recommendedShares,
    targetPrice: scorecard.entryPrice,
    stopLoss: scorecard.stopLoss,
    target: scorecard.targetPrice,
    createdAt: now.toISOString(),
    expiresAt: expiresAt.toISOString(),
    status: 'pending',
    compositeScore: scorecard.compositeScore.total,
  };
}

/**
 * Mark orders past their expiresAt as 'expired'.
 *
 * Only transitions 'pending' orders. Already executed/cancelled orders
 * are left untouched (audit trail preserved).
 */
export function cleanExpiredOrders(
  orders: readonly PendingOrder[],
  now: Date = new Date(),
): readonly PendingOrder[] {
  return orders.map((order) => {
    if (order.status !== 'pending') {
      return order;
    }

    const expiresAt = new Date(order.expiresAt);
    if (now >= expiresAt) {
      return { ...order, status: 'expired' as const };
    }

    return order;
  });
}

/**
 * Mark a specific order as 'executed'.
 *
 * @throws Error if order not found or not in 'pending' status
 */
export function markOrderExecuted(
  orders: readonly PendingOrder[],
  orderId: string,
): readonly PendingOrder[] {
  const index = orders.findIndex((o) => o.id === orderId);

  if (index < 0) {
    throw new Error(`Order not found: ${orderId}`);
  }

  if (orders[index].status !== 'pending') {
    throw new Error(
      `Order ${orderId} is not pending (status: ${orders[index].status})`,
    );
  }

  return orders.map((o, i) =>
    i === index ? { ...o, status: 'executed' as const } : o,
  );
}

/**
 * Mark a specific order as 'cancelled'.
 *
 * @throws Error if order not found
 */
export function cancelOrder(
  orders: readonly PendingOrder[],
  orderId: string,
): readonly PendingOrder[] {
  const index = orders.findIndex((o) => o.id === orderId);

  if (index < 0) {
    throw new Error(`Order not found: ${orderId}`);
  }

  return orders.map((o, i) =>
    i === index ? { ...o, status: 'cancelled' as const } : o,
  );
}

// ── File I/O (thin wrappers) ───────────────────────────────────────

/**
 * Read pending orders from JSON file.
 * Returns empty array if file does not exist.
 */
export async function readPendingOrders(
  path: string,
): Promise<readonly PendingOrder[]> {
  try {
    const raw = await readFile(path, 'utf-8');
    const parsed: unknown = JSON.parse(raw);
    return PendingOrdersFileSchema.parse(parsed);
  } catch (error: unknown) {
    if (
      error instanceof Error &&
      'code' in error &&
      (error as NodeJS.ErrnoException).code === 'ENOENT'
    ) {
      return [];
    }
    throw error;
  }
}

/**
 * Write pending orders to JSON file atomically.
 */
export async function writePendingOrders(
  path: string,
  orders: readonly PendingOrder[],
): Promise<void> {
  PendingOrdersFileSchema.parse(orders);
  const content = JSON.stringify(orders, null, 2);
  await writeFileAtomic(path, content);
}
