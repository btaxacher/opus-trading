import { describe, it, expect, vi } from 'vitest';
import type { PortfolioState } from '../../src/portfolio/types.js';
import {
  TradeRecordSchema,
  type TradeRecord,
  applyBuyTrade,
  applySellTrade,
  applyTrade,
  computeSlippage,
} from '../../src/portfolio/execution.js';
import {
  PendingOrderSchema,
  type PendingOrder,
  createPendingOrder,
  cleanExpiredOrders,
  markOrderExecuted,
  cancelOrder,
  DEFAULT_EXPIRY_DAYS,
} from '../../src/portfolio/pending-orders.js';
import type { Scorecard } from '../../src/decision/types.js';

// ── Helpers ────────────────────────────────────────────────────────

function makeState(overrides: Partial<PortfolioState> = {}): PortfolioState {
  return {
    cash: 10_000,
    positions: [],
    lastUpdated: '2026-01-01T00:00:00Z',
    ...overrides,
  };
}

function makeTrade(overrides: Partial<TradeRecord> = {}): TradeRecord {
  return {
    id: '00000000-0000-0000-0000-000000000001',
    ticker: 'AAPL',
    side: 'BUY',
    shares: 10,
    price: 150,
    sector: 'Technology',
    timestamp: '2026-03-15T10:00:00Z',
    ...overrides,
  };
}

// ── TradeRecordSchema ──────────────────────────────────────────────

describe('TradeRecordSchema', () => {
  it('validates a complete trade record', () => {
    const valid = {
      id: '550e8400-e29b-41d4-a716-446655440000',
      ticker: 'AAPL',
      side: 'BUY',
      shares: 10,
      price: 150.5,
      sector: 'Technology',
      timestamp: '2026-03-15T10:00:00Z',
    };
    expect(() => TradeRecordSchema.parse(valid)).not.toThrow();
  });

  it('validates with optional recommendedPrice and slippage', () => {
    const valid = {
      id: '550e8400-e29b-41d4-a716-446655440000',
      ticker: 'MSFT',
      side: 'SELL',
      shares: 5,
      price: 400,
      sector: 'Technology',
      timestamp: '2026-03-15T10:00:00Z',
      recommendedPrice: 405,
      slippage: -5,
    };
    expect(() => TradeRecordSchema.parse(valid)).not.toThrow();
  });

  it('rejects negative shares', () => {
    const invalid = {
      id: '550e8400-e29b-41d4-a716-446655440000',
      ticker: 'AAPL',
      side: 'BUY',
      shares: -5,
      price: 150,
      sector: 'Technology',
      timestamp: '2026-03-15T10:00:00Z',
    };
    expect(() => TradeRecordSchema.parse(invalid)).toThrow();
  });

  it('rejects empty ticker', () => {
    const invalid = {
      id: '550e8400-e29b-41d4-a716-446655440000',
      ticker: '',
      side: 'BUY',
      shares: 10,
      price: 150,
      sector: 'Technology',
      timestamp: '2026-03-15T10:00:00Z',
    };
    expect(() => TradeRecordSchema.parse(invalid)).toThrow();
  });
});

// ── applyBuyTrade ──────────────────────────────────────────────────

describe('applyBuyTrade', () => {
  it('adds new position and deducts cash', () => {
    const state = makeState({ cash: 10_000 });
    const trade = makeTrade({ side: 'BUY', shares: 10, price: 150 });

    const result = applyBuyTrade(state, trade);

    expect(result.cash).toBe(8_500);
    expect(result.positions).toHaveLength(1);
    expect(result.positions[0].ticker).toBe('AAPL');
    expect(result.positions[0].shares).toBe(10);
    expect(result.positions[0].avgCost).toBe(150);
    expect(result.positions[0].sector).toBe('Technology');
    expect(result.lastUpdated).toBe(trade.timestamp);
  });

  it('increases existing position with weighted average cost', () => {
    const state = makeState({
      cash: 10_000,
      positions: [
        { ticker: 'AAPL', shares: 10, avgCost: 140, sector: 'Technology', entryDate: '2026-01-01T00:00:00Z' },
      ],
    });
    const trade = makeTrade({ side: 'BUY', shares: 5, price: 160 });

    const result = applyBuyTrade(state, trade);

    expect(result.cash).toBe(10_000 - 5 * 160);
    expect(result.positions).toHaveLength(1);
    expect(result.positions[0].shares).toBe(15);
    // Weighted average: (10*140 + 5*160) / 15 = 2200/15 = 146.67
    expect(result.positions[0].avgCost).toBeCloseTo(146.67, 2);
  });

  it('throws if insufficient cash', () => {
    const state = makeState({ cash: 100 });
    const trade = makeTrade({ side: 'BUY', shares: 10, price: 150 });

    expect(() => applyBuyTrade(state, trade)).toThrow(/insufficient cash/i);
  });

  it('does not mutate input state', () => {
    const state = Object.freeze(makeState({ cash: 10_000 }));
    const trade = makeTrade({ side: 'BUY', shares: 10, price: 150 });

    const result = applyBuyTrade(state, trade);

    expect(result).not.toBe(state);
    expect(result.positions).not.toBe(state.positions);
  });
});

