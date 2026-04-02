import { describe, it, expect } from 'vitest';
import { ZodError } from 'zod';
import {
  PositionSchema,
  PortfolioStateSchema,
  NAVSnapshotSchema,
} from '../../src/portfolio/types.js';
import {
  OHLCVSchema,
  ChartResultSchema,
  QuoteSchema,
} from '../../src/data/types.js';
import { ConfigSchema } from '../../src/config/schema.js';

describe('PositionSchema', () => {
  const validPosition = {
    ticker: 'AAPL',
    shares: 10,
    avgCost: 150.5,
    sector: 'Technology',
    entryDate: '2026-01-15T10:30:00Z',
  };

  it('accepts valid position data', () => {
    const result = PositionSchema.parse(validPosition);
    expect(result.ticker).toBe('AAPL');
    expect(result.shares).toBe(10);
    expect(result.avgCost).toBe(150.5);
    expect(result.sector).toBe('Technology');
    expect(result.entryDate).toBe('2026-01-15T10:30:00Z');
  });

  it('rejects negative shares', () => {
    expect(() =>
      PositionSchema.parse({ ...validPosition, shares: -5 }),
    ).toThrow(ZodError);
  });

  it('rejects zero shares', () => {
    expect(() =>
      PositionSchema.parse({ ...validPosition, shares: 0 }),
    ).toThrow(ZodError);
  });

  it('rejects negative avgCost', () => {
    expect(() =>
      PositionSchema.parse({ ...validPosition, avgCost: -10 }),
    ).toThrow(ZodError);
  });

  it('rejects missing ticker', () => {
    const { ticker, ...rest } = validPosition;
    expect(() => PositionSchema.parse(rest)).toThrow(ZodError);
  });

  it('rejects invalid entryDate format', () => {
    expect(() =>
      PositionSchema.parse({ ...validPosition, entryDate: 'not-a-date' }),
    ).toThrow(ZodError);
  });
});

describe('PortfolioStateSchema', () => {
  const validState = {
    cash: 15000,
    positions: [
      {
        ticker: 'AAPL',
        shares: 10,
        avgCost: 150.5,
        sector: 'Technology',
        entryDate: '2026-01-15T10:30:00Z',
      },
    ],
    lastUpdated: '2026-03-14T22:00:00Z',
  };

  it('accepts valid portfolio state', () => {
    const result = PortfolioStateSchema.parse(validState);
    expect(result.cash).toBe(15000);
    expect(result.positions).toHaveLength(1);
  });

  it('accepts zero cash', () => {
    const result = PortfolioStateSchema.parse({ ...validState, cash: 0 });
    expect(result.cash).toBe(0);
  });

  it('rejects negative cash', () => {
    expect(() =>
      PortfolioStateSchema.parse({ ...validState, cash: -100 }),
    ).toThrow(ZodError);
  });

  it('accepts empty positions array', () => {
    const result = PortfolioStateSchema.parse({
      ...validState,
      positions: [],
    });
    expect(result.positions).toHaveLength(0);
  });

  it('rejects missing lastUpdated', () => {
    const { lastUpdated, ...rest } = validState;
    expect(() => PortfolioStateSchema.parse(rest)).toThrow(ZodError);
  });
});

describe('NAVSnapshotSchema', () => {
  const validSnapshot = {
    date: '2026-03-14',
    nav: 20000,
    cash: 15000,
    invested: 5000,
  };

  it('accepts valid NAV snapshot', () => {
    const result = NAVSnapshotSchema.parse(validSnapshot);
    expect(result.nav).toBe(20000);
  });

  it('rejects missing date', () => {
    const { date, ...rest } = validSnapshot;
    expect(() => NAVSnapshotSchema.parse(rest)).toThrow(ZodError);
  });

  it('rejects wrong type for nav', () => {
    expect(() =>
      NAVSnapshotSchema.parse({ ...validSnapshot, nav: 'not-a-number' }),
    ).toThrow(ZodError);
  });
});

describe('OHLCVSchema', () => {
  const validOHLCV = {
    date: new Date('2026-03-14'),
    open: 150.0,
    high: 155.0,
    low: 149.0,
    close: 153.5,
    volume: 1000000,
  };

  it('accepts valid OHLCV data', () => {
    const result = OHLCVSchema.parse(validOHLCV);
    expect(result.close).toBe(153.5);
    expect(result.date).toBeInstanceOf(Date);
  });

  it('coerces string date to Date', () => {
    const result = OHLCVSchema.parse({
      ...validOHLCV,
      date: '2026-03-14',
    });
    expect(result.date).toBeInstanceOf(Date);
  });

  it('rejects missing volume', () => {
    const { volume, ...rest } = validOHLCV;
    expect(() => OHLCVSchema.parse(rest)).toThrow(ZodError);
  });

  it('rejects string close', () => {
    expect(() =>
      OHLCVSchema.parse({ ...validOHLCV, close: 'not-a-number' }),
    ).toThrow(ZodError);
  });
});

describe('ChartResultSchema', () => {
  it('accepts valid chart result', () => {
    const result = ChartResultSchema.parse({
      quotes: [
        {
          date: new Date('2026-03-14'),
          open: 150,
          high: 155,
          low: 149,
          close: 153,
          volume: 1000000,
        },
      ],
      meta: { currency: 'USD', symbol: 'AAPL' },
    });
    expect(result.quotes).toHaveLength(1);
    expect(result.meta.symbol).toBe('AAPL');
  });

  it('rejects missing meta', () => {
    expect(() =>
      ChartResultSchema.parse({
        quotes: [],
      }),
    ).toThrow(ZodError);
  });
});

describe('QuoteSchema', () => {
  const validQuote = {
    regularMarketPrice: 153.5,
    regularMarketTime: new Date('2026-03-14T16:00:00Z'),
    symbol: 'AAPL',
  };

  it('accepts valid quote', () => {
    const result = QuoteSchema.parse(validQuote);
    expect(result.symbol).toBe('AAPL');
    expect(result.regularMarketPrice).toBe(153.5);
  });

  it('rejects missing symbol', () => {
    const { symbol, ...rest } = validQuote;
    expect(() => QuoteSchema.parse(rest)).toThrow(ZodError);
  });

  it('rejects non-number price', () => {
    expect(() =>
      QuoteSchema.parse({ ...validQuote, regularMarketPrice: 'expensive' }),
    ).toThrow(ZodError);
  });
});

describe('ConfigSchema', () => {
  it('accepts empty object and fills defaults', () => {
    const result = ConfigSchema.parse({});
    expect(result.riskLimits.maxPositionPct).toBe(10);
    expect(result.riskLimits.maxSectorPct).toBe(30);
    expect(result.scoringWeights.fundamental).toBe(0.3);
    expect(result.paths.portfolio).toBe('state/portfolio.json');
  });

  it('accepts partial overrides', () => {
    const result = ConfigSchema.parse({
      riskLimits: { maxPositionPct: 15 },
    });
    expect(result.riskLimits.maxPositionPct).toBe(15);
    expect(result.riskLimits.maxSectorPct).toBe(30);
  });

  it('rejects wrong type for risk limit', () => {
    expect(() =>
      ConfigSchema.parse({
        riskLimits: { maxPositionPct: 'ten' },
      }),
    ).toThrow(ZodError);
  });
});
