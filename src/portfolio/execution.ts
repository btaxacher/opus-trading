import { z } from 'zod';
import type { PortfolioState, Position } from './types.js';

// ── Trade Record Schema ────────────────────────────────────────────

export const TradeRecordSchema = z.object({
  id: z.string().uuid(),
  ticker: z.string().min(1),
  side: z.enum(['BUY', 'SELL']),
  shares: z.number().positive().int(),
  price: z.number().positive(),
  sector: z.string(),
  timestamp: z.string().datetime(),
  recommendedPrice: z.number().positive().optional(),
  slippage: z.number().optional(),
});

export type TradeRecord = z.infer<typeof TradeRecordSchema>;

// ── Buy Trade ──────────────────────────────────────────────────────

/**
 * Apply a BUY trade to portfolio state immutably.
 *
 * Adds a new position or increases an existing one with weighted
 * average cost recalculation. Deducts cash by shares * price.
 *
 * @throws Error if insufficient cash for the trade
 */
export function applyBuyTrade(
  state: Readonly<PortfolioState>,
  trade: TradeRecord,
): PortfolioState {
  const cost = trade.shares * trade.price;

  if (cost > state.cash) {
    throw new Error(
      `Insufficient cash: need ${cost}, have ${state.cash}`,
    );
  }

  const existingIndex = state.positions.findIndex(
    (p) => p.ticker === trade.ticker,
  );

  let updatedPositions: Position[];

  if (existingIndex >= 0) {
    // Increase existing position with weighted average cost
    const existing = state.positions[existingIndex];
    const totalShares = existing.shares + trade.shares;
    const weightedAvgCost =
      (existing.shares * existing.avgCost + trade.shares * trade.price) /
      totalShares;

    updatedPositions = state.positions.map((p, i) =>
      i === existingIndex
        ? {
            ...p,
            shares: totalShares,
            avgCost: weightedAvgCost,
          }
        : p,
    );
  } else {
    // New position
    const newPosition: Position = {
      ticker: trade.ticker,
      shares: trade.shares,
      avgCost: trade.price,
      sector: trade.sector,
      entryDate: trade.timestamp,
    };
    updatedPositions = [...state.positions, newPosition];
  }

  return {
    cash: state.cash - cost,
    positions: updatedPositions,
    lastUpdated: trade.timestamp,
  };
}

// ── Sell Trade ─────────────────────────────────────────────────────

/**
 * Apply a SELL trade to portfolio state immutably.
 *
 * Reduces an existing position or removes it entirely when all
 * shares are sold. Adds cash by shares * price.
 *
 * @throws Error if ticker not found or selling more shares than held
 */
export function applySellTrade(
  state: Readonly<PortfolioState>,
  trade: TradeRecord,
): PortfolioState {
  const existingIndex = state.positions.findIndex(
    (p) => p.ticker === trade.ticker,
  );

  if (existingIndex < 0) {
    throw new Error(
      `Position not found: ${trade.ticker} is not in portfolio`,
    );
  }

  const existing = state.positions[existingIndex];

  if (trade.shares > existing.shares) {
    throw new Error(
      `Insufficient shares: trying to sell ${trade.shares} but only hold ${existing.shares} of ${trade.ticker}`,
    );
  }

  const proceeds = trade.shares * trade.price;
  const remainingShares = existing.shares - trade.shares;

  let updatedPositions: Position[];

  if (remainingShares === 0) {
    // Remove position entirely
    updatedPositions = state.positions.filter((_, i) => i !== existingIndex);
  } else {
    // Reduce position (avgCost stays the same)
    updatedPositions = state.positions.map((p, i) =>
      i === existingIndex
        ? { ...p, shares: remainingShares }
        : p,
    );
  }

  return {
    cash: state.cash + proceeds,
    positions: updatedPositions,
    lastUpdated: trade.timestamp,
  };
}

// ── Trade Dispatcher ───────────────────────────────────────────────

/**
 * Dispatch trade to the appropriate handler based on side.
 */
export function applyTrade(
  state: Readonly<PortfolioState>,
  trade: TradeRecord,
): PortfolioState {
  return trade.side === 'BUY'
    ? applyBuyTrade(state, trade)
    : applySellTrade(state, trade);
}

// ── Slippage Detection ─────────────────────────────────────────────

/**
 * Compute execution slippage vs. recommended price.
 *
 * For BUY: executionPrice - recommendedPrice (positive = paid more)
 * For SELL: recommendedPrice - executionPrice (positive = got less)
 *
 * Returns undefined if no recommended price available.
 */
export function computeSlippage(
  side: 'BUY' | 'SELL',
  executionPrice: number,
  recommendedPrice?: number,
): number | undefined {
  if (recommendedPrice === undefined) {
    return undefined;
  }

  return side === 'BUY'
    ? executionPrice - recommendedPrice
    : recommendedPrice - executionPrice;
}