// ── applySellTrade ─────────────────────────────────────────────────

describe('applySellTrade', () => {
  it('reduces position and adds cash', () => {
    const state = makeState({
      cash: 5_000,
      positions: [
        { ticker: 'AAPL', shares: 10, avgCost: 140, sector: 'Technology', entryDate: '2026-01-01T00:00:00Z' },
      ],
    });
    const trade = makeTrade({ side: 'SELL', shares: 5, price: 160 });

    const result = applySellTrade(state, trade);

    expect(result.cash).toBe(5_000 + 5 * 160);
    expect(result.positions).toHaveLength(1);
    expect(result.positions[0].shares).toBe(5);
    expect(result.positions[0].avgCost).toBe(140); // avgCost unchanged on sell
  });

  it('removes position entirely when all shares sold', () => {
    const state = makeState({
      cash: 5_000,
      positions: [
        { ticker: 'AAPL', shares: 10, avgCost: 140, sector: 'Technology', entryDate: '2026-01-01T00:00:00Z' },
      ],
    });
    const trade = makeTrade({ side: 'SELL', shares: 10, price: 160 });

    const result = applySellTrade(state, trade);

    expect(result.cash).toBe(5_000 + 10 * 160);
    expect(result.positions).toHaveLength(0);
  });

  it('throws if selling more shares than held', () => {
    const state = makeState({
      positions: [
        { ticker: 'AAPL', shares: 5, avgCost: 140, sector: 'Technology', entryDate: '2026-01-01T00:00:00Z' },
      ],
    });
    const trade = makeTrade({ side: 'SELL', shares: 10, price: 160 });

    expect(() => applySellTrade(state, trade)).toThrow(/insufficient shares|more.*than.*held/i);
  });

  it('throws if ticker not in portfolio', () => {
    const state = makeState({ positions: [] });
    const trade = makeTrade({ side: 'SELL', ticker: 'AAPL', shares: 5, price: 160 });

    expect(() => applySellTrade(state, trade)).toThrow();
  });
});

// ── applyTrade dispatcher ──────────────────────────────────────────

describe('applyTrade', () => {
  it('dispatches BUY to applyBuyTrade', () => {
    const state = makeState({ cash: 10_000 });
    const trade = makeTrade({ side: 'BUY', shares: 5, price: 100 });

    const result = applyTrade(state, trade);

    expect(result.cash).toBe(9_500);
    expect(result.positions).toHaveLength(1);
  });

  it('dispatches SELL to applySellTrade', () => {
    const state = makeState({
      cash: 5_000,
      positions: [
        { ticker: 'AAPL', shares: 10, avgCost: 100, sector: 'Technology', entryDate: '2026-01-01T00:00:00Z' },
      ],
    });
    const trade = makeTrade({ side: 'SELL', shares: 5, price: 110 });

    const result = applyTrade(state, trade);

    expect(result.cash).toBe(5_550);
  });
});

// ── computeSlippage ────────────────────────────────────────────────

describe('computeSlippage', () => {
  it('BUY: positive slippage means paid more', () => {
    expect(computeSlippage('BUY', 151, 150)).toBe(1);
  });

  it('BUY: negative slippage means paid less', () => {
    expect(computeSlippage('BUY', 149, 150)).toBe(-1);
  });

  it('SELL: positive slippage means got less', () => {
    // SELL: recommendedPrice - executionPrice
    expect(computeSlippage('SELL', 149, 150)).toBe(1);
  });

  it('SELL: negative slippage means got more', () => {
    expect(computeSlippage('SELL', 151, 150)).toBe(-1);
  });

  it('returns undefined when no recommendedPrice', () => {
    expect(computeSlippage('BUY', 150)).toBeUndefined();
    expect(computeSlippage('SELL', 150, undefined)).toBeUndefined();
  });
});

// ── Pending Order Helpers ──────────────────────────────────────────

function makeScorecard(overrides: Partial<Scorecard> = {}): Scorecard {
  return {
    ticker: 'AAPL',
    sector: 'Technology',
    compositeScore: {
      total: 75,
      components: { technical: 80, fundamental: 70, sentiment: 60, regime: 90 },
      weights: { fundamental: 0.30, technical: 0.35, sentiment: 0.10, regime: 0.25 },
      decision: 'go',
    },
    technical: {} as Scorecard['technical'],
    fundamental: null,
    sentiment: null,
    regimeScore: 90,
    entryPrice: 150,
    stopLoss: 140,
    targetPrice: 175,
    riskRewardRatio: 2.5,
    recommendedShares: 10,
    positionValue: 1500,
    riskAmount: 100,
    entryVetoed: false,
    redFlags: [],
    nextEarningsDate: null,
    ...overrides,
  };
}

function makePendingOrder(overrides: Partial<PendingOrder> = {}): PendingOrder {
  return {
    id: '00000000-0000-0000-0000-000000000001',
    ticker: 'AAPL',
    side: 'BUY',
    shares: 10,
    targetPrice: 175,
    stopLoss: 140,
    target: 175,
    createdAt: '2026-03-10T10:00:00Z',
    expiresAt: '2026-03-17T10:00:00Z',
    status: 'pending',
    compositeScore: 75,
    ...overrides,
  };
}

// ── PendingOrderSchema ─────────────────────────────────────────────

describe('PendingOrderSchema', () => {
  it('validates a complete pending order', () => {
    const valid = makePendingOrder();
    expect(() => PendingOrderSchema.parse(valid)).not.toThrow();
  });

  it('rejects invalid status', () => {
    const invalid = { ...makePendingOrder(), status: 'unknown' };
    expect(() => PendingOrderSchema.parse(invalid)).toThrow();
  });
});

// ── createPendingOrder ─────────────────────────────────────────────

describe('createPendingOrder', () => {
  it('creates pending order from scorecard with default 5-day expiry', () => {
    vi.stubGlobal('crypto', {
      randomUUID: () => '11111111-1111-1111-1111-111111111111',
    });

    const scorecard = makeScorecard();
    const order = createPendingOrder(scorecard);

    expect(order.ticker).toBe('AAPL');
    expect(order.side).toBe('BUY');
    expect(order.shares).toBe(10);
    expect(order.targetPrice).toBe(150); // entry price
    expect(order.stopLoss).toBe(140);
    expect(order.target).toBe(175);
    expect(order.status).toBe('pending');
    expect(order.compositeScore).toBe(75);
    expect(order.id).toBe('11111111-1111-1111-1111-111111111111');

    // Expiry should be 5 days after creation
    const created = new Date(order.createdAt);
    const expires = new Date(order.expiresAt);
    const diffDays = (expires.getTime() - created.getTime()) / (1000 * 60 * 60 * 24);
    expect(diffDays).toBe(DEFAULT_EXPIRY_DAYS);

    vi.unstubAllGlobals();
  });

  it('accepts custom expiry days', () => {
    const scorecard = makeScorecard();
    const order = createPendingOrder(scorecard, 10);

    const created = new Date(order.createdAt);
    const expires = new Date(order.expiresAt);
    const diffDays = (expires.getTime() - created.getTime()) / (1000 * 60 * 60 * 24);
    expect(diffDays).toBe(10);
  });
});

// ── cleanExpiredOrders ─────────────────────────────────────────────

describe('cleanExpiredOrders', () => {
  it('marks expired orders as expired, leaves valid ones unchanged', () => {
    const expired = makePendingOrder({
      id: '00000000-0000-0000-0000-000000000001',
      expiresAt: '2026-03-10T10:00:00Z',
      status: 'pending',
    });
    const valid = makePendingOrder({
      id: '00000000-0000-0000-0000-000000000002',
      expiresAt: '2026-03-20T10:00:00Z',
      status: 'pending',
    });

    const now = new Date('2026-03-15T10:00:00Z');
    const result = cleanExpiredOrders([expired, valid], now);

    expect(result).toHaveLength(2);
    expect(result[0].status).toBe('expired');
    expect(result[1].status).toBe('pending');
  });

  it('does not modify already-executed orders', () => {
    const executed = makePendingOrder({
      expiresAt: '2026-03-10T10:00:00Z',
      status: 'executed',
    });

    const now = new Date('2026-03-15T10:00:00Z');
    const result = cleanExpiredOrders([executed], now);

    expect(result[0].status).toBe('executed');
  });
});

// ── markOrderExecuted ──────────────────────────────────────────────

describe('markOrderExecuted', () => {
  it('transitions pending order to executed', () => {
    const order = makePendingOrder({ status: 'pending' });
    const result = markOrderExecuted([order], order.id);

    expect(result[0].status).toBe('executed');
  });

  it('throws if order not found', () => {
    const order = makePendingOrder();
    expect(() => markOrderExecuted([order], 'nonexistent-id')).toThrow();
  });

  it('throws if order is not pending', () => {
    const order = makePendingOrder({ status: 'executed' });
    expect(() => markOrderExecuted([order], order.id)).toThrow(/not pending/i);
  });
});

// ── cancelOrder ────────────────────────────────────────────────────

describe('cancelOrder', () => {
  it('transitions pending order to cancelled', () => {
    const order = makePendingOrder({ status: 'pending' });
    const result = cancelOrder([order], order.id);

    expect(result[0].status).toBe('cancelled');
  });
});
